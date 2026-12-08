-- Notificação de responsáveis (in-app + WhatsApp outbox)
-- Remetente operacional: 554599061907 (45 9906-1907) — gravado em integration_settings.whatsapp_config.from_number

create or replace function public.notify_item_assignees(
  p_item_id uuid,
  p_assignee_ids uuid[] default null,
  p_reason text default 'assign'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.items%rowtype;
  v_base text;
  v_ids uuid[];
  v_id uuid;
  v_title text;
  v_body text;
  v_msg text;
  v_prio text;
  v_status text;
  v_due text;
  v_count int := 0;
begin
  if not public.is_staff() then
    raise exception 'Sem permissão';
  end if;

  select * into v_item from public.items where id = p_item_id;
  if not found then
    raise exception 'Item não encontrado';
  end if;

  v_ids := coalesce(nullif(p_assignee_ids, '{}'::uuid[]), coalesce(v_item.assignee_ids, '{}'::uuid[]));
  if v_ids is null or array_length(v_ids, 1) is null then
    return jsonb_build_object('notified', 0);
  end if;

  select coalesce(portal_base_url, 'https://portalvesto.vercel.app') into v_base from public.app_settings where id = 1;

  v_prio := case v_item.priority
    when 'urgente' then 'Urgente'
    when 'alta' then 'Alta'
    when 'baixa' then 'Baixa'
    else 'Média'
  end;
  v_status := case v_item.status
    when 'doing' then 'Em Andamento'
    when 'waiting' then 'Aguardando Cliente'
    when 'review' then 'Em Revisão'
    when 'done' then 'Concluído'
    else 'A Fazer'
  end;
  v_due := case
    when v_item.due_date is null then 'sem prazo'
    else to_char(v_item.due_date, 'DD/MM/YYYY')
  end;

  if p_reason = 'due_change' then
    v_title := 'Prazo atualizado';
    v_body := format('%s · prazo %s', v_item.title, v_due);
    v_msg := format(
      E'📅 *Prazo atualizado — Portal Vesto*\n\n*Tarefa:* %s\n*Prazo:* %s\n*Prioridade:* %s\n*Status:* %s\n\n🔗 %s/meu-dia',
      v_item.title, v_due, v_prio, v_status, v_base
    );
  else
    v_title := 'Nova tarefa atribuída';
    v_body := format('%s · prazo %s', v_item.title, v_due);
    v_msg := format(
      E'📋 *Nova tarefa — Portal Vesto*\n\n*Tarefa:* %s\n*Prazo:* %s\n*Prioridade:* %s\n*Status:* %s\n\n🔗 %s/meu-dia',
      v_item.title, v_due, v_prio, v_status, v_base
    );
  end if;

  foreach v_id in array v_ids loop
    if v_id is null then continue; end if;

    perform public._notify_profile(v_id, 'task_assigned', v_title, v_body, v_item.id, v_item.client_id);
    perform public._whatsapp_staff(
      v_id,
      v_msg,
      case when p_reason = 'due_change' then 'task_due' else 'task_assigned' end,
      format('task:%s:%s:%s:%s', p_reason, p_item_id, v_id, to_char(now(), 'YYYYMMDDHH24MI'))
    );
    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('notified', v_count, 'reason', p_reason);
end;
$$;

grant execute on function public.notify_item_assignees(uuid, uuid[], text) to authenticated;

-- Números da equipe + remetente operacional (45 9906-1907)
update public.profiles set whatsapp = '5545999049134' where lower(email) = 'leo@vesto.com';
update public.profiles set whatsapp = '554598519097' where lower(email) = 'gutinho@vesto.com';
update public.profiles set whatsapp = '554896928657' where lower(email) = 'raul@vesto.com';

update public.integration_settings
set whatsapp_config = coalesce(whatsapp_config, '{}'::jsonb) || jsonb_build_object(
  'from_number', '554599061907',
  'from_label', '45 9906-1907'
),
updated_at = now()
where id = 1;
