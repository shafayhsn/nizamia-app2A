alter table public.personal_daily_sheet_cells
  alter column user_id drop default,
  drop constraint personal_daily_sheet_cells_user_id_fkey,
  add constraint personal_daily_sheet_cells_user_id_fkey
    foreign key (user_id) references public.users(id) on delete cascade;

drop policy own_daily_sheet_cells on public.personal_daily_sheet_cells;
revoke all on public.personal_daily_sheet_cells from public, anon, authenticated;
grant select, insert, update on public.personal_daily_sheet_cells to service_role;
