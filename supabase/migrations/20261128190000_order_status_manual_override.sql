do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'status_manual_override'
  ) then
    alter table public.orders add column status_manual_override boolean not null default false;
    update public.orders set status_manual_override = true where status in ('Booked', 'Shipped', 'Cancelled');
  end if;
end $$;
