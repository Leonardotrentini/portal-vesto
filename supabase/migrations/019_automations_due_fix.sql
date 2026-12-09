-- 019 — Automações: gatilhos de prazo ("prazo chegar" e "ficar atrasado")
--
-- O índice único de dedupe_key era parcial (where dedupe_key is not null).
-- Um "on conflict (dedupe_key)" sem o predicado não consegue usar índice
-- parcial e falha com 42P10. Efeitos:
--   - o motor nunca conseguia enfileirar "prazo chegou" / "atrasou"
--   - o trigger de items falhava (e derrubava o UPDATE) ao reabrir uma tarefa
--     atrasada ou mover o prazo para o passado
-- Índice único comum resolve: NULLs continuam não conflitando entre si.
--
-- Também troca current_date (UTC) pela data de São Paulo no trigger, para o
-- "hoje" não virar amanhã depois das 21h.

drop index if exists public.automation_events_dedupe_key_idx;
create unique index if not exists automation_events_dedupe_key_idx
  on public.automation_events (dedupe_key);

create or replace function public.enqueue_automation_item_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  done_status text;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if public.automation_should_skip_enqueue() then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    insert into public.automation_events (board_id, item_id, event_type, payload)
    values (new.board_id, new.id, 'item_created', jsonb_build_object('status', new.status));
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      insert into public.automation_events (board_id, item_id, event_type, payload)
      values (
        new.board_id, new.id, 'status_changed',
        jsonb_build_object('from', old.status, 'to', new.status, 'title', new.title)
      );
    end if;

    if new.assignee_ids is distinct from old.assignee_ids then
      insert into public.automation_events (board_id, item_id, event_type, payload)
      values (
        new.board_id, new.id, 'assignee_changed',
        jsonb_build_object('from', to_jsonb(old.assignee_ids), 'to', to_jsonb(new.assignee_ids))
      );
    end if;

    if new.due_date is distinct from old.due_date then
      insert into public.automation_events (board_id, item_id, event_type, payload)
      values (
        new.board_id, new.id, 'due_changed',
        jsonb_build_object('from', old.due_date, 'to', new.due_date)
      );
    end if;

    done_status := public.board_done_status(new.board_id);
    if new.due_date is not null
       and new.due_date < v_today
       and new.status is distinct from done_status
       and (old.due_date is null or old.due_date >= v_today or old.status = done_status) then
      insert into public.automation_events (board_id, item_id, event_type, payload, dedupe_key)
      values (
        new.board_id, new.id, 'overdue',
        jsonb_build_object('due_date', new.due_date, 'status', new.status),
        'overdue:' || new.id::text || ':' || new.due_date::text
      )
      on conflict (dedupe_key) do nothing;
    end if;

    if new.due_date = v_today
       and new.status is distinct from done_status
       and (old.due_date is distinct from new.due_date) then
      insert into public.automation_events (board_id, item_id, event_type, payload, dedupe_key)
      values (
        new.board_id, new.id, 'due_arrives',
        jsonb_build_object('due_date', new.due_date),
        'due_arrives:' || new.id::text || ':' || new.due_date::text
      )
      on conflict (dedupe_key) do nothing;
    end if;

    return new;
  end if;

  return coalesce(new, old);
end;
$$;
