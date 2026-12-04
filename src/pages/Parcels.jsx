import { useLocation } from 'react-router-dom'
import { createPortal } from 'react-dom'
import useManagedPopup from '../components/ui/useManagedPopup'
import React, { useEffect, useMemo, useState, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { loadSetting } from '../lib/settingsStore'
import { statusBadgeStyle, statusDisplay } from '../lib/statusColors'
import { loadSamplingStore } from '../lib/samplingStore'
import { FileText, Plus, RefreshCw, Truck, Pencil, Trash2, CheckCheck, ExternalLink, ArrowDownUp, Layers, Settings2, ListFilter } from 'lucide-react'
import { useAppDialogs } from '../components/ui/AppDialogs'
import { formatDate } from '../lib/utils'
import { useAuth } from '../lib/authContext'

const card = { background:'#fff', border:'1px solid #ececec', borderRadius:12, boxShadow:'0 1px 2px rgba(0,0,0,.03)' }
const inp = { height:34, padding:'0 10px', border:'1px solid #e5e7eb', borderRadius:8, fontSize:12, width:'100%', boxSizing:'border-box', outline:'none' }
const btn = { height:32, padding:'0 12px', border:'1px solid #e5e7eb', borderRadius:8, background:'#fff', fontSize:12, fontWeight:600, cursor:'pointer' }

// Match the source fields used in Sampling & Approvals. Older browser metadata is fallback only.
const sampleWashColour = (sample, meta = {}) => {
  const snapshot = Array.isArray(sample.wash_snapshot) ? sample.wash_snapshot : []
  const names = [...new Set(snapshot.map(w => w?.color_name || w?.colour_name || w?.wash_color || w?.wash_colour).filter(Boolean))]
  const colours = Array.isArray(sample.colours) ? sample.colours.filter(Boolean).join(', ') : ''
  return names.join(', ') || colours || sample.wash_color || sample.wash_colour || meta.washColor || meta.washColour || '—'
}
const sampleSizeLabel = (sample, meta = {}) =>
  sample.base_size || (Array.isArray(sample.sizes) ? sample.sizes.filter(Boolean).join(', ') : '') || sample.size || meta.sampleSize || '—'


const TRACKING_STATUSES=['Dispatched','In-Transit','On Hold','Returned','Out for Delivery','Delivered']
const STATUS_STYLES={
 'Draft':{background:'#f3f4f6',color:'#4b5563'},
 'Dispatched':{background:'#dbeafe',color:'#1d4ed8'},
 'In-Transit':{background:'#ede9fe',color:'#6d28d9'},
 'On Hold':{background:'#fef3c7',color:'#92400e'},
 'Returned':{background:'#fee2e2',color:'#b91c1c'},
 'Out for Delivery':{background:'#e0f2fe',color:'#0369a1'},
 'Delivered':{background:'#dcfce7',color:'#166534'}
}
const statusPill=s=><span style={{...STATUS_STYLES[s],padding:'4px 9px',borderRadius:20,fontSize:11,fontWeight:700,whiteSpace:'nowrap'}}>{s}</span>
const fromDb=p=>({...p,trackingNo:p.tracking_no||'',trackingUrl:p.tracking_url||'',dispatchDate:p.dispatch_date||'',customItems:p.custom_items||[],items:p.items||[],deliveredAt:p.delivered_at,receivedBy:p.received_by||''})
const toDb=p=>({id:p.id,status:p.status||'Draft',courier:p.courier||'',tracking_no:p.trackingNo||'',tracking_url:p.trackingUrl||'',dispatch_date:p.dispatchDate||null,notes:p.notes||'',items:p.items||[],custom_items:p.customItems||[]})
const validTrackingUrl=value=>{try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)?u.href:null}catch{return null}}
const PREF_KEY='app2a.parcels.view.v1'
const readPrefs=()=>{try{return JSON.parse(sessionStorage.getItem(PREF_KEY)||'{}')}catch{return {}}}

async function openPrint(html, title, onBlocked) {
  const documentHtml = `<html><head><title>${title}</title><style>
    @page{size:A4 portrait;margin:15mm} html,body{margin:0;padding:0} body{font-family:Arial,sans-serif;color:#111;font-size:12px} .invoice-page{min-height:calc(297mm - 30mm);display:flex;flex-direction:column;box-sizing:border-box}
    h1,h2,h3{margin:0}
    .head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:12px;margin-bottom:14px}
    .muted{color:#666;font-size:12px}
    table{width:100%;border-collapse:collapse;margin-top:10px}
    th,td{border:1px solid #222;padding:6px 7px;font-size:12px;vertical-align:top}
    th{background:#f3f4f6;text-align:left}
    .two{display:grid;grid-template-columns:1fr 1fr;gap:14px}
    .box{border:1px solid #222;padding:10px}
    .section{margin-top:14px}
    .right{text-align:right}
    .head h1{font-size:24px}.head h2{font-size:17px;font-weight:500;margin-top:4px}.box{line-height:1.5;min-height:125px;font-size:13px}.two .box h3{font-size:17px;margin-bottom:7px}.two .box>div{overflow-wrap:anywhere}.invoice-signatures{display:grid;grid-template-columns:1fr 1fr;gap:32px;margin-top:auto;padding-top:36px;break-inside:avoid}.invoice-signatures>div{border-top:1px solid #111;padding-top:8px}thead{display:table-header-group}tr{break-inside:avoid}
  </style></head><body>${html}</body></html>`
  if (window.location.protocol === 'app2a:') {
    const response = await fetch('/api/offline/pdf', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({html:documentHtml,filename:title})
    })
    if (!response.ok) throw Error((await response.json()).error || 'PDF generation failed')
    return
  }
  const w = window.open('', '_blank', 'width=1000,height=800')
  if (!w) { onBlocked?.(); return }
  w.document.write('<!doctype html>' + documentHtml)
  w.document.close(); w.focus(); setTimeout(()=>w.print(), 350)
}

