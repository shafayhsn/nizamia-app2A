import {saveOfflineOperation,usesOfflineOperations} from '../lib/offlineOperations'
import ShippingMultiFilter from './ShippingMultiFilter'
import {statusBadgeStyle,statusDisplay,configuredStatusOptions} from '../lib/statusColors'
import React,{useEffect,useMemo,useState} from 'react'
import {supabase} from '../lib/supabase'
import {Plus,Search,Settings,Edit3,Trash2,X,ChevronRight} from 'lucide-react'

const style={height:33,border:'1px solid #e5e7eb',borderRadius:7,padding:'0 9px',background:'#fff',fontSize:12,minWidth:0}
const th={textAlign:'left',padding:'11px 12px',fontSize:10,color:'#94a3b8',textTransform:'uppercase',position:'sticky',top:0,background:'#fafafa',zIndex:1}
const td={padding:'12px',fontSize:12,borderBottom:'1px solid #eef0f3'}
function usePref(k,initial){const [v,set]=useState(()=>{try{return JSON.parse(localStorage.getItem('nizamia.view.'+k))??initial}catch{return initial}});useEffect(()=>{try{localStorage.setItem('nizamia.view.'+k,JSON.stringify(v))}catch{}},[k,v]);return [v,set]}
const statusColours={'Draft':{background:'#f1f5f9',color:'#475569'},'Requested':{background:'#d4f2ff',color:'#164e8b'},'Confirmed':{background:'#dcfce7',color:'#166534'},'Cancelled':{background:'#fee2e2',color:'#991b1b'},'Gate-In':{background:'#dbeafe',color:'#1d4ed8'},'In-Transit':{background:'#dbeafe',color:'#1d4ed8'},'Discharged':{background:'#fef3c7',color:'#92400e'},'Gate-Out':{background:'#ede9fe',color:'#6d28d9'},'Delivered':{background:'#dcfce7',color:'#166534'}}
const n=x=>Number(x)||0
const total=(arr,key)=>arr.reduce((s,x)=>s+n(x[key]),0)
const fmt=x=>n(x).toLocaleString()
const statusOptions=['Draft','Requested','Confirmed','Partially Shipped','Short Shipped','Shipped','Cancelled']
function bookedValue(lines, queuePrices, orderPrices) {
 const totals = new Map()
 for (const line of lines) {
  const qty = n(line.qty)
  if (!qty) continue
  const queue = queuePrices[line.queue_id]
  const source = queue?.qty > 0 && queue.value > 0 ? queue : orderPrices[line.order_id]
  if (!(source?.qty > 0 && source.value > 0)) return '—'
  const value = Math.round((qty * source.value / source.qty) * 100) / 100
  totals.set(source.currency, (totals.get(source.currency) || 0) + value)
 }
 return [...totals].map(([currency, value]) =>
  `${currency} ${value.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}`
 ).join(' + ') || '—'
}
function derivedStatus(b){if(b.status==='Cancelled')return 'Cancelled';if(b.qty>0&&b.shipped>=b.qty)return 'Shipped';if(b.shortQty>0&&b.balance===0)return 'Short Shipped';if(b.shipped>0)return 'Partially Shipped';return b.status||'Draft'}

