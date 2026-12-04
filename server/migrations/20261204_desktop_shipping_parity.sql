DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.desktop_save_operational_record(uuid,uuid,text,text,uuid,jsonb,jsonb)'::regprocedure);
  numbering_marker text := 'IF old_header IS NULL THEN header:=header||jsonb_build_object(''id'',target); END IF;';
  shortage_marker text := 'IF kind=''settlement'' THEN';
BEGIN
  IF strpos(definition, 'NZOS offline shipping parity') > 0 THEN RETURN; END IF;
  IF strpos(definition, numbering_marker)=0 OR strpos(definition, shortage_marker)=0 THEN
    RAISE EXCEPTION 'Unexpected operational sync function definition';
  END IF;
  definition := replace(definition, shortage_marker, $short$
 -- NZOS offline shipping parity
 IF kind='booking' AND verb='save' AND payload ? 'shortage' THEN
  IF jsonb_typeof(payload->'shortage'->'lines') IS DISTINCT FROM 'array'
    OR jsonb_array_length(payload->'shortage'->'lines') NOT BETWEEN 1 AND 300
    OR length(coalesce(payload->'shortage'->>'reason','')) > 2000
  THEN RAISE check_violation; END IF;
  BEGIN
   PERFORM public.record_booking_shortage(target,payload->'shortage'->'lines',payload->'shortage'->>'reason');
  EXCEPTION WHEN raise_exception THEN RAISE foreign_key_violation;
  END;
  RETURN 'applied';
 END IF;

 IF kind='settlement' THEN$short$);
  definition := replace(definition, numbering_marker, $number$
 IF old_header IS NULL THEN
  header:=header||jsonb_build_object('id',target);
  IF kind='booking' AND header->>'booking_no'='Pending-'||target::text THEN
   header:=jsonb_set(header,'{booking_no}','null'::jsonb);
  ELSIF kind='shipment' AND mode<>'historical' AND header->>'shipment_no'='Pending-'||target::text THEN
   header:=jsonb_set(header,'{shipment_no}','null'::jsonb);
  END IF;
 END IF;$number$);
  EXECUTE definition;
END
$migration$;
