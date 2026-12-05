create table public.personal_daily_sheet_cells (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  cell_key text not null check (cell_key ~ '^[a-z]+-[0-9]{1,2}-[0-9]{1,2}$'),
  cell_value text not null check (char_length(cell_value) <= 120),
  primary key (user_id, cell_key)
);

alter table public.personal_daily_sheet_cells enable row level security;
revoke all on public.personal_daily_sheet_cells from public, anon, authenticated;
grant select, insert, update on public.personal_daily_sheet_cells to authenticated;

create policy own_daily_sheet_cells on public.personal_daily_sheet_cells
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