export default function BookingRecords({bookings,bookingLines,allocations,queues,orders,shipmentLines,pricedQueues,orderPrices,onRefresh,onCreateShipment}){
 const [search,setSearch]=usePref('bookings.search',''),[group,setGroup]=usePref('bookings.group','none'),[sort,setSort]=usePref('bookings.sort','booking_date:desc'),[status,setStatus]=usePref('bookings.status',[]),[columns,setColumns]=usePref('bookings.columns',{booking_no:true,booking_date:true,buyer:true,store:true,styles:true,po:true,source:true,qty:true,shipped:true,balance:true,etd:true,status:true})
 const [statusMenu,setStatusMenu]=useState(false),[menu,setMenu]=useState(false),[modal,setModal]=useState(null),[selected,setSelected]=useState(new Set()),[showCols,setShowCols]=useState(false),[error,setError]=useState('')
 const orderMap=useMemo(()=>Object.fromEntries(orders.map(o=>[o.id,o])),[orders])
 const queueMap=useMemo(()=>Object.fromEntries(queues.map(q=>[q.id,q])),[queues])
 const queuePrices=useMemo(()=>Object.fromEntries(pricedQueues.map(q=>[q.id,q])),[pricedQueues])
 const shippedMap=useMemo(()=>{const out={};allocations.forEach(a=>out[a.booking_line_id]=(out[a.booking_line_id]||0)+n(a.qty));return out},[allocations])
 const [shortBooking,setShortBooking]=useState(null)
 const [filterBuyer,setFilterBuyer]=useState(null)
 const data=useMemo(()=>bookings.map(b=>{const lines=bookingLines.filter(l=>l.booking_id===b.id),linked=lines.map(l=>orderMap[l.order_id]||{}),qty=total(lines,'qty'),shipped=lines.reduce((s,l)=>s+(shippedMap[l.id]||0),0);const shortQty=total(lines,'short_qty'),balance=lines.reduce((sum,l)=>sum+Math.max(0,n(l.qty)-(shippedMap[l.id]||0)-n(l.short_qty)),0);const buyerNames=[...new Set(linked.map(o=>(o.buyer_name||o.buyer?.name)?.trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));return {...b,lines,qty,shortQty,booked_value:bookedValue(lines,queuePrices,orderPrices),shipped,balance,buyerNames,buyer:buyerNames.join(', '),store:[...new Set(linked.map(o=>o.store_name).filter(Boolean))].join(', '),styles:[...new Set(linked.map(o=>o.style_number).filter(Boolean))].join(', '),po:[...new Set(linked.map(o=>o.po_number).filter(Boolean))].join(', '),source:lines.some(l=>l.queue_id)?(lines.every(l=>l.queue_id)?'Queue':'Mixed'):'Order'}}),[bookings,bookingLines,orderMap,shippedMap,queuePrices,orderPrices])
 const buyerOptions=useMemo(()=>[...new Set(data.flatMap(b=>b.buyerNames))].sort((a,b)=>a.localeCompare(b)),[data])
 const filtered=useMemo(()=>data.filter(b=>(!search||[b.booking_no,b.buyer,b.store,b.styles,b.po].join(' ').toLowerCase().includes(search.toLowerCase()))&&(!status.length||status.includes(derivedStatus(b)))&&(filterBuyer===null||b.buyerNames.some(name=>filterBuyer.includes(name)))).sort((a,b)=>{const [k,d]=sort.split(':');const av=a[k]??'',bv=b[k]??'';const c=typeof av==='number'?av-bv:String(av).localeCompare(String(bv),undefined,{numeric:true});return d==='desc'?-c:c}),[data,search,status,sort,filterBuyer])
 const grouped=useMemo(()=>{if(group==='none')return [{key:null,rows:filtered}];return Object.entries(Object.groupBy?Object.groupBy(filtered,b=>b[group]||'—'):filtered.reduce((o,b)=>{(o[b[group]||'—']??=[]).push(b);return o},{})).map(([key,rows])=>({key,rows}))},[filtered,group])
 const selectedRows=data.filter(b=>selected.has(b.id))
 const labels={booking_no:'Booking #',booking_date:'Booking Date',buyer:'Buyer',store:'Store',styles:'Style',po:'PO #',source:'Source',qty:'Booked Qty',booked_value:'Booked Value',shipped:'Shipped',balance:'Balance',etd:'ETD',status:'Status'}
 const visibleColumns={booked_value:true,...columns}
 const keys=Object.keys(labels).filter(k=>visibleColumns[k])
 const remainingBySource=useMemo(()=>{const out={};bookingLines.forEach(l=>{const key=l.queue_id?'q:'+l.queue_id:'o:'+l.order_id;const b=bookings.find(x=>x.id===l.booking_id);if(b?.status==='Cancelled')return;out[key]=(out[key]||0)+n(l.qty)});return out},[bookingLines,bookings])
 async function remove(){if(!selectedRows.length)return;const blocked=selectedRows.filter(b=>b.shipped>0);if(blocked.length){alert('Cannot delete bookings with recorded shipments. Resolve those shipments first.');return}if(!confirm(`Delete ${selectedRows.length} booking(s)? Their reserved quantities will be released.`))return;if(usesOfflineOperations()){
  try{for(const b of selectedRows)await saveOfflineOperation({kind:'booking',action:'delete',id:b.id,
   original:{booking_no:b.booking_no,notes:b.notes,status:b.status},originalLines:b.lines})}
  catch(error){setError(error.message);await onRefresh();return}
  setSelected(new Set());await onRefresh();return
 }
 for(const b of selectedRows){const {error:e}=await supabase.from('shipping_bookings').delete().eq('id',b.id);if(e){setError(e.message);return}}setSelected(new Set());await onRefresh()}
 return <div style={{display:'flex',flexDirection:'column',flex:1,minHeight:0,background:'#fff'}}>
 <div style={{padding:'12px 24px',display:'flex',alignItems:'center',gap:10,borderBottom:'1px solid #eef0f4',flexWrap:'wrap'}}><b style={{fontSize:20}}>Bookings</b>{[['TOTAL BOOKINGS',data.length],['PENDING',data.filter(b=>['Draft','Requested'].includes(derivedStatus(b))).length],['CONFIRMED',data.filter(b=>derivedStatus(b)==='Confirmed').length],['SHIPPED',data.filter(b=>['Shipped','Short Shipped'].includes(derivedStatus(b))).length]].map(([label,value])=><div key={label} style={{border:'1px solid #e5e7eb',borderRadius:8,padding:'6px 12px',minWidth:112}}><div style={{fontSize:9,color:'#9ca3af',fontWeight:700}}>{label}</div><b style={{fontSize:19}}>{value}</b></div>)}<div style={{marginLeft:'auto',position:'relative'}}><button className="btn btn-primary" onClick={()=>setMenu(!menu)}><Plus size={15}/> New Booking</button>{menu&&<div style={{position:'absolute',right:0,top:39,zIndex:100,background:'white',border:'1px solid #ddd',borderRadius:9,boxShadow:'0 8px 22px #0002',width:230}}>{[['queue','From Queue'],['order','From Order']].map(([v,l])=><button key={v} style={{width:'100%',padding:13,textAlign:'left',border:0,background:'white',cursor:'pointer',display:'flex',justifyContent:'space-between'}} onClick={()=>{setMenu(false);setModal({mode:v,booking:null})}}>{l}<ChevronRight size={15}/></button>)}</div>}</div></div>
 <div style={{padding:'8px 24px',display:'flex',gap:8,alignItems:'center',borderBottom:'1px solid #eee',flexWrap:'wrap'}}><div style={{position:'relative',flex:'1 1 170px',maxWidth:250}}><Search size={14} style={{position:'absolute',left:9,top:10,color:'#94a3b8'}}/><input style={{...style,width:'100%',paddingLeft:29}} placeholder="Search bookings..." value={search} onChange={e=>setSearch(e.target.value)}/></div><select style={style} value={group} onChange={e=>setGroup(e.target.value)}><option value="none">☰ No Group</option><option value="buyer">By Buyer</option><option value="store">By Store</option><option value="status">By Status</option></select><select style={style} value={sort} onChange={e=>setSort(e.target.value)}><option value="booking_date:desc">Date New → Old</option><option value="booking_date:asc">Date Old → New</option><option value="booking_no:asc">Booking # Asc</option><option value="qty:desc">Qty High → Low</option></select><ShippingMultiFilter label="Buyer" options={buyerOptions} selected={filterBuyer} onChange={setFilterBuyer}/><div style={{position:'relative'}}><button className="btn btn-secondary" onClick={()=>setStatusMenu(v=>!v)}>Status: {status.length?`${status.length} selected`:'All'} ▾</button>{statusMenu&&<div style={{position:'absolute',top:38,right:0,zIndex:100,background:'#fff',padding:12,minWidth:175,border:'1px solid #ddd',boxShadow:'0 8px 22px #0002',borderRadius:8}}><button className="btn btn-secondary" style={{width:'100%',marginBottom:8}} onClick={()=>setStatus([])}>Clear filters</button>{statusOptions.map(v=><label key={v} style={{display:'flex',gap:8,padding:'5px 0',fontSize:12}}><input type="checkbox" checked={status.includes(v)} onChange={e=>setStatus(prev=>e.target.checked?[...prev,v]:prev.filter(x=>x!==v))}/>{v}</label>)}<button className="btn btn-primary" style={{width:'100%',marginTop:8}} onClick={()=>setStatusMenu(false)}>Done</button></div>}</div><span style={{marginLeft:'auto',fontSize:11,color:'#64748b'}}>{selected.size} selected</span><button className="btn btn-secondary" title={usesOfflineOperations()?'Record a short shipment in the web app':''} disabled={usesOfflineOperations()||selectedRows.length!==1||!selectedRows[0]?.shipped||!selectedRows[0]?.balance||['Draft','Cancelled'].includes(selectedRows[0]?.status)} onClick={()=>setShortBooking(selectedRows[0])}>Mark as Short Shipped</button><button className="btn btn-secondary" disabled={selectedRows.length!==1} title="Edit Booking" onClick={()=>setModal({mode:'edit',booking:selectedRows[0]})}><Edit3 size={15}/></button><button className="btn btn-secondary" disabled={!selectedRows.length} title="Delete Booking" onClick={remove}><Trash2 size={15}/></button><button className="btn btn-secondary" title="Column Settings" onClick={()=>setShowCols(!showCols)}><Settings size={15}/></button></div>
 {error&&<div role="alert" style={{padding:9,color:'#b91c1c'}}>{error}</div>}
 <div style={{overflow:'auto',flex:1}}><table style={{borderCollapse:'collapse',width:'100%',minWidth:950}}><thead><tr><th style={th}><input type="checkbox" checked={filtered.length>0&&filtered.every(b=>selected.has(b.id))} onChange={e=>setSelected(e.target.checked?new Set(filtered.map(b=>b.id)):new Set())}/></th>{keys.map(k=><th key={k} style={{...th,textAlign:['qty','booked_value','shipped','balance'].includes(k)?'right':'left'}}>{labels[k]}</th>)}</tr></thead><tbody>{grouped.map(g=><React.Fragment key={g.key||'all'}>{g.key!==null&&<tr style={{background:'#dceefa'}}><td colSpan={keys.length+1} style={{...td,fontWeight:700}}>{g.key} — {g.rows.length} bookings <span style={{float:'right'}}>Qty: {fmt(total(g.rows,'qty'))} · Shipped: {fmt(total(g.rows,'shipped'))}</span></td></tr>}{g.rows.map(b=><tr key={b.id} onDoubleClick={()=>setModal({mode:'edit',booking:b})}><td style={td}><input type="checkbox" checked={selected.has(b.id)} onChange={e=>setSelected(p=>{const v=new Set(p);e.target.checked?v.add(b.id):v.delete(b.id);return v})}/></td>{keys.map(k=><td key={k} style={{...td,textAlign:['qty','booked_value','shipped','balance'].includes(k)?'right':'left'}}>{k==='status'?<span style={{background:'#eef4ff',color:'#1d4ed8',padding:'4px 8px',borderRadius:12,fontWeight:700}} title={b.lines.map(l=>l.short_reason).filter(Boolean).join('\n')||undefined}>{derivedStatus(b)}</span>:['qty','shipped','balance'].includes(k)?fmt(b[k]):b[k]||'—'}</td>)}</tr>)}</React.Fragment>)}</tbody></table></div>
 <div style={{padding:'10px 24px',background:'#f7f7f8',display:'flex',justifyContent:'space-between',fontSize:12,fontWeight:700,borderTop:'1px solid #e5e7eb'}}><span>{filtered.length} BOOKINGS</span><span>Booked: {fmt(total(filtered,'qty'))} · Shipped: {fmt(total(filtered,'shipped'))} · Balance: {fmt(total(filtered,'balance'))}{total(filtered,'shortQty')>0&&<> · Short: {fmt(total(filtered,'shortQty'))}</>}</span></div>
 {showCols&&<div style={{position:'fixed',inset:0,background:'#0004',zIndex:400,display:'flex',justifyContent:'flex-end'}} onClick={()=>setShowCols(false)}><div style={{background:'#fff',padding:24,width:350,overflow:'auto'}} onClick={e=>e.stopPropagation()}><div style={{display:'flex',justifyContent:'space-between'}}><b>Manage Columns</b><button className="btn btn-secondary" onClick={()=>setShowCols(false)}><X size={14}/></button></div>{Object.entries(labels).map(([k,v])=><label key={k} style={{display:'flex',gap:10,padding:'9px 0',fontSize:12}}><input type="checkbox" checked={!!visibleColumns[k]} onChange={e=>setColumns(c=>({...c,[k]:e.target.checked}))}/>{v}</label>)}</div></div>}
 {shortBooking&&<ShortShipmentDialog booking={shortBooking} orderMap={orderMap} shippedMap={shippedMap} onClose={()=>setShortBooking(null)} onSaved={()=>{setShortBooking(null);return onRefresh()}}/>}
 {modal&&<BookingEditor {...{modal,orders,queues,bookingLines,allocations,shipmentLines,bookings,remainingBySource,orderMap,queueMap,onRefresh}} onClose={()=>setModal(null)}/>}
 </div>
}

function ShortShipmentDialog({ booking, orderMap, shippedMap, onClose, onSaved }) {
 const [amounts,setAmounts]=useState({})
 const [reason,setReason]=useState('')
 const [saving,setSaving]=useState(false)
 const [error,setError]=useState('')
 const lines=booking.lines.map(line=>({...line,pending:Math.max(0,n(line.qty)-(shippedMap[line.id]||0)-n(line.short_qty))})).filter(line=>line.pending>0)
 const changes=lines.filter(line=>n(amounts[line.id])!==0)
 const valid=changes.length>0&&changes.every(line=>Number.isInteger(n(amounts[line.id]))&&n(amounts[line.id])>0&&n(amounts[line.id])<=line.pending)
 async function save(event) {
  event.preventDefault()
  if (!valid||!reason.trim()||saving) return
  setSaving(true)
  setError('')
  const {error}=await supabase.rpc('record_booking_shortage',{
   p_booking_id:booking.id,
   p_lines:changes.map(line=>({id:line.id,qty:n(amounts[line.id]),previous:n(line.short_qty)})),
   p_reason:reason.trim()
  })
  if(error){setError(error.message);setSaving(false);return}
  await onSaved()
 }
 return <div style={{position:'fixed',inset:0,background:'#0005',zIndex:420,display:'grid',placeItems:'center',padding:16}}>
  <form role="dialog" aria-modal="true" aria-labelledby="short-shipment-title" onSubmit={save} style={{width:'min(560px, 100%)',maxHeight:'85vh',overflow:'auto',background:'#fff',borderRadius:12,padding:22}}>
   <h3 id="short-shipment-title" style={{marginTop:0}}>Mark as Short Shipped</h3>
   <p>{booking.booking_no} · {fmt(booking.balance)} pcs pending</p>
   <table style={{width:'100%'}}><thead><tr><th style={th}>Style / Factory Ref</th><th style={th}>Pending</th><th style={th}>Short Qty</th></tr></thead>
    <tbody>{lines.map(line=>{const order=orderMap[line.order_id]||{};return <tr key={line.id}>
     <td style={td}>{[order.style_number,order.factory_ref].filter(Boolean).join(' / ')||'—'}</td><td style={td}>{fmt(line.pending)}</td>
     <td style={td}><input aria-label={`Short quantity for ${order.factory_ref||order.style_number||line.id}`} type="number" min={0} max={line.pending} step={1} style={{...style,width:90}} value={amounts[line.id]??''} onChange={e=>setAmounts(d=>({...d,[line.id]:e.target.value}))}/></td>
    </tr>})}</tbody>
   </table>
   <label style={{display:'block',marginTop:14}}>Reason for short shipment
    <textarea style={{...style,display:'block',width:'100%',height:65,padding:8,marginTop:5}} required value={reason} onChange={e=>setReason(e.target.value)}/>
   </label>
   {error&&<p role="alert" style={{color:'#b91c1c'}}>{error}</p>}
   <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:15}}>
    <button type="button" className="btn btn-secondary" disabled={saving} onClick={onClose}>Cancel</button>
    <button type="submit" className="btn btn-primary" disabled={saving||!valid||!reason.trim()}>{saving?'Saving…':'Save'}</button>
   </div>
  </form>
 </div>
}

