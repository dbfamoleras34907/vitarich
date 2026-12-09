-- Scope Clean Up's live-balance validation to the document's batch keys.
-- The previous trigger aggregated the complete inventory ledger on every Post,
-- which exceeded the Data API statement timeout as the ledger grew.

begin;

create index if not exists inventory_postings_cleanup_batch_lookup_idx
  on public.inventory_postings (
    upper(btrim(item_code)),
    upper(btrim(warehouse_code)),
    upper(btrim(coalesce(batch_number, ref))),
    id desc
  )
  include (source_doc_type, source_docentry, transfer_type, qty);

do $patch$
declare
  v_definition text;
  v_original text;
begin
  select pg_get_functiondef('public.post_br_cleanup_inventory()'::regprocedure)
  into v_definition;

  v_definition := replace(v_definition, chr(13), '');
  v_original := v_definition;

  v_definition := replace(
    v_definition,
    $old$    ), on_hand as (
      select
        btrim(posting.item_code) as item_code,
        btrim(posting.warehouse_code) as warehouse_code,
        btrim(coalesce(posting.batch_number, posting.ref)) as batch_number,
        sum(case when posting.transfer_type = 'OUT' then -posting.qty else posting.qty end) as qty
      from public.inventory_postings posting
      group by
        btrim(posting.item_code),
        btrim(posting.warehouse_code),
        btrim(coalesce(posting.batch_number, posting.ref))
    ), expected_qty as (
      select expected.item_code, expected.warehouse_code, expected.batch_number, coalesce(stock.qty, 0) as qty
      from allowed_batches expected
      left join on_hand stock
        on upper(stock.item_code) = upper(expected.item_code)
       and upper(stock.warehouse_code) = upper(expected.warehouse_code)
       and upper(stock.batch_number) is not distinct from upper(expected.batch_number)
    )$old$,
    $new$    ), expected_qty as (
      select
        expected.item_code,
        expected.warehouse_code,
        expected.batch_number,
        coalesce((
          select sum(
            case when posting.transfer_type = 'OUT' then -posting.qty else posting.qty end
          )
          from public.inventory_postings posting
          where upper(btrim(posting.item_code)) = upper(expected.item_code)
            and upper(btrim(posting.warehouse_code)) = upper(expected.warehouse_code)
            and upper(btrim(coalesce(posting.batch_number, posting.ref)))
              is not distinct from upper(expected.batch_number)
        ), 0) as qty
      from allowed_batches expected
    )$new$
  );

  if v_definition = v_original then
    if position('from allowed_batches expected' in v_definition) > 0
       and position('from public.inventory_postings posting' in v_definition) > 0
       and position('), on_hand as (' in v_definition) = 0 then
      return;
    end if;

    raise exception 'The deployed post_br_cleanup_inventory function does not match the expected version; no changes applied.';
  end if;

  if position('), on_hand as (' in v_definition) > 0
     or position('upper(btrim(posting.item_code)) = upper(expected.item_code)' in v_definition) = 0 then
    raise exception 'Clean Up inventory optimization did not match completely; no changes applied.';
  end if;

  execute v_definition;
end;
$patch$;

-- The variance trigger runs after the main posting trigger. Restrict its
-- ledger input by normalized key while keeping its existing grouping and join
-- rules for both original and consolidated placement batches.
do $variance_patch$
declare
  v_definition text;
  v_original text;
  v_legacy_scan text := $variance_old$    from public.inventory_postings posting
    group by$variance_old$;
  v_scoped_scan text := $variance_new$    from (
      select distinct
        upper(btrim(expected.item_code)) as item_code,
        upper(btrim(expected.warehouse_code)) as warehouse_code,
        upper(btrim(expected.batch_number)) as batch_number
      from expected_batches expected
    ) variance_key
    cross join lateral (
      select ledger.item_code, ledger.warehouse_code, ledger.batch_number,
        ledger.ref, ledger.transfer_type, ledger.qty
      from public.inventory_postings ledger
      where upper(btrim(ledger.item_code)) = variance_key.item_code
        and upper(btrim(ledger.warehouse_code)) = variance_key.warehouse_code
        and upper(btrim(coalesce(ledger.batch_number, ledger.ref)))
          is not distinct from variance_key.batch_number
      -- Keep the ledger lookup correlated to one variance key.
      offset 0
    ) posting
    group by$variance_new$;
begin
  select replace(pg_get_functiondef('public.post_br_cleanup_variance_inventory()'::regprocedure), chr(13), '')
  into v_original;

  if position(v_scoped_scan in v_original) > 0 then
    return;
  end if;

  if position('), expected_batches as (' in v_original) = 0
     or position('join on_hand stock' in v_original) = 0
     or position(v_legacy_scan in v_original) = 0 then
    raise exception 'The deployed post_br_cleanup_variance_inventory function does not match the expected version; no changes applied.';
  end if;

  v_definition := replace(v_original, v_legacy_scan, v_scoped_scan);
  execute v_definition;
end;
$variance_patch$;

commit;