export function ParcelBuilderModal({ poolRows, onClose, onCreated }) {
  const { Dialogs } = useAppDialogs()
  const [selected, setSelected] = useState(poolRows.map(r => r.sampleId))
  const [customItems, setCustomItems] = useState([])
  const [sampleDetails,setSampleDetails]=useState({})
  const buyerIds=[...new Set(poolRows.map(r=>r.order.buyer_id).filter(Boolean))]
  const buyerId=buyerIds.length===1?buyerIds[0]:null
  const [addresses,setAddresses]=useState([])
  const [contacts,setContacts]=useState([])
  const [addressId,setAddressId]=useState('')
  const [contactId,setContactId]=useState('')
  const [consigneeError,setConsigneeError]=useState('')
  useEffect(()=>{
    if(!buyerId){setConsigneeError(buyerIds.length>1?'Select samples from one buyer per parcel':'No buyer linked to sample order');return}
    let cancelled=false
    Promise.all(['addresses','contacts'].map(async type=>{
      if(window.location.protocol==='app2a:'){
        const {data,error}=await supabase.from(type==='addresses'?'buyer_addresses':'buyer_contacts').select('*').eq('buyer_id',buyerId)
        if(error)throw error
        return data||[]
      }

      const r=await fetch('/api/oms?action=list&type='+type+'&buyerId='+encodeURIComponent(buyerId))
      const j=await r.json();if(!r.ok)throw Error(j.error||'Unable to load buyer details');return j.data||[]
    })).then(([a,c])=>{if(cancelled)return;setAddresses(a);setContacts(c);setAddressId(a.find(x=>x.is_default)?.id||a[0]?.id||'');setContactId(c.find(x=>x.is_default)?.id||c[0]?.id||'');setConsigneeError('')}).catch(e=>{if(!cancelled)setConsigneeError(e.message)})
    return()=>{cancelled=true}
  },[buyerId])
  const updateSample=(id,key,value)=>setSampleDetails(prev=>({...prev,[id]:{...prev[id],[key]:value}}))
  const allRows = poolRows.filter(r => selected.includes(r.sampleId))
  const canCreate = (allRows.length > 0 || customItems.some(x => x.description?.trim())) && !!buyerId && !!addressId && !consigneeError
  const totalQty=allRows.reduce((n,r)=>n+Math.max(0,Number(sampleDetails[r.sampleId]?.qty??r.sample.req_pcs??1)),0)+customItems.filter(x=>x.description.trim()).reduce((n,x)=>n+Math.max(0,Number(x.qty||0)),0)
  const totalInvoice=allRows.reduce((n,r)=>n+Math.max(0,Number(sampleDetails[r.sampleId]?.qty??r.sample.req_pcs??1))*Math.max(0,Number(sampleDetails[r.sampleId]?.unitValue??1)),0)+customItems.filter(x=>x.description.trim()).reduce((n,x)=>n+Math.max(0,Number(x.qty||0))*Math.max(0,Number(x.unitValue||0)),0)

  const setCustom = (idx, key, value) => setCustomItems(arr => arr.map((x, i) => i === idx ? { ...x, [key]: value } : x))
  const addCustom = () => setCustomItems(arr => [...arr, { description:'', qty:1, unitValue:1 }])
  const removeCustom = idx => setCustomItems(arr => arr.filter((_,i)=>i!==idx))

  const popup = useManagedPopup('Create Parcel', onClose)
  return (
    <div style={{ display:popup.minimized?'none':'flex', position:'fixed', inset:0, background:'rgba(0,0,0,.35)', alignItems:'center', justifyContent:'center', zIndex:400 }}>
      <div style={{ ...card, width:1040, maxWidth:'96vw', padding:22, maxHeight:'88vh', overflow:'auto' }}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:12}}><div style={{fontSize:16,fontWeight:700}}>Create Parcel</div><div style={{display:'flex',gap:10}}><button type="button" title="Minimize" onClick={popup.minimize} style={{border:0,background:'none',cursor:'pointer',fontSize:20}}>−</button><button type="button" title="Close" onClick={popup.close} style={{border:0,background:'none',cursor:'pointer',fontSize:20}}>×</button></div></div>

        {consigneeError && <div style={{color:'#b91c1c',marginBottom:12}}>{consigneeError}</div>}
        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:16,marginBottom:20}}>
          <label style={{fontSize:12,fontWeight:600}}>Customer Name<input style={{...inp,marginTop:6,background:'#f3f4f6'}} readOnly value={poolRows.find(r=>r.order.buyer_id===buyerId)?.order.buyer_name||''}/></label>
          <label style={{fontSize:12,fontWeight:600}}>Attention Person<select style={{...inp,marginTop:6}} value={contactId} onChange={e=>setContactId(e.target.value)}><option value="">No contact selected</option>{contacts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label style={{fontSize:12,fontWeight:600}}>Select Address<select style={{...inp,marginTop:6}} value={addressId} onChange={e=>setAddressId(e.target.value)}><option value="">Select address</option>{addresses.map(a=><option key={a.id} value={a.id}>{a.label||a.recipient||a.address_line1}</option>)}</select></label>
        </div>
        <div style={{borderTop:'1px solid #e5e7eb',margin:'0 -22px 18px'}}/>
        <div style={{fontWeight:700,marginBottom:14}}>Add parcel content</div>
        <div style={{display:'grid',gridTemplateColumns:'1.2fr .8fr 1.6fr 90px 110px 110px',gap:12,padding:'10px 8px',borderBottom:'1px solid #d1d5db',fontSize:12,fontWeight:700}}>
          <span>Sample / Style</span><span>Type</span><span>Description</span><span>Quantity</span><span>Unit Value (USD)</span><span>Invoice (USD)</span>
        </div>
        {poolRows.map(r=>{
          const qty=sampleDetails[r.sampleId]?.qty??r.sample.req_pcs??1
          const unit=sampleDetails[r.sampleId]?.unitValue??1
          return <div key={r.sampleId} style={{display:'grid',gridTemplateColumns:'1.2fr .8fr 1.6fr 90px 110px 110px',gap:12,padding:'12px 8px',alignItems:'center',borderBottom:'1px solid #f1f2f4'}}>
            <label style={{display:'flex',gap:9,alignItems:'flex-start'}}><input type="checkbox" checked={selected.includes(r.sampleId)} onChange={e=>setSelected(prev=>e.target.checked?[...prev,r.sampleId]:prev.filter(id=>id!==r.sampleId))}/><span><strong>{r.sample.sample_number}</strong><div style={{fontSize:11,color:'#6b7280'}}>{r.order.style_number||'—'}</div></span></label>
            <span>{r.sample.sample_type||'—'}</span><span>{r.order.description||'—'}</span>
            <input style={inp} aria-label={'Quantity '+r.sample.sample_number} type="number" min="1" step="1" value={qty} onChange={e=>updateSample(r.sampleId,'qty',e.target.value)}/>
            <input style={inp} aria-label={'Unit value '+r.sample.sample_number} type="number" min="0" step=".01" value={unit} onChange={e=>updateSample(r.sampleId,'unitValue',e.target.value)}/>
            <strong style={{textAlign:'right'}}>${(Number(qty||0)*Number(unit||0)).toFixed(2)}</strong>
          </div>
        })}
        {customItems.map((item,idx)=><div key={idx} style={{display:'grid',gridTemplateColumns:'1.2fr .8fr 1.6fr 90px 110px 110px',gap:12,padding:'10px 8px',alignItems:'center',borderBottom:'1px solid #f1f2f4'}}>
          <button type="button" onClick={()=>removeCustom(idx)} style={{...btn,justifySelf:'start'}}>Remove</button>
          <span>Custom Item</span>
          <input style={inp} placeholder="Description" value={item.description} onChange={e=>setCustom(idx,'description',e.target.value)}/>
          <input style={inp} type="number" min="1" step="1" value={item.qty} onChange={e=>setCustom(idx,'qty',e.target.value)}/>
          <input style={inp} type="number" min="0" step=".01" value={item.unitValue} onChange={e=>setCustom(idx,'unitValue',e.target.value)}/>
          <strong style={{textAlign:'right'}}>${(Number(item.qty||0)*Number(item.unitValue||0)).toFixed(2)}</strong>
        </div>)}
        <button type="button" onClick={addCustom} style={{...btn,marginTop:14,border:0}}><Plus size={14}/> Add Custom Line Item</button>
        <div style={{marginTop:24,textAlign:'right',fontSize:13,fontWeight:700}}>Total Parcel Quantity: {totalQty}<div style={{marginTop:5}}>Total Parcel Invoice: ${totalInvoice.toFixed(2)}</div></div>
        <div style={{ display:'flex', justifyContent:'flex-end', gap:8, marginTop:14 }}>
          <button style={btn} onClick={onClose}>Cancel</button>
          <button style={{ ...btn, background:canCreate?'#111827':'#e5e7eb', color:canCreate?'#fff':'#9ca3af', borderColor:canCreate?'#111827':'#e5e7eb' }} disabled={!canCreate} onClick={() => onCreated({ items: allRows.map(r => ({ sampleId:r.sampleId,qty:Math.max(1,Number(sampleDetails[r.sampleId]?.qty??r.sample.req_pcs??1)),unitValue:Math.max(0,Number(sampleDetails[r.sampleId]?.unitValue??1)) })), customItems: customItems.filter(x => x.description?.trim()),buyerId,addressId,contactId:contactId||null })}>Create Parcel</button>
        </div>
      </div>
      <Dialogs />
    </div>
  )
}


