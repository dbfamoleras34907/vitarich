-- Apply after the goods receipt schema supports Reversed, the stock-in posting
-- trigger, and farm_void_rls.sql. Deployment changes no receipt or balances.
begin;

alter table public.inventory_postings
  add column if not exists feed_stock_in_reverses_posting_id bigint
  references public.inventory_postings(id) on delete restrict;

create unique index if not exists inventory_postings_one_feed_stock_in_reversal_idx
  on public.inventory_postings (feed_stock_in_reverses_posting_id)
  where feed_stock_in_reverses_posting_id is not null;

create or replace function public.is_doc_receiving_receipt(p_receipt_id bigint)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select exists (
    select 1 from public.goods_receipt_doc where goods_reciept_id = p_receipt_id
  ) or exists (
    select 1 from public.inventory_postings
    where source_docentry = p_receipt_id
      and source_doc_type in ('DOC_RECEIVING_CONSOLIDATION', 'DOC_RECEIVING_AUTO_USAGE', 'DOC_RECEIVING_REVERSAL')
  );
$$;

create or replace function public.void_feed_stock_in(p_id bigint, p_action text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_receipt public.goods_receipt%rowtype;
  v_final_status text;
begin
  if v_actor is null or not public.current_user_has_farm_permission('/inv/gr/void') then
    raise exception 'Feed Stock In Void permission is required.' using errcode = '42501';
  end if;

  v_final_status := case p_action when 'cancel' then 'Cancelled' when 'void' then 'Reversed' end;
  if v_final_status is null then raise exception 'Invalid Feed Stock In action.'; end if;

  select * into v_receipt from public.goods_receipt where id = p_id for update;
  if not found or public.is_doc_receiving_receipt(p_id) then
    raise exception 'Feed Stock In document was not found.';
  end if;

  if not exists (
    select 1
    from public.users u
    where u.auth_id = v_actor and (
      u.user_type = 1 or exists (
        select 1 from public.users_farms a
        where a.users_id = u.id and a.farm_id = v_receipt.farm_id and a.void = '1'
      )
    )
  ) then
    raise exception 'Access to the document farm is required.' using errcode = '42501';
  end if;

  if v_receipt.status = v_final_status then return; end if;

  if p_action = 'cancel' then
    if v_receipt.status <> 'Draft' then raise exception 'Only a Draft Feed Stock In can be cancelled.'; end if;
    if exists (
      select 1 from public.inventory_postings
      where source_doc_type = 'GOODS_RECEIPT' and source_docentry = p_id
    ) then
      raise exception 'This draft already has inventory postings and requires reconciliation.';
    end if;
  else
    if v_receipt.status not in ('Posted', 'Received') then
      raise exception 'Only a Posted Feed Stock In can be voided.';
    end if;

    -- Keep ledger quantities stable while checking the balance and inserting the offsets.
    lock table public.inventory_postings in share row exclusive mode;

    if not exists (
      select 1 from public.inventory_postings
      where source_doc_type = 'GOODS_RECEIPT' and source_docentry = p_id
        and transfer_type = 'IN' and qty > 0
    ) then
      raise exception 'This Feed Stock In has no inbound inventory postings to reverse.';
    end if;

    if exists (
      with receipt_stock as (
        select item_code, warehouse_code,
          coalesce(nullif(btrim(batch_number), ''), nullif(btrim(ref), '')) as batch,
          sum(qty) as received_qty
        from public.inventory_postings
        where source_doc_type = 'GOODS_RECEIPT' and source_docentry = p_id
          and transfer_type = 'IN' and qty > 0
        group by 1, 2, 3
      )
      select 1 from receipt_stock stock
      where stock.received_qty > (
        select coalesce(sum(case when ledger.transfer_type = 'OUT' then -ledger.qty else ledger.qty end), 0)
        from public.inventory_postings ledger
        where ledger.item_code = stock.item_code and ledger.warehouse_code = stock.warehouse_code
          and coalesce(nullif(btrim(ledger.batch_number), ''), nullif(btrim(ledger.ref), ''))
            is not distinct from stock.batch
      )
    ) then
      raise exception 'Feed Stock In cannot be voided because a credited batch or warehouse has insufficient stock.';
    end if;

    insert into public.inventory_postings (
      source_doc_type, source_docentry, item_code, warehouse_code, bin_code, qty,
      created_by, ref_type, ref, transfer_type, ref_type2, ref2, batch_number,
      feed_stock_in_reverses_posting_id
    )
    select 'GOODS_RECEIPT_REVERSAL', source_docentry, item_code, warehouse_code, bin_code, qty,
      v_actor, ref_type, ref, 'OUT', ref_type2, ref2, batch_number, id
    from public.inventory_postings
    where source_doc_type = 'GOODS_RECEIPT' and source_docentry = p_id
      and transfer_type = 'IN' and qty > 0;
  end if;

  update public.goods_receipt
  set status = v_final_status, updated_by = v_actor, updated_at = now()
  where id = p_id;
end;
$$;

create or replace function public.guard_feed_stock_in_status()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_doc_receiving_receipt(old.id) then return new; end if;
  if old.status in ('Cancelled', 'Reversed') then
    raise exception 'This Feed Stock In is closed. Refresh the document to continue.';
  end if;
  if current_user in ('anon', 'authenticated') then
    raise exception 'Use the Feed Stock In Cancel or Void action.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_feed_stock_in_status on public.goods_receipt;
create trigger guard_feed_stock_in_status
before update on public.goods_receipt
for each row when (old.status in ('Cancelled', 'Reversed') or new.status in ('Cancelled', 'Reversed'))
execute function public.guard_feed_stock_in_status();

create or replace function public.guard_closed_feed_stock_in_items()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  v_receipt record;
  v_previous_id bigint := case when tg_op <> 'INSERT' then old.goods_reciept_id end;
  v_next_id bigint := case when tg_op <> 'DELETE' then new.goods_reciept_id end;
begin
  for v_receipt in
    select id, status from public.goods_receipt
    where id in (v_previous_id, v_next_id) order by id for share
  loop
    if v_receipt.status in ('Cancelled', 'Reversed') and not public.is_doc_receiving_receipt(v_receipt.id) then
      raise exception 'Items on a closed Feed Stock In cannot be changed.';
    end if;
  end loop;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists guard_closed_feed_stock_in_items on public.goods_receipt_items;
create trigger guard_closed_feed_stock_in_items
before insert or update or delete on public.goods_receipt_items
for each row execute function public.guard_closed_feed_stock_in_items();

create or replace function public.guard_feed_stock_in_reversal_posting()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and (
    (tg_op <> 'INSERT' and (old.source_doc_type = 'GOODS_RECEIPT_REVERSAL' or old.feed_stock_in_reverses_posting_id is not null))
    or (tg_op <> 'DELETE' and (new.source_doc_type = 'GOODS_RECEIPT_REVERSAL' or new.feed_stock_in_reverses_posting_id is not null))
  ) then
    raise exception 'Feed Stock In reversal postings are managed by the Void action.' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists guard_feed_stock_in_reversal_posting on public.inventory_postings;
create trigger guard_feed_stock_in_reversal_posting
before insert or update or delete on public.inventory_postings
for each row execute function public.guard_feed_stock_in_reversal_posting();

revoke all on function public.void_feed_stock_in(bigint, text) from public, anon;
grant execute on function public.void_feed_stock_in(bigint, text) to authenticated;

notify pgrst, 'reload schema';
commit;
