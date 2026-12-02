alter table public.shipping_booking_lines
  add column if not exists short_qty numeric not null default 0,
  add column if not exists short_reason text,
  add constraint booking_line_short_qty_check check (short_qty >= 0 AND short_qty <= qty AND (short_qty = 0 OR nullif(btrim(short_reason),'') IS NOT NULL));

create or replace function public.record_booking_shortage(p_booking_id uuid, p_lines jsonb, p_reason text)
returns void language plpgsql security invoker set search_path = public as $$
declare
  entry record;
  line public.shipping_booking_lines%rowtype;
  shipped numeric;
begin
  if nullif(btrim(p_reason),'') is null or p_lines is null or jsonb_array_length(p_lines) = 0 then
    raise exception 'Enter a short quantity and reason.';
  end if;
  if not exists (select 1 from shipping_bookings b where b.id = p_booking_id and b.status not in ('Cancelled','Draft'))
     or not exists (select 1 from shipping_booking_shipments a join shipping_booking_lines l on l.id=a.booking_line_id where l.booking_id=p_booking_id and a.qty>0) then
    raise exception 'Select a booking with a recorded shipment.';
  end if;
  for entry in select * from jsonb_to_recordset(p_lines) as x(id uuid, qty numeric, previous numeric) order by id loop
    select * into line from shipping_booking_lines where id=entry.id and booking_id=p_booking_id for update;
    select coalesce(sum(qty),0) into shipped from shipping_booking_shipments where booking_line_id=entry.id;
    if line.id is null or entry.qty is null or entry.qty <= 0 or entry.qty <> trunc(entry.qty)
       or entry.previous is distinct from line.short_qty or entry.qty > line.qty - shipped - line.short_qty then
      raise exception 'Booking balance changed or short quantity exceeds the pending quantity. Refresh and try again.';
    end if;
    update shipping_booking_lines set
      short_qty=line.short_qty+entry.qty,
      short_reason=concat_ws(E'\n',line.short_reason,entry.qty::text || ' pcs: ' || btrim(p_reason))
    where id=line.id;
    if not found then raise exception 'Could not update booking line.'; end if;
  end loop;
end $$;

create or replace function public.check_booking_allocation_shortage()
returns trigger language plpgsql security invoker set search_path = public as $$
declare
  line public.shipping_booking_lines%rowtype;
  allocated numeric;
begin
  select * into line from shipping_booking_lines where id=new.booking_line_id for update;
  if line.short_qty > 0 then
    select coalesce(sum(qty),0) into allocated from shipping_booking_shipments
      where booking_line_id=new.booking_line_id and id is distinct from new.id;
    if allocated + new.qty + line.short_qty > line.qty then
      raise exception 'Shipment quantity exceeds booking balance after recorded shortages.';
    end if;
  end if;
  return new;
end $$;
create trigger check_booking_allocation_shortage before insert or update on public.shipping_booking_shipments
for each row execute function public.check_booking_allocation_shortage();