function BookingEditor({modal,orders,queues,bookingLines,allocations,shipmentLines,bookings,remainingBySource,orderMap,queueMap,onRefresh,onClose}){
 const b=modal.booking;const [mode,setMode]=useState(modal.mode==='edit'?'queue':modal.mode)
 const [showNotes,setShowNotes]=useState(false)
 const [form,setForm]=useState({booking_no:b?.booking_no||'',booking_date:b?.booking_date||new Date().toISOString().slice(0,10),etd:b?.etd||'',eta:b?.eta||'',status:b?.status||'Draft',notes:b?.notes||''})
 const [checked,setChecked]=useState(()=>new Set(b?b.lines.map(l=>(l.queue_id?'q:':'o:')+(l.queue_id||l.order_id)):[]))
 const [lines,setLines]=useState(()=>b?Object.fromEntries(b.lines.map(l=>[(l.queue_id?'q:':'o:')+(l.queue_id||l.order_id),String(l.qty)])): {})
 const [query,setQuery]=useState(''),[buyerFilter,setBuyerFilter]=useState(''),[storeFilter,setStoreFilter]=useState(''),[styleFilter,setStyleFilter]=useState(''),[jobFilter,setJobFilter]=useState(''),[statusFilter,setStatusFilter]=useState(''),[groupBy,setGroupBy]=useState('none'),[sortBy,setSortBy]=useState('style'),[saving,setSaving]=useState(false),[error,setError]=useState('')
 const queueOptions=queues.map(q=>{const o=orderMap[q.order_id]||{};return {key:'q:'+q.id,order_id:q.order_id,queue_id:q.id,qty:n(q.qty),style:o.style_number||'',po:o.po_number||'',buyer:o.buyer_name||'',store:o.store_name||'',job:o.job_number||'',ref:o.factory_ref||o.factory_ref_no||o.factory_reference||'',status:q.status||'',source:q.q_number||'Queue',label:`${q.q_number||'Queued'} · ${o.style_number||''} · ${o.buyer_name||''} · ${q.label||''}`}})
 const orderOptions=orders.filter(o=>!queues.some(q=>q.order_id===o.id)).map(o=>({key:'o:'+o.id,order_id:o.id,queue_id:null,qty:n(o.total_qty||o.quantity||o.qty),style:o.style_number||'',po:o.po_number||'',buyer:o.buyer_name||'',store:o.store_name||'',job:o.job_number||'',ref:o.factory_ref||o.factory_ref_no||o.factory_reference||'',status:o.status||'',source:'Order',label:`${o.style_number||''} · ${o.po_number||''} · ${o.store_name||''} · ${o.buyer_name||''}`}))
 const allOptions=[...queueOptions,...orderOptions]
 const options=mode==='queue'?queueOptions:orderOptions
 const filterValues=(key)=>[...new Set(options.map(o=>o[key]).filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true}))
 const visibleOptions=options.filter(o=>(!query||[o.style,o.po,o.buyer,o.store,o.job,o.source,o.label].join(' ').toLowerCase().includes(query.toLowerCase()))&&(!buyerFilter||o.buyer===buyerFilter)&&(!storeFilter||o.store===storeFilter)&&(!styleFilter||o.style===styleFilter)&&(!jobFilter||o.job===jobFilter)&&(!statusFilter||o.status===statusFilter)).sort((a,b)=>String(a[sortBy]||'').localeCompare(String(b[sortBy]||''),undefined,{numeric:true}))
 const groupedOptions=groupBy==='none'?[{label:null,items:visibleOptions}]:Object.entries(visibleOptions.reduce((out,o)=>{(out[o[groupBy]||'Unassigned']??=[]).push(o);return out},{})).map(([label,items])=>({label,items}))
 const chosen=Object.entries(lines).filter(([key,qty])=>checked.has(key)&&n(qty)>0)
 const existingLines=b?bookingLines.filter(l=>l.booking_id===b.id):[]
 const toggleChecked=(key,on)=>setChecked(prev=>{const next=new Set(prev);on?next.add(key):next.delete(key);return next})
 const toggleGroup=(items,on)=>setChecked(prev=>{const next=new Set(prev);items.forEach(o=>on?next.add(o.key):next.delete(o.key));return next})
 const groupAll=items=>items.length>0&&items.every(o=>checked.has(o.key))
 const groupSome=items=>items.some(o=>checked.has(o.key))&&!groupAll(items)
 const shippedByKey={};existingLines.forEach(l=>{const key=(l.queue_id?'q:':'o:')+(l.queue_id||l.order_id);shippedByKey[key]=allocations.filter(a=>a.booking_line_id===l.id).reduce((s,a)=>s+n(a.qty),n(l.short_qty))})
 async function save(){if(usesOfflineOperations()&&!form.booking_no.trim()){setError('Booking number is required for an offline booking.');return}if(!chosen.length){setError('Select at least one source and enter a positive booking quantity.');return}if([...checked].some(key=>!n(lines[key]))){setError('Enter a booking quantity for every selected line.');return}for(const [key,qty] of chosen){const opt=allOptions.find(x=>x.key===key)||existingLines.map(l=>({key:(l.queue_id?'q:':'o:')+(l.queue_id||l.order_id),qty:n(l.qty),order_id:l.order_id,queue_id:l.queue_id})).find(x=>x.key===key);if(!opt){setError('One selected source no longer exists.');return}const other=(remainingBySource[key]||0)-(b?existingLines.filter(l=>(l.queue_id?'q:':'o:')+(l.queue_id||l.order_id)===key).reduce((s,l)=>s+n(l.qty),0):0);if(n(qty)>Math.max(0,opt.qty-other)+.0001){setError(`Booking quantity exceeds available quantity for ${key}.`);return}if(n(qty)<(shippedByKey[key]||0)){setError('Cannot reduce booking below shipped and short quantities.');return}}
  if(usesOfflineOperations()){
  setSaving(true);setError('')
  try{
   const oldOptions=existingLines.map(l=>({...l,key:(l.queue_id?'q:':'o:')+(l.queue_id||l.order_id)}))
   const desired=chosen.map(([key,qty])=>{
    const opt=allOptions.find(x=>x.key===key)||oldOptions.find(x=>x.key===key)
    return {order_id:opt.order_id,queue_id:opt.queue_id,qty:n(qty)}
   })
   await saveOfflineOperation({kind:'booking',action:'save',id:b?.id,original:b,originalLines:b?.lines,header:form,lines:desired})
   await onRefresh();onClose()
  }catch(error){setError(error.message)}finally{setSaving(false)}
  return
 }
 setSaving(true);setError('');try{let id=b?.id;const {data,error:e}=b?await supabase.from('shipping_bookings').update(form).eq('id',id).select('id').single():await supabase.from('shipping_bookings').insert(form).select('id').single();if(e)throw e;id=data.id;const desired=chosen.map(([key,qty])=>{const opt=allOptions.find(x=>x.key===key)||existingLines.map(l=>({key:(l.queue_id?'q:':'o:')+(l.queue_id||l.order_id),order_id:l.order_id,queue_id:l.queue_id})).find(x=>x.key===key);return {booking_id:id,order_id:opt.order_id,queue_id:opt.queue_id,qty:n(qty)}});if(b){for(const l of existingLines){const key=(l.queue_id?'q:':'o:')+(l.queue_id||l.order_id);const found=desired.find(x=>(x.queue_id?'q:':'o:')+(x.queue_id||x.order_id)===key);if(!found){if(shippedByKey[key])throw Error('Cannot remove a line with shipped or short quantities');const {error:de}=await supabase.from('shipping_booking_lines').delete().eq('id',l.id);if(de)throw de}else{const {error:ue}=await supabase.from('shipping_booking_lines').update({qty:found.qty}).eq('id',l.id);if(ue)throw ue}}}const existingKeys=new Set(existingLines.map(l=>(l.queue_id?'q:':'o:')+(l.queue_id||l.order_id)));const add=desired.filter(l=>!existingKeys.has((l.queue_id?'q:':'o:')+(l.queue_id||l.order_id)));if(add.length){const {error:le}=await supabase.from('shipping_booking_lines').insert(add);if(le)throw le}await onRefresh();onClose()}catch(e){setError(e.message||'Could not save booking')}finally{setSaving(false)}}
 return <div style={{position:'fixed',inset:0,zIndex:450,background:'#0007',display:'flex',alignItems:'center',justifyContent:'center',padding:16}}><div style={{width:'min(850px,95vw)',height:'min(760px,90vh)',background:'white',borderRadius:12,display:'flex',flexDirection:'column',overflow:'hidden'}}><div style={{padding:'14px 20px',display:'flex',alignItems:'center',gap:10,borderBottom:'1px solid #eee'}}><div style={{flex:1}}><b>{b?'Edit Booking':'New Booking'}</b><div style={{fontSize:11,color:'#94a3b8',marginTop:3}}>Select booking lines and enter quantities</div></div><select aria-label="Booking status" style={{...style,minWidth:140,...statusBadgeStyle(form.status,{},'bookings'),fontWeight:700}} value={form.status} onChange={e=>setForm(f=>({...f,status:e.target.value}))}>{configuredStatusOptions('bookings',['Draft','Requested','Confirmed','Cancelled']).map(v=><option key={v} value={v}>{statusDisplay(v,'bookings')}</option>)}</select><button className={mode==='queue'?'btn btn-primary':'btn btn-secondary'} onClick={()=>setMode('queue')}>From Queue</button><button className={mode==='order'?'btn btn-primary':'btn btn-secondary'} onClick={()=>setMode('order')}>From Order</button><button className="btn btn-secondary" onClick={onClose}><X size={15}/></button></div><div style={{padding:'16px 18px',flex:1,minHeight:0,display:'flex',flexDirection:'column'}}><div style={{display:'grid',gridTemplateColumns:'minmax(130px,1.2fr) repeat(3,minmax(130px,1fr))',gap:9,marginBottom:12,maxWidth:730}}>{[['booking_no','Booking #','text'],['booking_date','Booking Date','date'],['etd','ETD','date'],['eta','ETA','date']].map(([key,label,type])=><label key={key} style={{fontSize:11,fontWeight:700}}>{label}<input type={type} style={{...style,width:'100%',marginTop:5}} value={form[key]} readOnly={key==='booking_no'&&!usesOfflineOperations()} placeholder={key==='booking_no'&&!usesOfflineOperations()?'Assigned on save':undefined} onChange={e=>setForm(f=>({...f,[key]:e.target.value}))}/></label>)}</div>
 <div aria-label="Booking source Tool Tray" style={{display:'flex',alignItems:'center',gap:6,marginBottom:9,flexWrap:'wrap'}}>
 <div style={{position:'relative',width:145,flex:'0 0 145px'}}><Search size={13} style={{position:'absolute',left:8,top:10,color:'#94a3b8'}}/><input aria-label="Search orders or queues" placeholder="Search..." value={query} onChange={e=>setQuery(e.target.value)} style={{...style,width:'100%',paddingLeft:27}}/></div>
 <select aria-label="Group booking sources" style={{...style,maxWidth:112}} value={groupBy} onChange={e=>setGroupBy(e.target.value)}><option value="none">No Group</option><option value="buyer">By Buyer</option><option value="store">By Store</option><option value="style">By Style</option><option value="job">By Job</option><option value="status">By Status</option></select>
 <select aria-label="Sort booking sources" style={{...style,maxWidth:108}} value={sortBy} onChange={e=>setSortBy(e.target.value)}><option value="style">Style ↑</option><option value="po">PO # ↑</option><option value="buyer">Buyer ↑</option><option value="store">Store ↑</option><option value="job">Job ↑</option></select>
 {[['Buyer',buyerFilter,setBuyerFilter,'buyer'],['Store',storeFilter,setStoreFilter,'store'],['Style',styleFilter,setStyleFilter,'style'],['Job',jobFilter,setJobFilter,'job'],['Status',statusFilter,setStatusFilter,'status']].map(([label,value,setValue,key])=><select key={key} aria-label={'Filter '+label} style={{...style,maxWidth:105,flex:'1 1 78px'}} value={value} onChange={e=>setValue(e.target.value)}><option value="">{label}: All</option>{filterValues(key).map(v=><option key={v} value={v}>{v}</option>)}</select>)}
 </div>
 <div style={{flex:1,minHeight:160,overflow:'auto',border:'1px solid #e5e7eb',borderRadius:8}}><table style={{width:'100%',borderCollapse:'collapse',minWidth:710}}><thead><tr><th style={th}><input aria-label="Select all visible booking sources" type="checkbox" checked={groupAll(visibleOptions)} ref={el=>{if(el)el.indeterminate=groupSome(visibleOptions)}} onChange={e=>toggleGroup(visibleOptions,e.target.checked)}/></th>{['Order / Factory Ref #','PO #','Buyer / Store','Job','Available','Book Qty','Bal'].map(h=><th key={h} style={th}>{h}</th>)}</tr></thead><tbody>{groupedOptions.map(g=><React.Fragment key={g.label||'all'}>{g.label&&<tr style={{background:'#e5f2fc'}}><td colSpan={8} style={{...td,fontWeight:700}}><label style={{display:'flex',alignItems:'center',gap:9}}><input type="checkbox" aria-label={'Select group '+g.label} checked={groupAll(g.items)} ref={el=>{if(el)el.indeterminate=groupSome(g.items)}} onChange={e=>toggleGroup(g.items,e.target.checked)}/>{g.label} — {g.items.length} sources</label></td></tr>}{g.items.map(o=>{const reserved=Math.max(0,(remainingBySource[o.key]||0)-(b?existingLines.filter(l=>(l.queue_id?'q:':'o:')+(l.queue_id||l.order_id)===o.key).reduce((sum,l)=>sum+n(l.qty),0):0));const available=Math.max(0,o.qty-reserved);const entered=n(lines[o.key]);return <tr key={o.key} style={{background:checked.has(o.key)?'#f5faff':'white'}}><td style={td}><input type="checkbox" aria-label={'Select '+o.label} checked={checked.has(o.key)} onChange={e=>toggleChecked(o.key,e.target.checked)}/></td><td style={td}><b>{o.style||'—'}</b><div style={{fontSize:10,color:'#64748b'}}>{o.ref||o.source}</div></td><td style={td}>{o.po||'—'}</td><td style={td}>{o.buyer}<div style={{fontSize:10,color:'#64748b'}}>{o.store}</div></td><td style={td}>{o.job||'—'}</td><td style={{...td,textAlign:'right'}}>{fmt(available)}</td><td style={td}><input aria-label={'Book quantity '+o.label} type="number" min="0" max={available} style={{...style,width:88}} value={lines[o.key]??''} onChange={e=>{const v=e.target.value;if(v!==''&&(Number(v)<0||Number(v)>available))return;setLines(p=>({...p,[o.key]:v}));if(n(v)>0)toggleChecked(o.key,true)}}/></td><td style={{...td,textAlign:'right',fontWeight:600,color:entered>available?'#b91c1c':'#334155'}}>{fmt(available-(checked.has(o.key)?entered:0))}</td></tr>})}</React.Fragment>)}{!visibleOptions.length&&<tr><td colSpan={8} style={{...td,textAlign:'center',color:'#64748b'}}>No matching sources</td></tr>}</tbody></table></div>
 {error&&<div style={{color:'#b91c1c',padding:10,fontSize:12}}>{error}</div>}</div><div style={{padding:16,borderTop:'1px solid #eee',display:'flex',justifyContent:'space-between',alignItems:'center'}}><b>{chosen.length} lines · {fmt(chosen.reduce((s,[,q])=>s+n(q),0))} pcs</b><div style={{display:'flex',gap:8,alignItems:'center'}}><button className="btn btn-secondary" onClick={()=>setShowNotes(v=>!v)}>{showNotes?'− Notes':'+ Notes'}</button><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={saving} onClick={save}>{saving?'Saving...':'Save Booking'}</button></div></div>{showNotes&&<div style={{padding:"8px 16px 12px",borderTop:"1px solid #eee"}}><textarea aria-label="Optional booking notes" placeholder="Optional booking notes" style={{...style,width:'100%',height:55,padding:9}} value={form.notes} onChange={e=>setForm(f=>({...f,notes:e.target.value}))}/></div>}</div></div>
}
