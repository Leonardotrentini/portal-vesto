-- 017 — Responsável da equipe pode concluir/atualizar a própria tarefa
--
-- Antes: só admin ou quem edita o quadro podia dar UPDATE em items. Um membro
-- da equipe atribuído a uma tarefa de um quadro alheio (ex.: "Meu checklist"
-- de outra pessoa) conseguia ver a tarefa, mas o UPDATE afetava 0 linhas e a
-- tela mostrava "Cannot coerce the result to a single JSON object".

drop policy if exists items_update on public.items;
create policy items_update on public.items for update to authenticated
  using (
    public.is_admin()
    or public.can_edit_board(board_id)
    or (public.is_staff() and auth.uid() = any (assignee_ids))
    or (
      public.my_role() = 'client'
      and client_id = public.my_client_id()
      and visible_to_client = true
      and auth.uid() = any (assignee_ids)
    )
  )
  with check (
    public.is_admin()
    or public.can_edit_board(board_id)
    or (public.is_staff() and auth.uid() = any (assignee_ids))
    or (
      public.my_role() = 'client'
      and client_id = public.my_client_id()
      and visible_to_client = true
      and auth.uid() = any (assignee_ids)
    )
  );

-- Mesmo critério para comentar / registrar o relatório de conclusão.
drop policy if exists item_updates_insert on public.item_updates;
create policy item_updates_insert on public.item_updates for insert to authenticated
  with check (
    exists (
      select 1 from public.items i
      where i.id = item_id
        and (
          public.is_admin()
          or public.can_edit_board(i.board_id)
          or (public.is_staff() and auth.uid() = any (i.assignee_ids))
          or (
            public.my_role() = 'client'
            and i.client_id = public.my_client_id()
            and i.visible_to_client
            and auth.uid() = any (i.assignee_ids)
          )
        )
    )
  );
