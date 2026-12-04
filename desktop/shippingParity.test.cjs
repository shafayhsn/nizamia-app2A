'use strict'
const assert=require('node:assert/strict')
const test=require('node:test')
const {build}=require('./operationalRecords.cjs')
const order='12345678-1234-1234-1234-123456789abc'
const booking='22345678-1234-1234-1234-123456789abc'
const id='32345678-1234-1234-1234-123456789abc'
const savedOrder={id:order,total_qty:100}
const stamp='2026-12-04T10:00:00Z'
const read=tables=>table=>tables[table]||[]
test('offline booking and shipment creates queue a unique provisional number',()=>{
 for(const [kind,number,date,mode,status,line] of [
  ['booking','booking_no','booking_date',undefined,'Confirmed',{order_id:order,qty:10}],
  ['shipment','shipment_no','shipment_date','manual','Open',{order_id:order,shipped_qty:10}],
 ]){
  const p=build({kind,action:'save',mode,header:{[number]:'',[date]:'2026-12-04',status},lines:[line]},read({orders:[savedOrder]}),stamp)
  assert.equal(p.payload.header[number],'Pending-'+p.target)
  assert.deepEqual(p.edits.at(-1).ignore,[number])
 }
})
test('short shipment updates its original booking line and rejects stale or excessive edits',()=>{
 const tables={shipping_bookings:[{id:booking,status:'Confirmed'}],shipping_booking_lines:[{id,booking_id:booking,order_id:order,qty:100,short_qty:2,short_reason:'2 pcs: damage'}],shipping_booking_shipments:[{booking_line_id:id,qty:90}]}
 const input={kind:'booking',action:'save',id:booking,shortage:{reason:' Missing stock ',lines:[{id,qty:8,previous:2}]}}
 const p=build(input,read(tables),stamp)
 assert.equal(p.edits[0].after.short_qty,10)
 assert.equal(p.edits[0].after.short_reason,'2 pcs: damage\n8 pcs: Missing stock')
 assert.equal(p.payload.shortage.lines[0].previous,2)
 for(const [qty,previous] of [[9,2],[8,0]]){
  assert.throws(()=>build({...input,shortage:{...input.shortage,lines:[{id,qty,previous}]}},read(tables),stamp),/balance/)
 }
})
