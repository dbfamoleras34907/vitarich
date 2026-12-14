create schema if not exists private;

create or replace function private.validate_broiler_flock_start_date()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.start_date is not distinct from old.start_date then
      return new;
    end if;
  end if;

  if new.start_date > (statement_timestamp() at time zone 'Asia/Manila')::date then
    raise exception 'Building Start Date cannot be in the future.' using errcode = '23514';
  end if;

  return new;
end;
$$;

create or replace trigger validate_broiler_flock_start_date
before insert or update of start_date on public.flock_card
for each row execute function private.validate_broiler_flock_start_date();