function ParcelEditModal({parcel,samples,orders,parcels,onClose,onSave,onDispatch}){
 const [form,setForm]=useState({courier:parcel.courier||'',trackingNo:parcel.trackingNo||'',trackingUrl:parcel.trackingUrl||'',dispatchDate:parcel.dispatchDate||'',notes:parcel.notes||'',items:(parcel.items||[]).map(x=>({...x})),customItems:(parcel.customItems||[]).map(x=>({...x}))})
 const [working,setWorking]=useState(false)
 const [showAddSamples,setShowAddSamples]=useState(false)
 const [sampleSearch,setSampleSearch]=useState('')
 const set=(key,value)=>setForm(v=>({...v,[key]:value}))
 const setCustom=(i,key,value)=>setForm(v=>({...v,customItems:v.customItems.map((x,j)=>i===j?{...x,[key]:value}:x)}))
 const taken=new Set(parcels.filter(p=>p.id!==parcel.id).flatMap(p=>(p.items||[]).map(it=>it.sampleId)))
 const choices=samples.filter(x=>!taken.has(x.id) && !form.items.some(it=>it.sampleId===x.id) && String(x.stage||'').toLowerCase()==='ready')
 const orderMap=Object.fromEntries(orders.map(o=>[o.id,o]))
 const matchingChoices=choices.filter(x=>[x.sample_number,orderMap[x.order_id]?.style_number,x.sample_type].join(' ').toLowerCase().includes(sampleSearch.toLowerCase()))
 const submit=async(dispatch=false)=>{
   if(form.trackingUrl&&!validTrackingUrl(form.trackingUrl)){window.alert('Enter a valid http(s) tracking URL.');return}
   if(dispatch&&(!form.courier||!form.trackingNo||!form.dispatchDate)){window.alert('Courier, tracking number and dispatch date are required.');return}
   if(!form.items.length&&!form.customItems.some(x=>x.description?.trim())){window.alert('A parcel needs at least one sample or custom item.');return}
   setWorking(true)
   try{await (dispatch?onDispatch: onSave)({...form,customItems:form.customItems.filter(x=>x.description?.trim())})}finally{setWorking(false)}
 }
 return <div style={{position:'fixed',inset:0,zIndex:500,background:'#0006',display:'flex',alignItems:'center',justifyContent:'center'}}>
  <div role="dialog" aria-modal="true" aria-label="Edit parcel" style={{...card,padding:20,width:700,maxWidth:'95vw',maxHeight:'90vh',overflowY:'auto'}}>
   <div style={{display:'flex',justifyContent:'space-between',marginBottom:14}}><strong>Edit Parcel · {parcel.id}</strong><button style={btn} onClick={onClose}>×</button></div>
   <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10}}>
   {[['courier','Courier'],['trackingNo','Tracking Number'],['trackingUrl','Tracking URL'],['dispatchDate','Dispatch Date']].map(([key,label])=><label key={key} style={{display:'block',fontSize:12,marginBottom:10}}>{label}<input style={{...inp,marginTop:4}} type={key==='dispatchDate'?'date':'text'} value={form[key]} onChange={e=>set(key,e.target.value)} placeholder={key==='trackingUrl'?'https://courier.example/track/...':''}/></label>)}</div>
   <label style={{display:'block',fontSize:12,marginBottom:12}}>Notes<textarea style={{...inp,height:60,padding:8,marginTop:4}} value={form.notes} onChange={e=>set('notes',e.target.value)}/></label>
   <strong>Samples in Parcel ({form.items.length})</strong>
   <div style={{border:'1px solid #eee',borderRadius:8,padding:10,margin:'8px 0 14px'}}>
   {form.items.map(it=>{const sample=samples.find(x=>x.id===it.sampleId);return <div key={it.sampleId} style={{display:'flex',alignItems:'center',gap:12,padding:'8px 0',borderBottom:'1px solid #f3f4f6',fontSize:12}}>
     <strong style={{minWidth:105}}>{sample?.sample_number||it.sampleId}</strong>
     <span style={{flex:1}}>{orderMap[sample?.order_id]?.style_number||'—'} · {sample?.sample_type||'Sample'}</span>
     <label>Qty <input aria-label="Parcel sample quantity" style={{...inp,width:65,marginLeft:4}} type="number" min="1" value={it.qty??sample?.req_pcs??1} onChange={e=>set('items',form.items.map(x=>x.sampleId===it.sampleId?{...x,qty:e.target.value}:x))}/></label>
     <label>USD <input aria-label="Parcel sample unit value" style={{...inp,width:75,marginLeft:4}} type="number" min="0" step=".01" value={it.unitValue??1} onChange={e=>set('items',form.items.map(x=>x.sampleId===it.sampleId?{...x,unitValue:e.target.value}:x))}/></label>
     <button style={btn} type="button" onClick={()=>set('items',form.items.filter(x=>x.sampleId!==it.sampleId))}>Remove</button>
   </div>})}
   {!form.items.length&&<div style={{fontSize:12,color:'#6b7280',padding:8}}>No samples in this parcel.</div>}
   <button style={{...btn,marginTop:10}} type="button" onClick={()=>setShowAddSamples(v=>!v)}><Plus size={13}/> {showAddSamples?'Close Sample Search':'Add Sample'}</button>
   {showAddSamples&&<div style={{marginTop:10,padding:10,background:'#f9fafb',borderRadius:8}}>
     <input style={{...inp,marginBottom:8}} placeholder="Search ready samples by SAM#, style or type" value={sampleSearch} onChange={e=>setSampleSearch(e.target.value)}/>
     <div style={{maxHeight:150,overflowY:'auto'}}>
       {matchingChoices.map(sample=><button type="button" key={sample.id} style={{...btn,display:'flex',width:'100%',justifyContent:'flex-start',marginBottom:5}} onClick={()=>{set('items',[...form.items,{sampleId:sample.id,qty:sample.req_pcs||1,unitValue:1}]);setShowAddSamples(false);setSampleSearch('')}}><Plus size={12}/> {sample.sample_number} · {orderMap[sample.order_id]?.style_number||'—'} · {sample.sample_type||'Sample'}</button>)}
       {!matchingChoices.length&&<span style={{fontSize:12,color:'#6b7280'}}>No eligible ready samples found.</span>}
     </div>
   </div>}
   </div>
   <strong>Custom Contents</strong><div style={{display:'grid',gap:7,margin:'8px 0'}}>
   {form.customItems.map((it,i)=><div key={i} style={{display:'grid',gridTemplateColumns:'1fr 75px 85px 35px',gap:7}}>
    <input style={inp} aria-label="Item description" placeholder="Description" value={it.description||''} onChange={e=>setCustom(i,'description',e.target.value)}/>
    <input style={inp} aria-label="Quantity" type="number" min="1" value={it.qty??1} onChange={e=>setCustom(i,'qty',Number(e.target.value))}/>
    <input style={inp} aria-label="Unit value" type="number" min="0" step="0.01" value={it.unitValue??1} onChange={e=>setCustom(i,'unitValue',Number(e.target.value))}/>
    <button style={btn} aria-label="Remove custom item" onClick={()=>set('customItems',form.customItems.filter((_,j)=>j!==i))}>×</button></div>)}
   <button style={btn} onClick={()=>set('customItems',[...form.customItems,{description:'',qty:1,unitValue:1}])}><Plus size={13}/> Add Item</button></div>
   <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:14}}><button style={btn} onClick={onClose}>Cancel</button><button style={btn} disabled={working} onClick={()=>submit(false)}>Save Changes</button>{parcel.status==='Draft'&&<button style={{...btn,background:'#111827',color:'#fff'}} disabled={working} onClick={()=>submit(true)}><Truck size={13}/> Dispatch</button>}</div>
  </div>
 </div>
}

