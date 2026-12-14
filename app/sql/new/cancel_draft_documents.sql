-- Apply after the inventory, Broiler issue, DOC Placement, VNM, and Feed Farm
-- Transfer schemas and their permission functions. Deployment cancels no documents.
begin;

alter table public.br_delivery add column if not exists draft_cancelled_at timestamptz;
alter table public.br_cleanup add column if not exists draft_cancelled_at timestamptz;

alter table public.vnm_documents drop constraint if exists vnm_documents_status_check;
alter table public.vnm_documents add constraint vnm_documents_status_check
  check (status in ('Draft', 'Posted', 'Void', 'Cancelled'));

-- Feed Farm Transfer is installed separately. Reapply this migration after
-- that module is installed in environments where it is currently absent.
do $$
begin
  if to_regclass('public.feed_farm_transfers') is not null then
    alter table public.feed_farm_transfers drop constraint if exists feed_farm_transfers_status_check;
    alter table public.feed_farm_transfers add constraint feed_farm_transfers_status_check
      check (status in ('Draft', 'Pending Approval', 'Approved', 'Cancelled'));
  end if;
end;
$$;

-- Stock In and Inventory Transfer still write their headers and lines in
-- separate requests. A stale save or post must never reactivate a cancelled draft.
create or replace function public.prevent_cancelled_inventory_reactivation()
returns trigger language plpgsql set search_path = ''
as $$
begin
  raise exception 'This draft has been cancelled. Refresh the document to continue.';
end;
$$;

drop trigger if exists prevent_cancelled_inventory_reactivation on public.goods_receipt;
create trigger prevent_cancelled_inventory_reactivation
  before update of status on public.goods_receipt
  for each row when (old.status = 'Cancelled' and new.status is distinct from old.status)
  execute function public.prevent_cancelled_inventory_reactivation();

drop trigger if exists prevent_cancelled_inventory_reactivation on public.inventory_transfer;
create trigger prevent_cancelled_inventory_reactivation
  before update of status on public.inventory_transfer
  for each row when (old.status = 'Cancelled' and new.status is distinct from old.status)
  execute function public.prevent_cancelled_inventory_reactivation();

-- Keep normal inventory write policies in force. Each document type is selected
-- explicitly, and the row lock serializes cancellation with the posting RPCs.
create or replace function public.cancel_inventory_draft(p_kind text, p_id bigint)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_link text;
  v_status text;
  v_farm_id bigint;
  v_draft_cancelled_at timestamptz;
begin
  v_link := case p_kind
    when 'harvest' then '/brd/dr/void'
    when 'cleanup' then '/brd/cu/void'
    when 'goods_issue' then '/inv/gi/edit'
    when 'goods_receipt' then '/inv/gr/edit'
    when 'inventory_transfer' then '/inv/it/edit'
  end;
  if v_link is null or not public.current_user_has_farm_permission(v_link) then
    raise exception 'You do not have permission to cancel this draft.' using errcode = '42501';
  end if;

  case p_kind
    when 'harvest' then
      select status, farm_id, draft_cancelled_at into v_status, v_farm_id, v_draft_cancelled_at
      from public.br_delivery where id = p_id for update;
    when 'cleanup' then
      select status, farm_id, draft_cancelled_at into v_status, v_farm_id, v_draft_cancelled_at
      from public.br_cleanup where id = p_id for update;
    when 'goods_issue' then
      select status, farm_id into v_status, v_farm_id from public.goods_issue
      where id = p_id and triggered_by = 'GI' for update;
    when 'goods_receipt' then
      select r.status, r.farm_id into v_status, v_farm_id from public.goods_receipt r
      where r.id = p_id and not exists (
        select 1 from public.goods_receipt_doc d where d.goods_reciept_id = r.id and d.void = '1'
      ) for update;
    when 'inventory_transfer' then
      select status, farm_id into v_status, v_farm_id from public.inventory_transfer where id = p_id for update;
  end case;

  if v_status is null then raise exception 'The draft could not be found.'; end if;
  if not exists (
    select 1 from public.users u
    where u.auth_id = v_actor and (
      u.user_type = 1 or exists (
        select 1 from public.users_farms a
        where a.users_id = u.id and a.farm_id = v_farm_id and a.void = '1'
          and (p_kind not in ('harvest', 'cleanup') or upper(btrim(u.fms_type)) in ('BR', 'BROILER'))
      )
    )
  ) then
    raise exception 'Access to the document farm is required.' using errcode = '42501';
  end if;
  if v_status = 'Cancelled' and (p_kind not in ('harvest', 'cleanup') or v_draft_cancelled_at is not null) then
    return;
  end if;
  if v_status <> 'Draft' then raise exception 'Only a Draft document can be cancelled.'; end if;

  case p_kind
    when 'harvest' then
      update public.br_delivery set status = 'Cancelled', updated_by = v_actor, draft_cancelled_at = now()
      where id = p_id and status = 'Draft';
    when 'cleanup' then
      update public.br_cleanup set status = 'Cancelled', updated_by = v_actor, draft_cancelled_at = now()
      where id = p_id and status = 'Draft';
    when 'goods_issue' then
      update public.goods_issue set status = 'Cancelled', updated_by = v_actor
      where id = p_id and status = 'Draft';
    when 'goods_receipt' then
      update public.goods_receipt set status = 'Cancelled', updated_by = v_actor
      where id = p_id and status = 'Draft';
    when 'inventory_transfer' then
      update public.inventory_transfer set status = 'Cancelled', updated_by = v_actor
      where id = p_id and status = 'Draft';
  end case;
  if not found then raise exception 'The draft could not be updated.'; end if;
