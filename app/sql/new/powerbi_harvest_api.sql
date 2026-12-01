-- Power BI GetHarvest dataset.
--
-- This file only creates the read-only reporting RPC and its supporting index.
-- The public Edge Function remains responsible for password authentication,
-- request validation, pagination metadata, and the GetHarvest JSON envelope.
--
-- Output grain: one row per active public.br_delivery_lines record belonging
-- to a Posted Broiler Harvest & Delivery document.

begin;

create index if not exists br_delivery_lines_powerbi_harvest_cursor_idx
  on public.br_delivery_lines (id)
  include (br_delivery_id, delivered_date)
  where void = '1';

create or replace function public.get_powerbi_harvest(
  p_date_from date,
  p_date_to date,
  p_after_id bigint default null,
  p_limit integer default 1000
)
returns table (
  farm_description text,
  farm_code text,
  building_name text,
  date_log timestamp without time zone,
  harvest_countnum bigint,
  alw numeric,
  days integer,
  region text,
  placement_batch text,
  batch_number text,
  id bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with page_lines as materialized (
    select
      harvest_line.id,
      harvest_line.br_delivery_id,
      harvest_line.allocation_group_key,
      harvest_line.from_warehouse_id,
      harvest_line.from_warehouse_name,
      harvest_line.delivered_date,
      harvest_line.alt_qty,
      harvest_line.net_live_weight,
      harvest_line.harvest_age,
      harvest_line.batch_number,
      harvest.farm_id,
      harvest.farm_cycle_id,
      harvest.farm_name,
      harvest.farm_code
    from public.br_delivery_lines as harvest_line
    join public.br_delivery as harvest
      on harvest.id = harvest_line.br_delivery_id
     and harvest.triggered_by = 'BR-DR'
     and harvest.status = 'Posted'
    where harvest_line.void = '1'
      and harvest_line.delivered_date >= p_date_from
      and harvest_line.delivered_date <= p_date_to
      and (p_after_id is null or harvest_line.id > p_after_id)
    order by harvest_line.id
    limit least(greatest(coalesce(p_limit, 1000), 1), 1001)
  )
  select
    coalesce(
      nullif(btrim(harvest_line.farm_name), ''),
      nullif(btrim(farm.name), '')
    )::text as farm_description,
    coalesce(
      nullif(btrim(harvest_line.farm_code), ''),
      nullif(btrim(farm.code), '')
    )::text as farm_code,
    coalesce(
      nullif(btrim(harvest_line.from_warehouse_name), ''),
      nullif(btrim(building.whse_name), '')
    )::text as building_name,
    harvest_line.delivered_date::timestamp without time zone as date_log,
    harvest_line.alt_qty::bigint as harvest_countnum,
    (
      harvest_line.net_live_weight
        / nullif(allocation_group.quantity, 0)
    )::numeric as alw,
    harvest_line.harvest_age::integer as days,
    nullif(btrim(farm.administrative_region), '')::text as region,
    farm_cycle.cycle_no::text as placement_batch,
    nullif(btrim(harvest_line.batch_number), '')::text as batch_number,
    harvest_line.id::bigint as id
  from page_lines as harvest_line
  left join lateral (
    select sum(group_line.alt_qty) as quantity
    from public.br_delivery_lines as group_line
    where group_line.br_delivery_id = harvest_line.br_delivery_id
      and group_line.allocation_group_key is not distinct from harvest_line.allocation_group_key
      and group_line.void = '1'
  ) as allocation_group on true
  left join public.farms as farm
    on farm.id = harvest_line.farm_id
  left join public.i_warehouse as building
    on building.id = harvest_line.from_warehouse_id
  left join public.doc_farm_cycles as farm_cycle
    on farm_cycle.id = harvest_line.farm_cycle_id
  order by harvest_line.id;
$$;

comment on function public.get_powerbi_harvest(date, date, bigint, integer) is
  'Returns cursor-paginated Posted Broiler harvest lines for the GetHarvest Power BI dataset, filtered by Delivery Date.';

revoke all on function public.get_powerbi_harvest(date, date, bigint, integer) from public;
revoke all on function public.get_powerbi_harvest(date, date, bigint, integer) from anon;
revoke all on function public.get_powerbi_harvest(date, date, bigint, integer) from authenticated;
grant execute on function public.get_powerbi_harvest(date, date, bigint, integer) to service_role;

commit;