export default function Parcels() {
  const { user } = useAuth()
  const { alert, Dialogs } = useAppDialogs()
  const [samples, setSamples] = useState([])
  const [orders, setOrders] = useState([])
  const [buyers, setBuyers] = useState([])
  const [store, setStore] = useState(loadSamplingStore())
  const [parcels,setParcels]=useState([])
  const [selectedParcels,setSelectedParcels]=useState([])
  const [editing,setEditing]=useState(null)
  const [history,setHistory]=useState([])
  const [invoiceChoice,setInvoiceChoice]=useState(null)
  const [invoiceAddresses,setInvoiceAddresses]=useState([])
  const [invoiceContacts,setInvoiceContacts]=useState([])
  const [invoiceAddressId,setInvoiceAddressId]=useState('')
  const [invoiceContactId,setInvoiceContactId]=useState('')
  const [invoiceSnapshot,setInvoiceSnapshot]=useState(null)
  const [invoiceError,setInvoiceError]=useState('')
  const [invoiceBusy,setInvoiceBusy]=useState(false)
  const [busy,setBusy]=useState(false)
  const [deliveryOpen,setDeliveryOpen]=useState(false)
  const [deliveryDate,setDeliveryDate]=useState('')
  const [receivedBy,setReceivedBy]=useState('')
  const [statusMenu,setStatusMenu]=useState(false)
  const [statusMenuPos,setStatusMenuPos]=useState({top:0,right:0})
  const [sortBy,setSortBy]=useState(()=>readPrefs().sortBy||'date-desc')
  const [sampleGroupBy, setSampleGroupBy] = useState(() => readPrefs().sampleGroupBy || 'none')
  const [groupBy,setGroupBy]=useState(()=>readPrefs().groupBy||'none')
  const [statusFilter,setStatusFilter]=useState(()=>readPrefs().statusFilter||'All')
  const [customerFilter,setCustomerFilter]=useState(()=>readPrefs().customerFilter||'All')
  const [periodFilter,setPeriodFilter]=useState(()=>readPrefs().periodFilter||'All')
  const [creating, setCreating] = useState(false)
  const [active, setActive] = useState(null)
  const globalLocation = useLocation()
  const handledGlobalSearch = useRef(null)
  useEffect(()=>{
    const target=globalLocation.state?.globalSearch
    if(!target||!parcels.length||handledGlobalSearch.current===globalLocation.key)return
    const found=parcels.find(x=>String(x.id)===String(target.id))
    if(found){setTab(found.status==='Draft'?'ready':'dispatched');setSearch('');setActive(found.id);openHistory(found.id)}
    handledGlobalSearch.current=globalLocation.key
  },[globalLocation.key,parcels])

  const [tab, setTab] = useState(window.location.protocol==='app2a:' && new URLSearchParams(window.location.search).get('tab')==='dispatched'?'dispatched':'ready')
  const [search, setSearch] = useState('')
  const [selectedSamples, setSelectedSamples] = useState([])

  useEffect(() => { load() }, [])
  useEffect(()=>{try{sessionStorage.setItem(PREF_KEY,JSON.stringify({sortBy,groupBy,sampleGroupBy,statusFilter,customerFilter,periodFilter}))}catch{}},[sortBy,groupBy,sampleGroupBy,statusFilter,customerFilter,periodFilter])

  async function load() {
    const [{ data: s,error:sampleError }, { data: o }, { data: b }, { data: dbParcels,error:parcelError }] = await Promise.all([
      supabase.from('samples').select('id,order_id,sample_number,sample_type,stage,dispatch_status,req_pcs,base_size,sizes,colours,color,wash_snapshot,version_label,created_at').order('created_at', { ascending:false }),
      supabase.from('orders').select('id,buyer_id,buyer_name,style_number,job_number,po_number,description,factory_ref').order('created_at', { ascending:false }),
      supabase.from('buyers').select('*').order('name'),
      supabase.from('parcels').select('*').order('created_at',{ascending:false}),
    ])
    if(sampleError)alert('Samples could not load: '+sampleError.message,{title:'Sample Loading Failed'})
    setSamples(s || [])
    setOrders(o || [])
    setBuyers(b || [])
    if(parcelError){alert(parcelError.message,{title:'Parcel Loading Failed'});return}
    // Import browser-only legacy parcels without overwriting existing Supabase records.
    const legacy=loadSamplingStore()
    const migrationKey='nzm_parcels_migrated_to_supabase_v1'
    const migrationDone=localStorage.getItem(migrationKey)==='true'
    const remoteIds=new Set((dbParcels||[]).map(p=>p.id))
    const missing=migrationDone?[]:(legacy.parcels||[]).filter(p=>p.id&&!remoteIds.has(p.id))
    // Ignore concurrent duplicate inserts, never overwrite a parcel already on Supabase.
    // This also handles multiple browser tabs and overlapping refreshes safely.
    let imported=false
    if(missing.length){
      const {error:importError}=await supabase.from('parcels').upsert(missing.map(toDb),{onConflict:'id',ignoreDuplicates:true})
      if(importError) alert('Legacy parcel import failed: '+importError.message,{title:'Migration Warning'})
      else imported=true
    } else imported=true
    if(imported&&!migrationDone)localStorage.setItem(migrationKey,'true')
    const {data:updated,error:reloadError}=missing.length?await supabase.from('parcels').select('*').order('created_at',{ascending:false}):{data:dbParcels}
    if(reloadError) alert(reloadError.message,{title:'Parcel Loading Failed'})
    setParcels((updated||dbParcels||[]).map(fromDb))
    setStore(legacy)
  }

  const sampleMap = useMemo(() => Object.fromEntries(samples.map(s => [s.id, s])), [samples])
  const orderMap = useMemo(() => Object.fromEntries(orders.map(o => [o.id, o])), [orders])
  const buyerMap = useMemo(() => Object.fromEntries(buyers.map(b => [b.id, b])), [buyers])

  const poolRows = useMemo(() => (store.parcelPool || []).map(p => ({ ...p, sample: sampleMap[p.sampleId] || {}, order: orderMap[(sampleMap[p.sampleId] || {}).order_id] || {} })).filter(x => x.sample.id), [store, sampleMap, orderMap])

  // The dispatch queue is derived from persisted sample stages only.
  // Legacy local parcelPool entries are not authoritative and can be stale.
  const readySamples = useMemo(() => samples.filter(s =>
    String(s.stage||'').trim().toLowerCase()==='ready' &&
    !['dispatched','delivered','received'].includes(String(s.dispatch_status||'').trim().toLowerCase())
  ).map(s => ({ sampleId:s.id, sample:s, order:orderMap[s.order_id] || {}, meta:store.sampleMeta?.[s.id] || {} })), [samples,store,orderMap])
  const availableSamples = useMemo(() => {
    const inParcels = new Set(parcels.flatMap(p => (p.items || []).map(it => it.sampleId)))
    return readySamples.filter(r=>!inParcels.has(r.sampleId))
  },[readySamples,parcels])
  const parcelCustomers=useMemo(()=>p=>{
    const names=(p.items||[]).map(it=>{
      const sample=sampleMap[it.sampleId]||{}
      const order=orderMap[sample.order_id]||{}
      return order.buyer_name||buyerMap[order.buyer_id]?.name||''
    }).filter(Boolean)
    return [...new Set(names)].join(', ')||p.customer||p.customer_name||'—'
  },[sampleMap,orderMap,buyerMap])
  const customerOptions=useMemo(()=>[...new Set(parcels.map(parcelCustomers).filter(x=>x!=='—'))].sort(),[parcels,parcelCustomers])
  const shownParcels=useMemo(()=>{
    const now=new Date()
    const monthKey=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')
    const lastMonth=new Date(now.getFullYear(),now.getMonth()-1,1)
    const lastKey=lastMonth.getFullYear()+'-'+String(lastMonth.getMonth()+1).padStart(2,'0')
    const query=search.toLocaleLowerCase().trim()
    const rows=parcels.filter(p=>{
      const date=p.dispatchDate||''
      const contents=(p.items||[]).flatMap(it=>{
        const sample=sampleMap[it.sampleId]||{}
        const order=orderMap[sample.order_id]||{}
        return [it.sampleId,sample.sample_number,sample.sample_type,order.style_number,order.job_number,order.po_number,order.buyer_name]
      })
      const custom=(p.customItems||[]).flatMap(it=>[it.description,it.qty])
      const searchable=[p.id,p.courier,p.trackingNo,p.trackingUrl,p.status,p.notes,parcelCustomers(p),...contents,...custom].join(' ').toLocaleLowerCase()
      const periodMatch=periodFilter==='All'||(periodFilter==='This Month'&&date.startsWith(monthKey))||(periodFilter==='Last Month'&&date.startsWith(lastKey))||(periodFilter==='This Year'&&date.startsWith(String(now.getFullYear())))
      return (tab==='dispatched'?p.status!=='Draft':p.status==='Draft')&&(statusFilter==='All'||p.status===statusFilter)&&(customerFilter==='All'||parcelCustomers(p)===customerFilter)&&periodMatch&&(!query||query.split(/\s+/).every(term=>searchable.includes(term)))
    })
    return [...rows].sort((a,b)=>{
      if(sortBy==='id-asc')return a.id.localeCompare(b.id)
      if(sortBy==='id-desc')return b.id.localeCompare(a.id)
      if(sortBy==='courier')return (a.courier||'').localeCompare(b.courier||'')
      if(sortBy==='status')return a.status.localeCompare(b.status)
      const d=(a.dispatchDate||a.created_at||'').localeCompare(b.dispatchDate||b.created_at||'')
      return sortBy==='date-asc'?d:-d
    })
  },[parcels,tab,statusFilter,customerFilter,periodFilter,search,sortBy,parcelCustomers,sampleMap,orderMap])
  const groupedParcels=useMemo(()=>{
    if(groupBy==='none')return [['',shownParcels]]
    const groups=new Map()
    for(const p of shownParcels){
      const key=groupBy==='status'?p.status:groupBy==='courier'?(p.courier||'Unassigned'):groupBy==='month'?(p.dispatchDate||'Undated').slice(0,7):parcelCustomers(p)
      if(!groups.has(key))groups.set(key,[])
      groups.get(key).push(p)
    }
    return [...groups.entries()]
  },[shownParcels,groupBy,parcelCustomers])
  const shownSamples = availableSamples.filter(r => !search || [r.sample.sample_number,r.order.buyer_name,r.order.job_number,r.order.style_number,r.sample.sample_type].some(v=>String(v||'').toLowerCase().includes(search.toLowerCase())))
  const groupedSamples = new Map()
  for (const row of shownSamples) {
    const key = sampleGroupBy === 'style' ? row.order.style_number || 'No style #'
      : sampleGroupBy === 'type' ? row.sample.sample_type || 'No sample type'
      : sampleGroupBy === 'buyer' ? row.order.buyer_name || buyerMap[row.order.buyer_id]?.name || 'No buyer'
      : ''
    if (!groupedSamples.has(key)) groupedSamples.set(key, [])
    groupedSamples.get(key).push(row)
  }

  async function patchParcel(parcelId,patch) {
    const old=parcels.find(p=>p.id===parcelId)
    if(!old)return false
    setBusy(true)
    const changed={...old,...patch}
    const db=toDb(changed)
    const {error}=await supabase.from('parcels').update({...db,updated_at:new Date().toISOString()}).eq('id',parcelId)
    if(error){alert(error.message,{title:'Parcel Update Failed'});setBusy(false);return false}
    if(window.location.protocol!=='app2a:'&&patch.status&&patch.status!==old.status){
      const {error:historyError}=await supabase.from('parcel_status_history').insert({parcel_id:parcelId,old_status:old.status,new_status:patch.status})
      if(historyError)alert('Status updated, but history could not be saved: '+historyError.message,{title:'History Warning'})
    }
    setParcels(v=>v.map(p=>p.id===parcelId?changed:p))
    setBusy(false)
    return true
  }
  async function createNewParcel(payload){
    setBusy(true)
    if(window.location.protocol==='app2a:'){
      try{
        const response=await fetch('/api/offline/parcel-create',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify(payload)})
        const result=await response.json()
        if(!response.ok)throw Error(result.error||'Could not create parcel')
        window.dispatchEvent(new Event('app2a-offline-data-changed'))
        setCreating(false);await load()
      }catch(error){alert(error.message,{title:'Create Parcel Failed'})}
      finally{setBusy(false)}
      return
    }
    const created=await fetch('/api/oms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'createParcel',parcel:toDb({...payload,status:'Draft'})})}).then(async r=>({ok:r.ok,...await r.json()})).catch(e=>({ok:false,error:e.message}))
    const id=created.id
    const error=created.ok?null:{message:created.error||'Parcel creation failed'}
    if(error)alert(error.message,{title:'Create Parcel Failed'})
    else{
      const response=await fetch('/api/oms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'save',type:'snapshots',parcelId:id,addressId:payload.addressId,contactId:payload.contactId})})
      const result=await response.json().catch(()=>({error:'Invoice details could not be saved'}))
      if(!response.ok)alert('Parcel created, but consignee details could not be saved: '+(result.error||'Unknown error'),{title:'Consignee Save Warning'})
      setCreating(false);await load()
    }
    setBusy(false)
  }
  async function queueParcelStatus(id,status,details={}){
    const response=await fetch('/api/offline/parcel-transition',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({id,status,...details})})
    const result=await response.json()
    if(!response.ok)throw Error(result.error||'Could not queue parcel status')
    window.dispatchEvent(new Event('app2a-offline-data-changed'))
  }
  async function doDispatch(parcel){
    if(!parcel.courier||!parcel.trackingNo||!parcel.dispatchDate){
      alert('Courier, tracking number and dispatch date are required.',{title:'Missing Dispatch Details'});return
    }
    if(window.location.protocol==='app2a:'){
      setBusy(true)
      try{await queueParcelStatus(parcel.id,'Dispatched',{details:toDb(parcel)});await load();return true}
      catch(error){alert(error.message,{title:'Dispatch Failed'})}
      finally{setBusy(false)}
      return
    }
    const ok=await patchParcel(parcel.id,{status:'Dispatched'})
    if(ok){
      await supabase.from('parcels').update({dispatched_at:new Date().toISOString()}).eq('id',parcel.id)
      for(const it of parcel.items||[]){
        await supabase.from('samples').update({dispatch_status:'Dispatched'}).eq('id',it.sampleId)
      }
      await load()
    }
  }
  async function changeStatus(id,status){
    if(status==='Delivered'||status==='Draft')return
    await patchParcel(id,{status})
  }
  async function bulkChangeStatus(status){
    if(!selectedParcels.length||status==='Delivered')return
    setStatusMenu(false)
    for(const id of selectedParcels){const p=parcels.find(x=>x.id===id);if(p&&p.status!=='Draft'&&p.status!=='Delivered')await patchParcel(id,{status})}
    setSelectedParcels([])
    await load()
  }
  function markDelivered(){
    if(!selectedParcels.some(id=>parcels.some(p=>p.id===id&&p.status!=='Delivered'&&p.status!=='Draft')))return
    setDeliveryDate('')
    setReceivedBy('')
    setDeliveryOpen(true)
  }
  async function confirmDelivered(){
    const targets=parcels.filter(p=>selectedParcels.includes(p.id)&&p.status!=='Delivered'&&p.status!=='Draft')
    if(!targets.length||!deliveryDate)return
    if(targets.some(p=>p.dispatchDate&&deliveryDate<p.dispatchDate)){alert('Delivery date cannot be before dispatch date.',{title:'Invalid Delivery Date'});return}
    if(deliveryDate>new Date().toLocaleDateString('en-CA')){alert('Delivery date cannot be in the future.',{title:'Invalid Delivery Date'});return}
    setBusy(true)
    let succeeded=0
    for(const p of targets){
      if(window.location.protocol==='app2a:'){
        try{await queueParcelStatus(p.id,'Delivered',{deliveryDate,receivedBy});succeeded++}
        catch(error){alert(error.message,{title:'Delivery Update Failed'})}
        continue
      }
      const {error}=await supabase.from('parcels').update({status:'Delivered',delivered_at:deliveryDate+'T12:00:00Z',received_by:receivedBy.trim()||null,updated_at:new Date().toISOString()}).eq('id',p.id)
      if(error){alert(error.message,{title:'Delivery Update Failed'});continue}
      succeeded++
      const {error:historyError}=await supabase.from('parcel_status_history').insert({parcel_id:p.id,old_status:p.status,new_status:'Delivered',note:'Delivered on '+deliveryDate+(receivedBy.trim()?' · Received by '+receivedBy.trim():'')})
      if(historyError)alert(historyError.message,{title:'History Warning'})
      const ids=(p.items||[]).map(it=>it.sampleId).filter(Boolean)
      if(ids.length){const {error:sampleError}=await supabase.from('samples').update({dispatch_status:'Delivered'}).in('id',ids)
        if(sampleError)alert(sampleError.message,{title:'Sample Status Update Failed'})}
    }
    setBusy(false)
    if(succeeded){setDeliveryOpen(false);setSelectedParcels([])}
    await load()
  }
  async function deleteSelected(){
    if(!selectedParcels.length||!window.confirm('Delete '+selectedParcels.length+' parcel(s)? This cannot be undone.'))return
    setBusy(true)
    const {error}=await supabase.from('parcels').delete().in('id',selectedParcels)
    if(error)alert(error.message,{title:'Delete Failed'})
    else{setSelectedParcels([]);await load()}
    setBusy(false)
  }
  async function openHistory(id){
    const {data,error}=await supabase.from('parcel_status_history').select('*').eq('parcel_id',id).order('changed_at',{ascending:false})
    if(error)alert(error.message,{title:'History Error'})
    setHistory(data||[])
  }

  async function openInvoiceSelector(parcel) {
    const item=parcel.items?.[0]
    const order=orderMap[sampleMap[item?.sampleId]?.order_id]||{}
    const buyerId=order.buyer_id
    if(!buyerId){alert('This parcel has no linked buyer. Add a buyer to its sample order before generating the invoice.',{title:'Buyer Required'});return}
    // Reprints must use the original saved consignee without overwriting it.
    try {
      const response=await fetch('/api/oms?action=list&type=snapshots&parcelId='+encodeURIComponent(parcel.id))
      const result=await response.json()
      if(!response.ok)throw new Error(result.error||'Could not retrieve saved consignee')
      if(result.data?.consignee && Object.keys(result.data.consignee).length){
        printInvoice(parcel,result.data.consignee)
        return
      }
    } catch(e) {
      alert('Could not load saved invoice details: '+e.message,{title:'Invoice Error'})
      return
    }
    // Legacy parcels without a saved snapshot need a one-time selection.
    setInvoiceChoice({parcel,buyerId})
    setInvoiceAddresses([]);setInvoiceContacts([]);setInvoiceError('');setInvoiceSnapshot(null)
    const api=async(type,parcelId)=>{
      const url='/api/oms?action=list&type='+type+'&'+(type==='snapshots'?'parcelId='+encodeURIComponent(parcelId):'buyerId='+encodeURIComponent(buyerId))
      const response=await fetch(url)
      const result=await response.json()
      if(!response.ok)throw new Error(result.error||'Unable to load invoice details')
      return result.data
    }
    let a,c,snap
    try{[a,c,snap]=await Promise.all([api('addresses'),api('contacts'),api('snapshots',parcel.id)])}
    catch(e){setInvoiceError(e.message);return}
    setInvoiceAddresses(a||[]);setInvoiceContacts(c||[])
    setInvoiceSnapshot(snap||null)
    setInvoiceAddressId(snap?.address_id||(a||[]).find(x=>x.is_default)?.id||(a||[])[0]?.id||'')
    setInvoiceContactId(snap?.contact_id||(c||[]).find(x=>x.is_default)?.id||(c||[])[0]?.id||'')
  }
  async function saveInvoiceAndPrint(){
    if(!invoiceChoice||invoiceBusy||invoiceError)return
    const {parcel}=invoiceChoice
    const address=invoiceAddresses.find(a=>a.id===invoiceAddressId)
    const contact=invoiceContacts.find(c=>c.id===invoiceContactId)
    if(!address){setInvoiceError('Select a saved buyer address before issuing an invoice.');return}
    setInvoiceBusy(true)
    const response=await fetch('/api/oms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'save',type:'snapshots',parcelId:parcel.id,addressId:address.id,contactId:contact?.id||null})})
    const result=await response.json().catch(()=>({error:'Invoice server unavailable'}))
    const {data,error}={data:result.data,error:response.ok?null:{message:result.error||'Could not save invoice'}}
    setInvoiceBusy(false)
    if(error){setInvoiceError('Could not save invoice snapshot: '+error.message);return}
    if(location.protocol==='app2a:')window.dispatchEvent(new Event('app2a-offline-data-changed'))
    setInvoiceSnapshot(data);setInvoiceChoice(null);printInvoice(parcel,data.consignee)
  }

  async function printInvoice(parcel, consignee = null) {
    let company = {}
    try { company = JSON.parse(localStorage.getItem('nizamia_company_info') || '{}') || {} } catch {}
    try { company = { ...company, ...(await loadSetting('nizamia_company_info', company)) } } catch {}
    if(location.protocol==='app2a:')company={name:'NIZAMIA APPARELS',address:'RCC14, SHED NR 2, ESTATE AVENUE ROAD, SITE INDUSTRIAL AREA, KARACHI 75700, PAKISTAN',...company}
    const missing = ['name','address','phone','email'].filter(k => !String(company[k] || '').trim())
    if (missing.length) { alert('Complete company information in Settings: '+missing.join(', ')); return }
    const firstItem = parcel.items?.[0]
    const firstSample = sampleMap[firstItem?.sampleId] || {}
    const firstOrder = orderMap[firstSample.order_id] || {}
    const buyer = buyerMap[firstOrder.buyer_id] || {}
    const esc = value => String(value ?? '').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
    const shipTo = consignee || {name:firstOrder.buyer_name||buyer.name||'',address_line1:buyer.address||buyer.country||'',contact_name:buyer.contact_person||'',phone:buyer.phone||''}
    const addressText=[shipTo.address_line1,shipTo.address_line2,shipTo.city,shipTo.region,shipTo.postal_code,shipTo.country].filter(Boolean).map(esc).join(', ')
    const lines = [
      ...(parcel.items || []).map((it, idx) => {
        const s = sampleMap[it.sampleId] || {}
        const o = orderMap[s.order_id] || {}
        return { no: idx + 1, description: `${[s.sample_number || it.sampleNumber, o.style_number, s.sample_type || 'Sample'].filter(Boolean).join(' - ')}`, qty: Number(it.qty ?? s.req_pcs ?? 0), unitValue: Number(it.unitValue ?? 1) }
      }),
      ...(parcel.customItems || []).map((it, idx) => ({ no: (parcel.items?.length || 0) + idx + 1, description: it.description, qty: Number(it.qty || 0), unitValue: Number(it.unitValue || 1) })),
    ]
    const totalQty = lines.reduce((a, x) => a + x.qty, 0)
    const totalValue = lines.reduce((a, x) => a + (x.qty * x.unitValue), 0)
    const html = `
      <div class="invoice-page"><div class="head"><div><h1>${esc(company.name)}</h1><h2>NON-COMMERCIAL INVOICE</h2></div><div class="muted">INVOICE #${esc(parcel.id)}</div></div>
      <div class="two">
        <div class="box"><h3>Shipper</h3><div>${esc(company.name)}</div><div>Sender: ${esc(user?.displayName || user?.username || '')}</div><div style="white-space:pre-line">${esc(company.address)}</div><div>${esc(company.phone)}</div><div>${esc(company.email)}</div></div>
        <div class="box"><h3>Consignee</h3><div>${esc(shipTo.name||'—')}</div><div>Attention: ${esc(shipTo.contact_name||'—')}</div><div>${addressText||'—'}</div><div>${esc(shipTo.phone||'—')}</div><div>${esc(shipTo.email||'')}</div></div>
      </div>
      <div class="section"><table><tr><th>Parcel ID</th><td>${esc(parcel.id)}</td><th>Courier</th><td>${esc(parcel.courier || '—')}</td></tr><tr><th>Dispatch Date</th><td>${esc(parcel.dispatchDate || '—')}</td><th>Tracking #</th><td>${esc(parcel.trackingNo || '—')}</td></tr></table></div>
      <div class="section"><table><thead><tr><th>#</th><th>Description</th><th>Qty</th><th>Unit Value</th><th>Total</th></tr></thead><tbody>${lines.map(x => `<tr><td>${x.no}</td><td>${esc(x.description)}</td><td>${x.qty}</td><td class="right">$${x.unitValue.toFixed(2)}</td><td class="right">$${(x.qty * x.unitValue).toFixed(2)}</td></tr>`).join('')}</tbody><tfoot><tr><th colspan="2" class="right">Total</th><th>${totalQty}</th><th></th><th class="right">$${totalValue.toFixed(2)}</th></tr></tfoot></table></div>
      <div class="section box"><strong>Declaration</strong><div style="margin-top:6px">We hereby declare that the goods described are samples of no commercial value and are being sent for development and approval purposes only.</div><div style="margin-top:8px;font-weight:700">NO COMMERCIAL VALUE. VALUE ONLY FOR CUSTOMS PURPOSES.</div></div>
      <div class="invoice-signatures"><div>Authorized Signatory</div><div>Courier Acknowledgement</div></div></div>
    `
    try { await openPrint(html, `${parcel.id} Non-Commercial Invoice`, () => alert('Please allow popups to print this document.', { title:'Popup Blocked' })) }
    catch (error) { alert(error.message,{title:'Invoice Error'}) }
  }

  return (
    <div style={{display:'flex',flexDirection:'column',height:'100%',background:'#fff'}}>
      <div style={{height:48,borderBottom:'1px solid #e5e7eb',display:'flex',alignItems:'flex-end',padding:'0 24px',gap:28,flexShrink:0}}>
        {[['ready','Ready for Dispatch'],['dispatched','Dispatched Parcels']].map(([key,title])=><button key={key} onClick={()=>{setTab(key);setSelectedSamples([]);setActive(null)}} style={{height:48,border:0,borderBottom:tab===key?'2px solid #111':'2px solid transparent',background:'transparent',fontSize:13,fontWeight:tab===key?700:500,color:tab===key?'#111':'#9ca3af',cursor:'pointer'}}>{title}</button>)}
      </div>
      <div style={{padding:'10px 24px',borderBottom:'1px solid #f3f4f6',display:'flex',alignItems:'center',gap:14,flexShrink:0}}>
        <div className="app-page-title">Parcels</div>
        <div style={{border:'1px solid #e5e7eb',borderRadius:8,padding:'6px 12px',fontSize:12}}>READY <strong>{availableSamples.length}</strong></div>
        <div style={{border:'1px solid #e5e7eb',borderRadius:8,padding:'6px 12px',fontSize:12}}>DISPATCHED <strong>{parcels.filter(p=>p.status!=='Draft').length}</strong></div>
        <div style={{marginLeft:'auto',display:'flex',gap:8}}><button className="btn btn-secondary" onClick={load}><RefreshCw size={14}/> Refresh</button><button className="btn btn-primary" onClick={()=>setCreating(true)}><Plus size={14}/> Create Parcel</button></div>
      </div>
      <div style={{padding:'8px 24px',borderBottom:'1px solid #f3f4f6',display:'flex',alignItems:'center',gap:7,flexShrink:0,whiteSpace:'nowrap',overflowX:'auto'}}>
        <input style={{...inp,maxWidth:240,minWidth:140,flex:'1 1 170px'}} placeholder="Search parcels, styles, samples..." value={search} onChange={e=>setSearch(e.target.value)}/>
        <select aria-label="Filter parcel status" style={{...inp,width:140}} value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>{['All','Draft',...TRACKING_STATUSES].map(v=><option key={v}>{v}</option>)}</select>
        <select aria-label="Filter customer" style={{...inp,width:145}} value={customerFilter} onChange={e=>setCustomerFilter(e.target.value)}><option value="All">All Customers</option>{customerOptions.map(x=><option key={x} value={x}>{x}</option>)}</select>
        <select aria-label="Filter dispatch period" style={{...inp,width:140}} value={periodFilter} onChange={e=>setPeriodFilter(e.target.value)}>{['All','This Month','Last Month','This Year'].map(x=><option key={x} value={x}>{x==='All'?'All Dates':x}</option>)}</select>
        <select aria-label="Sort parcels" style={{...inp,width:150}} value={sortBy} onChange={e=>setSortBy(e.target.value)}><option value="date-desc">Newest Dispatch</option><option value="date-asc">Oldest Dispatch</option><option value="id-asc">Parcel # Asc</option><option value="id-desc">Parcel # Desc</option><option value="courier">Courier</option><option value="status">Status</option></select>
        {tab === 'ready' ? <select aria-label="Group ready samples" style={{...inp,width:140}} value={sampleGroupBy} onChange={e=>setSampleGroupBy(e.target.value)}>
          <option value="none">No Grouping</option><option value="style">By Style #</option><option value="type">By Sample Type</option><option value="buyer">By Buyer</option>
        </select> : <select aria-label="Group parcels" style={{...inp,width:140}} value={groupBy} onChange={e=>setGroupBy(e.target.value)}><option value="none">No Grouping</option><option value="status">By Status</option><option value="courier">By Courier</option><option value="month">By Month</option><option value="customer">By Customer</option></select>}
        <div style={{marginLeft:'auto',display:'flex',gap:5,alignItems:'center'}}>
          <button style={btn} title="Edit selected parcel" disabled={busy||selectedParcels.length!==1} onClick={()=>setEditing(parcels.find(p=>p.id===selectedParcels[0]))}><Pencil size={15}/></button>
          <button style={btn} title="Delete selected parcels" disabled={busy||!selectedParcels.length} onClick={deleteSelected}><Trash2 size={15} color="#dc2626"/></button>
          <div><button style={btn} title="Change Status" aria-label="Change Status" disabled={busy||!selectedParcels.some(id=>parcels.some(p=>p.id===id&&p.status!=='Draft'&&p.status!=='Delivered'))} onClick={e=>{const rect=e.currentTarget.getBoundingClientRect();setStatusMenuPos({top:rect.bottom+6,right:Math.max(8,window.innerWidth-rect.right)});setStatusMenu(v=>!v)}}><ListFilter size={15}/></button>{statusMenu&&createPortal(<><div style={{position:'fixed',inset:0,zIndex:9998}} onClick={()=>setStatusMenu(false)}/><div role="menu" aria-label="Change parcel status" style={{position:'fixed',right:statusMenuPos.right,top:statusMenuPos.top,zIndex:9999,background:'#fff',border:'1px solid #ddd',borderRadius:8,boxShadow:'0 6px 20px #0002',padding:5,minWidth:175}}>{TRACKING_STATUSES.filter(x=>x!=='Delivered').map(x=><button key={x} role="menuitem" onClick={()=>bulkChangeStatus(x)} style={{...btn,display:'block',width:'100%',textAlign:'left',border:0}}>{statusPill(x)}</button>)}</div></>,document.body)}</div>
          <button style={{...btn,background:'#dcfce7',color:'#166534',borderColor:'#bbf7d0',display:'flex',gap:5,alignItems:'center'}} disabled={busy||!selectedParcels.some(id=>parcels.some(p=>p.id===id&&p.status!=='Delivered'&&p.status!=='Draft'))} onClick={markDelivered}><CheckCheck size={15}/> Mark Delivered</button>
        </div>
      </div>
      <div className="table-wrap" style={{flex:1,minHeight:0,overflow:'auto',padding:'0 24px'}}>
        {tab==='ready' && <>
          <table style={{width:'100%'}}><thead><tr><th style={{width:34}}><input type="checkbox" checked={shownSamples.length>0&&shownSamples.every(r=>selectedSamples.includes(r.sampleId))} onChange={e=>setSelectedSamples(e.target.checked?shownSamples.map(r=>r.sampleId):[])}/></th><th>SAM # / Ref</th><th>Customer</th><th>Job #</th><th>Style #</th><th>Type / Ver.</th><th>Wash Colour</th><th>Sample Size</th><th>Qty</th><th>Ready Date</th></tr></thead><tbody>
            {[...groupedSamples].map(([group, groupRows]) => <React.Fragment key={group}>
              {group && <tr><td colSpan={10} style={{background:'#eef6fd',fontWeight:700,padding:'9px 12px'}}>{group} — {groupRows.length} {groupRows.length === 1 ? 'sample' : 'samples'}</td></tr>}
              {groupRows.map(r=><tr key={r.sampleId}><td><input type="checkbox" checked={selectedSamples.includes(r.sampleId)} onChange={e=>setSelectedSamples(v=>e.target.checked?[...v,r.sampleId]:v.filter(x=>x!==r.sampleId))}/></td><td style={{fontWeight:700}}>{r.sample.sample_number||'—'}</td><td>{r.order.buyer_name||'—'}</td><td>{r.order.job_number||'—'}</td><td>{r.order.style_number||'—'}</td><td>{r.sample.sample_type||'—'} / {r.meta.version||'V1'}</td><td>{sampleWashColour(r.sample,r.meta)}</td><td>{sampleSizeLabel(r.sample,r.meta)}</td><td>{r.sample.req_pcs||0}</td><td>{formatDate(r.sample.stage_dates?.Ready||r.meta.stageDates?.Ready||r.sample.ready_at||r.meta.readyAt)||'—'}</td></tr>)}
            </React.Fragment>)}
            {!shownSamples.length&&<tr><td colSpan={10} style={{textAlign:'center',padding:28,color:'#9ca3af'}}>No samples ready for dispatch. You can still create a parcel with custom items.</td></tr>}
          </tbody></table>
          {parcels.some(p=>p.status==='Draft')&&<div style={{fontWeight:700,fontSize:13,margin:'18px 0 8px'}}>Parcels Awaiting Dispatch</div>}
        </>}
        {(tab==='dispatched'||parcels.some(p=>p.status==='Draft'))&&<table style={{width:'100%',borderCollapse:'collapse'}}><thead><tr>
          <th><input type="checkbox" aria-label="Select visible parcels" checked={shownParcels.length>0&&shownParcels.every(p=>selectedParcels.includes(p.id))} onChange={e=>setSelectedParcels(e.target.checked?shownParcels.map(p=>p.id):[])}/></th>
          <th>Parcel #</th><th>Customer</th><th>Contents</th><th>Courier</th><th>Tracking #</th><th>Tracking</th><th>Dispatch Date</th><th>Delivered On</th><th>Actions</th>
        </tr></thead><tbody>
          {groupedParcels.map(([group,rows])=><React.Fragment key={group||'all'}>
            {groupBy!=='none'&&<tr><td colSpan={10} style={{background:'#eef6fd',fontWeight:700,padding:'9px 12px'}}>{group} — {rows.length} parcels</td></tr>}
            {rows.map(p=><React.Fragment key={p.id}><tr style={{cursor:'pointer',background:selectedParcels.includes(p.id)?'#f0f7ff':undefined}} onClick={()=>setSelectedParcels(v=>v.includes(p.id)?v.filter(id=>id!==p.id):[...v,p.id])}>
              <td onClick={e=>e.stopPropagation()}><input type="checkbox" aria-label={'Select '+p.id} checked={selectedParcels.includes(p.id)} onChange={e=>setSelectedParcels(v=>e.target.checked?[...new Set([...v,p.id])]:v.filter(id=>id!==p.id))}/></td>
              <td style={{fontWeight:700}}><div>{p.id}</div><div style={{marginTop:5}}>{statusPill(p.status)}</div></td>
              <td>{parcelCustomers(p)}</td>
              <td>{p.items?.length||0} SAM# + {p.customItems?.length||0} custom</td>
              <td>{p.courier||'—'}</td>
              <td>{p.trackingNo||'—'}</td>
              <td onClick={e=>e.stopPropagation()}>{validTrackingUrl(p.trackingUrl)?<a href={validTrackingUrl(p.trackingUrl)} target="_blank" rel="noopener noreferrer" title="Open courier tracking"><ExternalLink size={16}/></a>:<span style={{color:'#9ca3af'}}>—</span>}</td>
              <td>{formatDate(p.dispatchDate)||'—'}</td>
              <td>{p.deliveredAt?<><div>{formatDate(p.deliveredAt)}</div><div style={{fontSize:11,color:'#16a34a',marginTop:3}}>{p.dispatchDate?Math.max(0,Math.round((new Date(p.deliveredAt.slice(0,10)+'T12:00:00Z')-new Date(p.dispatchDate.slice(0,10)+'T12:00:00Z'))/86400000))+' Days Transit':'—'}</div>{p.receivedBy&&<div style={{fontSize:11,color:'#64748b',marginTop:3}}>Received by: {p.receivedBy}</div>}</>:'—'}</td>
              <td onClick={e=>e.stopPropagation()}><div style={{display:'flex',gap:5,whiteSpace:'nowrap'}}><button style={btn} onClick={()=>{setActive(active===p.id?null:p.id);openHistory(p.id)}}>View</button><button style={btn} onClick={()=>openInvoiceSelector(p)}><FileText size={13}/> Invoice</button>{p.status==='Draft'&&<button style={btn} onClick={()=>setEditing(p)}><Pencil size={13}/> Edit / Dispatch</button>}</div></td>
            </tr>
            {active===p.id&&<tr><td colSpan={9} style={{background:'#f9fafb',padding:14}}><strong>Parcel Contents · {p.id}</strong>{(p.items||[]).map((it,i)=><div key={i}>{sampleMap[it.sampleId]?.sample_number||it.sampleId} · {orderMap[sampleMap[it.sampleId]?.order_id]?.style_number||'—'}</div>)}{(p.customItems||[]).map((it,i)=><div key={'c'+i}>{it.description} · {it.qty} pcs</div>)}<div style={{marginTop:10,fontWeight:700}}>Status History</div>{history.length?history.map(h=><div key={h.id} style={{fontSize:12,marginTop:5}}>{new Date(h.changed_at).toLocaleString('en-GB')} · {h.old_status||'New'} → {h.new_status}</div>):<div style={{color:'#9ca3af',fontSize:12}}>No status changes recorded yet.</div>}</td></tr>}
            </React.Fragment>)}
          </React.Fragment>)}
          {!shownParcels.length&&<tr><td colSpan={9} style={{textAlign:'center',padding:28,color:'#9ca3af'}}>No parcels in this tab.</td></tr>}
        </tbody></table>}
      </div>
      <div style={{height:34,borderTop:'1px solid #e5e7eb',padding:'8px 24px',fontSize:11,color:'#6b7280',flexShrink:0}}>{tab==='ready'?`${shownSamples.length} READY SAMPLES · ${shownParcels.length} PARCELS AWAITING DISPATCH`:`${shownParcels.length} DISPATCHED PARCELS`}</div>
      {invoiceChoice&&<div style={{position:'fixed',inset:0,zIndex:10000,background:'#0006',display:'flex',alignItems:'center',justifyContent:'center'}}>
        <div role="dialog" aria-modal="true" aria-label="Parcel invoice consignee" style={{...card,padding:22,width:480,maxWidth:'92vw'}}>
          <div style={{fontWeight:700,fontSize:17,marginBottom:8}}>Non-Commercial Invoice · {invoiceChoice.parcel.id}</div>
          <p style={{fontSize:12,color:'#64748b'}}>Select the destination address and attention person. A copy is saved with this invoice so later buyer edits do not change it.</p>
          {invoiceSnapshot&&<p style={{fontSize:12,color:'#92400e'}}>This invoice already has a saved consignee. Saving again will replace its snapshot.</p>}
          <label style={{display:'block',fontSize:12,fontWeight:600,marginBottom:12}}>Ship-to address
            <select style={{...inp,marginTop:6}} value={invoiceAddressId} onChange={e=>setInvoiceAddressId(e.target.value)}>
              <option value="">Select address</option>
              {invoiceAddresses.map(a=><option key={a.id} value={a.id}>{a.label||a.recipient||a.address_line1||'Address'}{a.is_default?' (Default)':''}</option>)}
            </select>
          </label>
          <label style={{display:'block',fontSize:12,fontWeight:600,marginBottom:12}}>Attention person
            <select style={{...inp,marginTop:6}} value={invoiceContactId} onChange={e=>setInvoiceContactId(e.target.value)}>
              <option value="">Use buyer primary contact</option>
              {invoiceContacts.map(c=><option key={c.id} value={c.id}>{c.name||c.email||'Contact'}{c.is_default?' (Default)':''}</option>)}
            </select>
          </label>
          {invoiceError&&<p role="alert" style={{fontSize:12,color:'#b91c1c'}}>{invoiceError}</p>}
          <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:18}}>
            <button style={btn} onClick={()=>setInvoiceChoice(null)}>Cancel</button>
            <button style={{...btn,background:'#111',color:'#fff'}} disabled={invoiceBusy||!!invoiceError||!invoiceAddressId} onClick={saveInvoiceAndPrint}>{invoiceBusy?'Saving...':'Save & Print Invoice'}</button>
          </div>
        </div>
      </div>}
      {deliveryOpen&&<div style={{position:'fixed',inset:0,zIndex:10000,background:'#0006',display:'flex',alignItems:'center',justifyContent:'center'}}>
        <div role="dialog" aria-modal="true" aria-label="Confirm parcel delivery" style={{...card,padding:22,width:380,maxWidth:'92vw'}}>
          <div style={{fontWeight:700,fontSize:17,marginBottom:6}}>Mark Delivered</div>
          <div style={{color:'#64748b',fontSize:12,marginBottom:18}}>{selectedParcels.filter(id=>parcels.some(p=>p.id===id&&p.status!=='Draft'&&p.status!=='Delivered')).length} parcel(s) selected</div>
          <label style={{display:'block',fontSize:12,fontWeight:600,marginBottom:13}}>Delivered Date <span style={{color:'#dc2626'}}>*</span><input type="date" style={{...inp,marginTop:6}} required value={deliveryDate} max={new Date().toLocaleDateString('en-CA')} onChange={e=>setDeliveryDate(e.target.value)}/></label>
          <label style={{display:'block',fontSize:12,fontWeight:600,marginBottom:18}}>Received By <span style={{fontWeight:400,color:'#64748b'}}>(optional)</span><input style={{...inp,marginTop:6}} value={receivedBy} placeholder="Name of recipient" onChange={e=>setReceivedBy(e.target.value)}/></label>
          <div style={{display:'flex',justifyContent:'flex-end',gap:8}}><button style={btn} disabled={busy} onClick={()=>setDeliveryOpen(false)}>Cancel</button><button style={{...btn,background:'#dcfce7',color:'#166534',borderColor:'#bbf7d0'}} disabled={busy||!deliveryDate} onClick={confirmDelivered}><CheckCheck size={14}/> Confirm Delivery</button></div>
        </div>
      </div>}
      {editing&&<ParcelEditModal parcel={editing} samples={samples} orders={orders} parcels={parcels} onClose={()=>setEditing(null)} onSave={async patch=>{const ok=await patchParcel(editing.id,patch);if(ok)setEditing(null)}} onDispatch={async patch=>{if(location.protocol==='app2a:'){if(await doDispatch({...editing,...patch}))setEditing(null);return}const ok=await patchParcel(editing.id,patch);if(ok){await doDispatch({...editing,...patch});setEditing(null)}}}/>}
      {creating && <ParcelBuilderModal poolRows={selectedSamples.length?availableSamples.filter(r=>selectedSamples.includes(r.sampleId)):availableSamples} onClose={() => setCreating(false)} onCreated={createNewParcel} />}
      <Dialogs />
    </div>
  )
}
