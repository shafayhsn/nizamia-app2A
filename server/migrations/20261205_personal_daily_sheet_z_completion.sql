alter table public.personal_daily_sheet_cells
  drop constraint personal_daily_sheet_cells_cell_key_check,
  add constraint personal_daily_sheet_cells_cell_key_check
    check (cell_key ~ '^([a-z]+-[0-9]{1,2}-[0-9]{1,2}|(star|done)-[a-f0-9]{24})$');
