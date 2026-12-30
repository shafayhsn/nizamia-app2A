CREATE OR REPLACE FUNCTION desktop_private.apply_shipment_edit(p_id uuid, p_before_notes text, p_header jsonb, p_lines jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  current_shipment shipments;
  headers shipments;
  item record;
  line shipment_lines;
  allocation record;
  delta bigint;
  available bigint;
  allocated bigint;
  currently_shipped bigint;
  movement bigint;
  limit_qty bigint;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'Invalid shipment lines.';
  end if;
  if jsonb_array_length(p_lines) > 0 then
    -- Serialize balance checks with inserts and updates through existing shipping paths.
    lock table shipment_lines, shipping_booking_shipments, shipping_booking_lines in share row exclusive mode;
  end if;
  select * into current_shipment from shipments where id = p_id for update;
  if not found or current_shipment.notes is distinct from p_before_notes then
    raise exception 'Shipment changed. Reopen it and try again.';
  end if;

  for item in
    select * from jsonb_to_recordset(p_lines) as x(id uuid, before_qty integer, qty integer, close_queue boolean)
    order by qty - before_qty, id
  loop
    select * into line from shipment_lines where id = item.id and shipment_id = p_id;
    if not found or line.shipped_qty is distinct from item.before_qty then
      raise exception 'Shipment quantities changed. Reopen the shipment and try again.';
    end if;
    if item.qty is null or item.qty <= 0 then raise exception 'Enter a positive ship quantity.'; end if;
    delta := item.qty - item.before_qty;
    if item.close_queue and line.queue_id is not null then
      update order_queues set status = 'Completed' where id = line.queue_id;
      if not found then raise exception 'Could not close the shipment queue.'; end if;
    end if;
    if delta = 0 then continue; end if;

    if delta > 0 then
      select total_qty into limit_qty from orders where id = line.order_id;
      select limit_qty - coalesce(sum(shipped_qty), 0)
        into available from shipment_lines where order_id = line.order_id;
      select available - coalesce(sum(short_qty), 0)
        into available from shipping_booking_lines
        join shipping_bookings on shipping_bookings.id = shipping_booking_lines.booking_id
        where order_id = line.order_id and shipping_bookings.status is distinct from 'Cancelled';
      if available is null or delta > available then
        raise exception 'Ship quantity exceeds the available order balance.';
      end if;
      if line.queue_id is not null then
        select qty into limit_qty from order_queues where id = line.queue_id;
        select limit_qty - coalesce(sum(shipped_qty), 0)
          into available from shipment_lines where queue_id = line.queue_id;
        if available is null or delta > available then
          raise exception 'Ship quantity exceeds the available queue balance.';
        end if;
      end if;
    end if;

    select coalesce(sum(a.qty), 0) into allocated
      from shipping_booking_shipments a join shipping_booking_lines b on b.id = a.booking_line_id
      where a.shipment_id = p_id and b.order_id = line.order_id
        and b.queue_id is not distinct from line.queue_id;
    if allocated > 0 then
      select coalesce(sum(shipped_qty), 0) into currently_shipped from shipment_lines
        where shipment_id = p_id and order_id = line.order_id
          and queue_id is not distinct from line.queue_id;
      if allocated <> currently_shipped then
        raise exception 'This shipment has a booking allocation mismatch. Review its booking links before editing quantity.';
      end if;
      for allocation in
        select a.id, a.qty, b.qty - coalesce(b.short_qty, 0) -
          (select coalesce(sum(other.qty), 0) from shipping_booking_shipments other where other.booking_line_id = b.id) as remaining,
          bk.status
        from shipping_booking_shipments a join shipping_booking_lines b on b.id = a.booking_line_id
        join shipping_bookings bk on bk.id = b.booking_id
        where a.shipment_id = p_id and b.order_id = line.order_id
          and b.queue_id is not distinct from line.queue_id
        order by a.id
      loop
        movement := case when delta < 0 then -least(-delta, allocation.qty - 1)
          when allocation.status = 'Cancelled' then 0
          else least(delta, greatest(0, allocation.remaining)) end;
        update shipping_booking_shipments set qty = qty + movement where id = allocation.id;
        if not found then raise exception 'Could not update the linked booking allocation.'; end if;
        delta := delta - movement;
        exit when delta = 0;
      end loop;
      if delta > 0 then raise exception 'Ship quantity exceeds the available booking balance.'; end if;
      if delta < 0 then raise exception 'This quantity would remove a booking allocation. Review the booking links first.'; end if;
    end if;
    update shipment_lines set shipped_qty = item.qty where id = line.id;
    if not found then raise exception 'Could not update the shipment line.'; end if;
  end loop;

  headers := jsonb_populate_record(null::shipments, p_header);
  update shipments set shipment_date = headers.shipment_date,
    container_no = headers.container_no, booking_ref = headers.booking_ref,
    gate_pass_no = headers.gate_pass_no, delivery_challan_no = headers.delivery_challan_no,
    gd_no = headers.gd_no, hbl_hawb_no = headers.hbl_hawb_no, fi_no = headers.fi_no,
    lc_no = headers.lc_no, tracking_url = headers.tracking_url,
    etd = headers.etd, eta = headers.eta, notes = headers.notes
  where id = p_id;
  if not found then raise exception 'Could not update the shipment.'; end if;
end;
$function$
;
revoke all on function desktop_private.apply_shipment_edit(uuid,text,jsonb,jsonb) from public, anon, authenticated;
grant execute on function desktop_private.apply_shipment_edit(uuid,text,jsonb,jsonb) to service_role;

do $migration$
declare
  current_definition text := pg_get_functiondef('public.desktop_save_operational_record(uuid,uuid,text,text,uuid,jsonb,jsonb)'::regprocedure);
  insertion text := $edit$
  if kind='shipment' and verb='save' and payload->>'mode'='edit' then
    if jsonb_typeof(payload->'header') is distinct from 'object'
      or jsonb_typeof(payload->'lines') is distinct from 'array'
      or not (expected ? 'notes') then
      raise check_violation;
    end if;
    begin
      perform desktop_private.apply_shipment_edit(target,expected->>'notes',payload->'header',payload->'lines');
    exception when raise_exception then
      raise foreign_key_violation;
    end;
    return 'applied';
  end if;
$edit$;
  anchor text := 'INSERT INTO desktop_private.operational_receipts VALUES(operation,actor,kind,verb,target,payload,expected);';
begin
  if position('desktop_private.apply_shipment_edit' in current_definition)>0 then return; end if;
  if position(anchor in current_definition)=0 then raise exception 'Desktop sync receipt hook changed'; end if;
  execute replace(current_definition,anchor,anchor||insertion);
end;
$migration$;