end;
$$;

-- These modules already use privileged RPCs for writes. Check permission and
-- farm access against the persisted header before changing any status.
create or replace function public.cancel_managed_draft(p_kind text, p_id bigint)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_status text;
  v_farm_id bigint;
  v_destination_id bigint;
begin
  case p_kind
    when 'doc_placement' then
      if not public.current_user_has_farm_permission('/inv/doc-receiving/void') then
        raise exception 'DOC Placement Void permission is required.' using errcode = '42501';
      end if;
      select r.status, r.farm_id into v_status, v_farm_id from public.goods_receipt r
      where r.id = p_id and exists (
        select 1 from public.goods_receipt_doc d where d.goods_reciept_id = r.id and d.void = '1'
      ) for update;
      if found then perform public.require_receiving_source_access('broiler', v_farm_id, 'void'); end if;
    when 'vaccination_meds' then
      if not public.vnm_has_permission('Vaccination and Meds/void') then
        raise exception 'Vaccination and Meds Void permission is required.' using errcode = '42501';
      end if;
      select status, farm_id into v_status, v_farm_id from public.vnm_documents where id = p_id for update;
      if found and not public.vnm_can_access_farm(v_farm_id) then
        raise exception 'Access to the document farm is required.' using errcode = '42501';
      end if;
    when 'feed_farm_transfer' then
      if not public.current_user_has_farm_permission('/brd/feed-farm-transfer/edit') then
        raise exception 'Feed Farm Transfer Edit permission is required.' using errcode = '42501';
      end if;
      if to_regclass('public.feed_farm_transfers') is null then
        raise exception 'Feed Farm Transfer is not installed.';
      end if;
      select status, source_farm_id, destination_farm_id into v_status, v_farm_id, v_destination_id
      from public.feed_farm_transfers where id = p_id for update;
      if found and not exists (
        select 1 from public.users u where u.auth_id = v_actor and (
          u.user_type = 1 or (
            select count(distinct a.farm_id) from public.users_farms a
            where a.users_id = u.id and a.void = '1' and a.farm_id in (v_farm_id, v_destination_id)
          ) = 2
        )
      ) then
        raise exception 'You must be assigned to both transfer farms.' using errcode = '42501';
      end if;
    else raise exception 'Unsupported draft document type.';
  end case;

  if v_status is null then raise exception 'The draft could not be found.'; end if;
  if v_status = 'Cancelled' then return; end if;
  if v_status <> 'Draft' then raise exception 'Only a Draft document can be cancelled.'; end if;

  case p_kind
    when 'doc_placement' then
      update public.goods_receipt set status = 'Cancelled', updated_by = v_actor
      where id = p_id and status = 'Draft';
    when 'vaccination_meds' then
      update public.vnm_documents set status = 'Cancelled', updated_by = v_actor, updated_at = now()
      where id = p_id and status = 'Draft';
    when 'feed_farm_transfer' then
      update public.feed_farm_transfers set status = 'Cancelled', updated_by = v_actor, updated_at = now()
      where id = p_id and status = 'Draft';
  end case;
end;
$$;

revoke all on function public.cancel_inventory_draft(text, bigint) from public, anon;
revoke all on function public.cancel_managed_draft(text, bigint) from public, anon;
grant execute on function public.cancel_inventory_draft(text, bigint) to authenticated;
grant execute on function public.cancel_managed_draft(text, bigint) to authenticated;

notify pgrst, 'reload schema';
commit;
