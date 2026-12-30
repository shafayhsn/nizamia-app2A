'use strict'
const {randomUUID}=require('node:crypto')
const {isDeepStrictEqual:equal}=require('node:util')
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const configs={
 booking:['shipping_bookings','shipping_booking_lines','booking_id','booking_no','booking_date','booking_no booking_date etd eta notes status'],
 shipment:['shipments','shipment_lines','shipment_id','shipment_no','shipment_date','shipment_no shipment_date container_no booking_ref gate_pass_no delivery_challan_no gd_no hbl_hawb_no fi_no lc_no tracking_url etd eta notes status'],
}
const keyOf=(table,row)=>table==='production_batch_orders'?row.order_id:row.id
const source=line=>line.queue_id||line.order_id
const byId=(a,b)=>a.id.localeCompare(b.id)
const select=(row,fields)=>Object.fromEntries(fields.map(key=>[key,row[key]??null]))
function build(input,rows,stamp){
 const {kind,action,id}=input
 if(!['save','delete'].includes(action)||id&&!uuid.test(id)||action==='delete'&&!id)throw Error('Invalid operation.')
 const edits=[],dependencies=[],target=id||randomUUID()
 const write=(table,before,after,ignore=[])=>edits.push({table,id:keyOf(table,after||before),before:before||null,after:after||null,ignore})
 const find=(table,id)=>rows(table).find(row=>keyOf(table,row)===id)
 const result=(table,payload,expected,resultId=target)=>({table,payload,expected,target:resultId,edits,dependencies})
 if(kind==='booking'&&input.shortage){
  const booking=find('shipping_bookings',target)
  const {lines,reason}=input.shortage
  if(action!=='save'||!booking||['Draft','Cancelled'].includes(booking.status)||typeof reason!=='string'||!reason.trim()||reason.length>2000||
    !Array.isArray(lines)||!lines.length||lines.length>300||new Set(lines.map(line=>line.id)).size!==lines.length)
   throw Error('Select a shipped booking and enter the short quantities and reason.')
  const allocations=rows('shipping_booking_shipments')
  const bookedLines=rows('shipping_booking_lines').filter(line=>line.booking_id===target)
  const shipped=line=>allocations.filter(row=>row.booking_line_id===line.id).reduce((sum,row)=>sum+Number(row.qty),0)
  if(!bookedLines.some(line=>shipped(line)>0))throw Error('Select a booking with a recorded shipment.')
  for(const entry of lines){
   const line=bookedLines.find(line=>line.id===entry.id)
   const previous=Number(line?.short_qty||0)
   if(!line||entry.previous!==previous||!Number.isSafeInteger(entry.qty)||entry.qty<=0||entry.qty>Number(line.qty)-shipped(line)-previous)
    throw Error('The short quantity exceeds the pending balance or the line changed.')
   const short_reason=[line.short_reason,entry.qty+' pcs: '+reason.trim()].filter(Boolean).join('\n')
   write('shipping_booking_lines',line,{...line,short_qty:previous+entry.qty,short_reason})
  }
  dependencies.push(['shipping_bookings',target])
  return result('shipping_bookings',{shortage:{lines,reason:reason.trim()}},{})
 }
 if(kind==='batch'){
  const {orderIds,name,batchId}=input
  if(action!=='save'||!Array.isArray(orderIds)||!orderIds.length||orderIds.length>200||
    new Set(orderIds).size!==orderIds.length||orderIds.some(id=>!uuid.test(id)||!find('orders',id)))
   throw Error('Select synchronized orders.')
  if(name!=null&&(typeof name!=='string'||!name.trim()||name.trim().length>120||batchId)||
    batchId&&!find('production_batches',batchId))throw Error('Choose a valid production batch.')
  const batch=name?{id:target,name:name.trim()}:null
  const selected=batch?.id||batchId||null
  if(batch)write('production_batches',null,batch)
  if(batchId)dependencies.push(['production_batches',batchId])
  const orders=orderIds.map(order_id=>{
   const before=find('production_batch_orders',order_id),previous=before?.batch_id||null
   if(previous!==selected)write('production_batch_orders',before,selected?{order_id,batch_id:selected,assigned_at:stamp}:null)
   return {order_id,previous}
  })
  return result('production_batches',{batch,batchId:selected,orders},{})
 }
 if(kind==='settlement'){
  const {shipmentId,payment}=input
  if(action!=='save'||!find('shipments',shipmentId)||!payment||typeof payment!=='object'||Array.isArray(payment))
   throw Error('Choose a shipment and valid settlement.')
  const list=rows('payment_settlements').filter(row=>row.shipment_id===shipmentId)
  if(list.length>1)throw Error('Review duplicate settlements before saving.')
  const [before]=list
  const next={id:before?.id||target,shipment_id:shipmentId,payload:payment}
  write('payment_settlements',before,{...before,...next,updated_at:stamp})
  dependencies.push(['shipments',shipmentId])
  return result('payment_settlements',{payment:next},{payment:before?select(before,Object.keys(next)):null,updated_at:before?.updated_at||null},next.id)
 }
 const config=configs[kind]
 if(!config)throw Error('Unsupported production or shipping operation.')
 const [table,lineTable,parent,number,date,allowed]=config
 const fields=allowed.split(' ')
 const before=id?find(table,id):null
 if(id&&!before)throw Error('Refresh the synchronized document first.')
 if(before&&input.original&&Object.entries(input.original).some(([key,value])=>fields.includes(key)&&!equal(before[key]??null,value??null)))
  throw Error('This document changed. Reopen it before saving.')
 const prior=id?rows(lineTable).filter(line=>line[parent]===target).sort(byId):[]
 if(before&&input.originalLines){
  const brief=line=>select(line,['id','order_id','queue_id',kind==='booking'?'qty':'shipped_qty'])
  if(!equal(prior.map(brief),input.originalLines.map(brief).sort(byId)))throw Error('The document lines changed. Reopen it before saving.')
 }
 if(kind==='shipment'&&input.mode==='edit'){
  if(action!=='save'||!before||!equal(before.notes??null,input.beforeNotes??null))
   throw Error('Shipment changed. Reopen it and try again.')
  const header=select(input.header||{},fields.filter(field=>!['shipment_no','status'].includes(field)))
  if(!/^\d{4}-\d{2}-\d{2}$/.test(header.shipment_date||''))throw Error('Enter a shipment date.')
  const requested=input.lines
  if(!Array.isArray(requested)||requested.length>300||new Set(requested.map(line=>line.id)).size!==requested.length)
   throw Error('Choose valid shipment lines.')
  const all=rows(lineTable).map(line=>({...line}))
  const allocations=rows('shipping_booking_shipments').map(row=>({...row}))
  const bookingLines=rows('shipping_booking_lines')
  const booked=line=>find('shipping_bookings',line.booking_id)?.status!=='Cancelled'
  const sum=(items,key)=>items.reduce((total,row)=>total+Number(row[key]||0),0)
  const ordered=[...requested].sort((a,b)=>(a.qty-a.before_qty)-(b.qty-b.before_qty)||a.id.localeCompare(b.id))
  for(const entry of ordered){
   const line=all.find(row=>row.id===entry.id&&row.shipment_id===target)
   if(!line||Number(line.shipped_qty)!==entry.before_qty||!Number.isSafeInteger(entry.qty)||entry.qty<=0)
    throw Error('Shipment quantities changed or the new quantity is invalid.')
   let delta=entry.qty-entry.before_qty
   const queue=line.queue_id&&find('order_queues',line.queue_id)
   if(delta>0){
    const order=find('orders',line.order_id)
    const shipped=sum(all.filter(row=>row.order_id===line.order_id),'shipped_qty')
    const short=sum(bookingLines.filter(row=>row.order_id===line.order_id&&booked(row)),'short_qty')
    if(!order||delta>Number(order.total_qty)-shipped-short)
     throw Error('Ship quantity exceeds the available order balance.')
    if(line.queue_id&&(!queue||delta>Number(queue.qty)-sum(all.filter(row=>row.queue_id===queue.id),'shipped_qty')))
     throw Error('Ship quantity exceeds the available queue balance.')
   }
   if(entry.close_queue&&queue&&queue.status!=='Completed')
    write('order_queues',queue,{...queue,status:'Completed'})
   if(!delta)continue
   const sameLine=row=>row.order_id===line.order_id&&(row.queue_id??null)===(line.queue_id??null)
   const linked=allocations.filter(row=>row.shipment_id===target&&bookingLines.some(book=>book.id===row.booking_line_id&&sameLine(book))).sort(byId)
   if(linked.length){
    if(sum(linked,'qty')!==sum(all.filter(row=>row.shipment_id===target&&sameLine(row)),'shipped_qty'))
     throw Error('This shipment has a booking allocation mismatch.')
    for(const row of linked){
     const booking=bookingLines.find(book=>book.id===row.booking_line_id)
     const available=Number(booking.qty)-Number(booking.short_qty||0)-sum(allocations.filter(a=>a.booking_line_id===booking.id),'qty')
     const movement=delta<0?-Math.min(-delta,Number(row.qty)-1):booked(booking)?Math.min(delta,Math.max(0,available)):0
     row.qty=Number(row.qty)+movement
     delta-=movement
     if(!delta)break
    }
    if(delta)throw Error(delta>0?'Ship quantity exceeds the available booking balance.':'This quantity would remove a booking allocation.')
   }
   write(lineTable,prior.find(row=>row.id===line.id),{...line,shipped_qty:entry.qty})
   line.shipped_qty=entry.qty
  }
  for(const row of allocations.filter(row=>row.shipment_id===target)){
   const old=find('shipping_booking_shipments',row.id)
   if(Number(old.qty)!==Number(row.qty))write('shipping_booking_shipments',old,row)
  }
  write(table,before,{...before,...header})
  return result(table,{mode:'edit',header,lines:requested},{notes:before.notes??null})
 }
 const allocations=rows('shipping_booking_shipments')
 const linked=allocations.filter(row=>kind==='booking'?prior.some(line=>row.booking_line_id===line.id):row.shipment_id===target).sort(byId)
 const payments=kind==='shipment'?rows('payment_settlements').filter(row=>row.shipment_id===target).sort(byId):[]
 const expected={header:null,lines:prior,allocations:linked}
 if(action==='delete'){
  if(kind==='booking'&&linked.length)throw Error('Resolve the related shipments before deleting this booking.')
  for(const line of prior)write(lineTable,line,null)
  if(kind==='shipment'){
   for(const row of linked)write('shipping_booking_shipments',row,null)
   for(const row of payments)write('payment_settlements',row,null)
  }
  write(table,before,null)
  return result(table,{}, {...expected,header:before,payments})
 }
 const proposed=input.header||{}
 const header=select(proposed,fields.filter(field=>Object.hasOwn(proposed,field)))
 for(const key of [date,'etd','eta'])if(header[key]==='')header[key]=null
 const automaticNumber=!before&&input.mode!=='historical'&&!String(header[number]||'').trim()
 if(automaticNumber)header[number]='Pending-'+target
 if(typeof header[number]!=='string'||!header[number].trim()||!/^\d{4}-\d{2}-\d{2}$/.test(header[date]||''))
  throw Error('Enter a document number and date.')
 header[number]=header[number].trim()
 if(rows(table).some(row=>row.id!==target&&String(row[number]).toLowerCase()===header[number].toLowerCase()))
  throw Error('This document number already exists.')
 const mode=kind==='booking'?'booking':input.mode
 if(kind==='shipment'&&(!['booked','manual','queued','historical'].includes(mode)||!['Open','Closed','Cancelled'].includes(header.status)))
  throw Error('Choose a shipment workflow and status.')
 if(mode==='booked'&&before||mode==='historical'&&prior.length)throw Error('Choose the workflow used to create this shipment.')
 const raw=input.lines||[]
 if(!Array.isArray(raw)||raw.length>300||Boolean(raw.length)===(mode==='historical'))throw Error('Choose valid document lines.')
 const lines=[],close=[],nextAllocations=[],seen=new Set()
 for(const line of raw){
  const order=find('orders',line.order_id),queue=line.queue_id&&find('order_queues',line.queue_id)
  const qty=Number(kind==='booking'?line.qty:line.shipped_qty),reference=mode==='booked'?line.booking_line_id:source(line)
  if(!order||line.queue_id&&queue?.order_id!==order.id||mode==='queued'&&!queue||seen.has(reference)||!Number.isFinite(qty)||qty<=0)
   throw Error('A selected line has an invalid order, queue or quantity.')
  seen.add(reference)
  const old=mode==='booked'?null:prior.find(row=>source(row)===reference)
  const next={id:old?.id||randomUUID(),[parent]:target,order_id:order.id,queue_id:queue?.id||null,
   [kind==='booking'?'qty':'shipped_qty']:qty}
  if(kind==='booking'){
   const allocated=linked.filter(row=>row.booking_line_id===next.id).reduce((total,row)=>total+Number(row.qty),0)
   const reserved=rows(lineTable).filter(row=>row.booking_id!==target&&source(row)===reference&&find(table,row.booking_id)?.status!=='Cancelled')
    .reduce((total,row)=>total+Number(row.qty),0)
   if(qty<allocated+Number(old?.short_qty||0)||header.status==='Cancelled'&&allocated||header.status!=='Cancelled'&&qty+reserved>Number(queue?.qty??order.total_qty))
    throw Error('Booking quantity exceeds the available balance.')
  }else{
   const shipped=rows(lineTable).filter(row=>row.shipment_id!==target&&(queue?row.queue_id===queue.id:row.order_id===order.id))
    .reduce((total,row)=>total+Number(row.shipped_qty),0)
   if(qty+shipped>Number(queue?.qty??order.total_qty)&&(mode!=='queued'||!line.close_queue||!String(line.close_reason||'').trim()))
    throw Error('Shipment quantity exceeds the available balance.')
   if(mode==='booked'){
    const booking=find('shipping_booking_lines',line.booking_line_id)
    const allocated=allocations.filter(row=>row.booking_line_id===line.booking_line_id).reduce((total,row)=>total+Number(row.qty),0)
    if(!booking||booking.order_id!==order.id||booking.queue_id!==next.queue_id||
      find('shipping_bookings',booking.booking_id)?.status==='Cancelled'||qty+allocated+Number(booking.short_qty||0)>Number(booking.qty))
     throw Error('Shipment quantity exceeds the booking balance.')
    dependencies.push(['shipping_bookings',booking.booking_id])
    const allocation={id:randomUUID(),shipment_id:target,booking_line_id:booking.id,qty}
    nextAllocations.push(allocation)
    write('shipping_booking_shipments',null,allocation)
   }
   if(mode==='queued'&&line.close_queue){
    close.push({id:queue.id,previous:queue.status,reason:String(line.close_reason||'')})
    if(queue.status!=='Completed')write('order_queues',queue,{...queue,status:'Completed'})
   }
  }
  lines.push(next)
  write(lineTable,old,{...old,...next})
 }
 for(const old of prior.filter(row=>!lines.some(next=>next.id===row.id))){
  if(kind==='booking'&&linked.some(row=>row.booking_line_id===old.id))throw Error('A removed booking line has recorded shipments.')
  write(lineTable,old,null)
 }
 let payment
 if(mode==='historical'&&input.payment){
  if(before||typeof input.payment!=='object'||Array.isArray(input.payment))throw Error('Use Payments to edit a saved settlement.')
  payment={id:randomUUID(),shipment_id:target,payload:input.payment}
  write('payment_settlements',null,{...payment,updated_at:stamp})
 }
 write(table,before,{...before,...header,id:target,created_at:before?.created_at||stamp},automaticNumber?[number]:[])
 return result(table,{header,lines,mode,allocations:nextAllocations,close,...(payment?{payment}:{})},
  {...expected,header:before?select(before,Object.keys(header)):null})
}
module.exports={build,keyOf}
