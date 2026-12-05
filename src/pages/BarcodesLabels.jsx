import React, {useEffect,useMemo,useRef,useState} from 'react'
import {Link} from 'react-router-dom'
import {supabase} from '../lib/supabase'
import qrMatrix from '../lib/labelQr'
import logo from '../assets/nizamia-logo-full.png'
import './barcodesLabels.css'
import labelStyles from './barcodesLabels.css?inline'

const types={indication:'Indication Labels',sample:'Sample Barcode Stickers',parcel:'Parcel Shipping Labels'}
const fields={factory_ref:'Factory Ref',style_number:'Style #',size:'Size',wash:'Wash',po_number:'PO #',store_name:'Store',buyer_name:'Buyer Name',brand_name:'Brand',job_number:'Job #',description:'Description',merchandiser_name:'Merchandiser',po_date:'PO Date',ship_date:'Ship Date',total_qty:'Order Qty',company:'Company'}
const defaults=['factory_ref','style_number','size','wash','po_number','store_name','company']
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Karachi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const dateLabel=value=>value?new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'2-digit',timeZone:'UTC'}).format(new Date(value+'T00:00:00Z')).replaceAll(' ','').toUpperCase():''
const quantity=value=>Number.isSafeInteger(Number(value))&&Number(value)>0
const indexBy=rows=>new Map(rows.map(row=>[row.id,row]))

async function readRows(table,select,field,ids) {
  if(ids&&!ids.length)return []
  const rows=[]
  const groups=ids?Array.from({length:Math.ceil(ids.length/100)},(_,i)=>ids.slice(i*100,i*100+100)):[null]
  for(const group of groups){
    for(let offset=0;;offset+=500){
      let query=supabase.from(table).select(select).order(table==='parcel_invoice_snapshots'?'parcel_id':'id').range(offset,offset+499)
      if(group)query=query.in(field,group)
      const {data,error}=await query
      if(error)throw error
      rows.push(...(data||[]))
      if(!data||data.length<500)break
    }
  }
  return rows
}

async function orderVariants(ids) {
  const groups=await readRows('size_groups','id,order_id','order_id',ids)
  const byGroup=indexBy(groups)
  const [colors,breakdown]=await Promise.all([
    readRows('size_group_colors','id,color_name','size_group_id',groups.map(g=>g.id)),
    readRows('size_group_breakdown','size_group_id,color_id,size,qty','size_group_id',groups.map(g=>g.id))
  ])
  const colorMap=indexBy(colors)
  const variants=new Map()
  for(const row of breakdown){
    if(!(Number(row.qty)>0))continue
    const order=byGroup.get(row.size_group_id)?.order_id
    const variant={size:row.size||'',wash:colorMap.get(row.color_id)?.color_name||''}
    if(!variants.has(order))variants.set(order,new Map())
    variants.get(order).set(JSON.stringify(variant),variant)
  }
  return variants
}

function QR({url}) {
  const matrix=useMemo(()=>qrMatrix(url),[url])
  const path=matrix.flatMap((row,y)=>row.flatMap((black,x)=>black?['M'+(x+4)+' '+(y+4)+'h1v1h-1z']:[])).join('')
  return <svg aria-label="Sample QR code" viewBox={'0 0 '+(matrix.length+8)+' '+(matrix.length+8)} xmlns="http://www.w3.org/2000/svg" shapeRendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d={path} fill="black"/></svg>
}

function PersonField({enabled,label,value,onChange}) {
  return enabled?<label>{label}<input value={value||''} onChange={e=>onChange(e.target.value)}/></label>:null
}

function PrintLabel({item,width,height}) {
  const scale=Math.min(width/(item.kind==='sample'?100:60),height/(item.kind==='sample'?24:88))
  return <article className={'nzos-label label-'+item.kind} style={{width:width+'mm',height:height+'mm',fontSize:Math.max(2,3.2*scale)+'mm'}}>
    {item.kind==='indication'&&<><div className="label-stitch"/><div className="label-indication-text">{item.lines.map(([key,value])=><div key={key} className={'label-field-'+key}>{value}</div>)}</div></>}
    {item.kind==='sample'&&<><div className="label-logo"><img alt="Nizamia" src={logo}/></div><QR url={item.url}/><div className="label-sample-text"><div>SCAN &amp; VIEW DETAILS OF THIS SAMPLE ON NZOS</div><strong>{item.number}</strong><div>{item.reference}</div></div></>}
    {item.kind==='parcel'&&<><header><strong>Nizamia Apparels</strong><div>Manufacturer of Knitted and Denim Garments</div></header><strong className="label-parcel-number">{item.number}</strong>
      {item.buyer&&<div>{item.buyer}</div>}{item.address&&<div className="label-address">{item.address}</div>}
      {item.attention&&<div>Attention: {item.attention}</div>}{item.department&&<div>Department: {item.department}</div>}{item.purpose&&<div>Purpose: {item.purpose}</div>}
      <p>Total Qty: {item.total} Pcs</p><div>Contents: {item.contents}</div>
      <footer>{item.date&&<div>Parcel Dispatched on: {item.date.split('-').reverse().join('-')}</div>}<div className="label-parcel-footer"><strong>[NOT FOR SALE]</strong><strong>{item.route}</strong></div></footer>
    </>}
  </article>
}

function printLabels(container,width,height) {
  const frame=document.createElement('iframe')
  frame.style.cssText='position:fixed;width:0;height:0;border:0'
  document.body.append(frame)
  const doc=frame.contentDocument
  doc.open()
  doc.write('<!doctype html><html><head><title>NZOS labels</title><style>'+labelStyles+'@page{size:'+width+'mm '+height+'mm;margin:0}body{margin:0!important;padding:0!important;background:white!important}.nzos-label{margin:0!important;break-after:page}.nzos-label:last-child{break-after:auto}</style></head><body>'+container.innerHTML+'</body></html>')
  doc.close()
  Promise.all([...doc.images].map(img=>img.decode().catch(()=>{}))).then(()=>{
    frame.contentWindow.addEventListener('afterprint',()=>frame.remove(),{once:true})
    frame.contentWindow.focus()
    frame.contentWindow.print()
  })
}

export default function BarcodesLabels() {
  const [kind,setKind]=useState('indication'),[data,setData]=useState(null),[loadError,setLoadError]=useState('')
  const [selected,setSelected]=useState([]),[search,setSearch]=useState(''),[chosen,setChosen]=useState(defaults)
  const [width,setWidth]=useState(''),[height,setHeight]=useState(''),[copies,setCopies]=useState({})
  const [date,setDate]=useState(today),[confirmedDate,setConfirmedDate]=useState(false)
  const [parcelFields,setParcelFields]=useState({}),[includeBuyer,setIncludeBuyer]=useState(false),[includeAddress,setIncludeAddress]=useState(false)
  const [labels,setLabels]=useState([]),[error,setError]=useState(''),[working,setWorking]=useState(false),[parcelBusy,setParcelBusy]=useState(false)
  const printArea=useRef(null)
  const previewDialog=useRef(null)
  const hasPreview=labels.length>0
  useEffect(()=>{
    const dialog=previewDialog.current
    if(hasPreview&&!dialog.open)dialog.showModal()
  },[hasPreview])
  useEffect(()=>{
    let active=true
    Promise.all([
      readRows('orders','id,buyer_id,'+Object.keys(fields).filter(key=>!['size','wash','company'].includes(key)).join(',')),
      readRows('samples','id,order_id,sample_number,version_label,version_no,req_pcs'),
      readRows('parcels','id,dispatch_date,items,custom_items'),
      readRows('buyers','*')
    ]).then(([orders,samples,parcels,buyers])=>{if(active)setData({orders,samples,parcels,buyers})}).catch(error=>{if(active)setLoadError(error.message)})
    return ()=>{active=false}
  },[])
  const orders=useMemo(()=>indexBy(data?.orders||[]),[data])
  const samples=useMemo(()=>indexBy(data?.samples||[]),[data])
  const buyers=useMemo(()=>indexBy(data?.buyers||[]),[data])
  const parcels=useMemo(()=>indexBy(data?.parcels||[]),[data])
  const parcelId=kind==='parcel'?selected[0]:undefined
  useEffect(()=>{
    if(!parcelId)return
    let active=true
    const parcel=parcels.get(parcelId)
    const order=orders.get(samples.get(parcel?.items?.[0]?.sampleId)?.order_id)
    const buyer=buyers.get(order?.buyer_id)
    const apply=consignee=>{
      if(!active)return
      const address=[consignee?.address_line1,consignee?.address_line2,consignee?.city,consignee?.region,consignee?.postal_code,consignee?.country].filter(Boolean).join(', ')
      setParcelFields({
        buyer:consignee?.name||order?.buyer_name||buyer?.name||'',
        address:address||buyer?.address||'',
        attention:consignee?.contact_name||buyer?.contact_person||'',
        department:consignee?.department||'',purpose:'Approval Samples',
        date:parcel?.dispatch_date||'',route:'PK > '+(consignee?.country||buyer?.country||'')
      })
    }
    setParcelBusy(true)
    readRows('parcel_invoice_snapshots','parcel_id,consignee','parcel_id',[parcelId]).then(rows=>apply(rows[0]?.consignee)).catch(()=>apply(null)).finally(()=>{if(active)setParcelBusy(false)})
    return ()=>{active=false}
  },[parcelId,parcels,orders,samples,buyers])
  function selectType(next) {
    setKind(next);setSelected([]);setSearch('');setLabels([]);setError('');setCopies({});setConfirmedDate(false)
    setWidth(next==='parcel'?'100':'');setHeight(next==='parcel'?'110':'')
    setIncludeBuyer(false);setIncludeAddress(false);setParcelFields({});setParcelBusy(false)
  }
  function selectRow(id) {
    setLabels([]);setError('')
    if(kind==='parcel'){setParcelFields({});setParcelBusy(true);setSelected([id]);return}
    setSelected(prev=>prev.includes(id)?prev.filter(key=>key!==id):[...prev,id])
  }
  const orderLabel=o=>[o.style_number,o.factory_ref,o.po_number,o.store_name,o.buyer_name].filter(Boolean).join(' · ')
  const options=(kind==='indication'?data?.orders?.map(o=>[o.id,orderLabel(o)]):kind==='sample'?data?.samples?.map(s=>[s.id,[s.sample_number,orderLabel(orders.get(s.order_id)||{})].filter(Boolean).join(' · ')]):data?.parcels?.map(p=>[p.id,p.id]))||[]
  const countFor=id=>copies[id]??(kind==='sample'?samples.get(id)?.req_pcs||1:1)
  const dimensions=Number(width)>0&&Number(height)>0&&Number(width)<=300&&Number(height)<=300
  async function preview() {
    setError('');setLabels([])
    if(!dimensions||!selected.length||!selected.every(id=>quantity(countFor(id))))return
    setWorking(true)
    try{
      let generated=[]
      if(kind==='indication'){
        const variants=chosen.some(key=>['size','wash'].includes(key))?await orderVariants(selected):new Map()
        generated=selected.flatMap(id=>{
          const order=orders.get(id)
          const variantsForOrder=[...(variants.get(id)?.values()||[])]
          if(!variantsForOrder.length)variantsForOrder.push({})
          const distinct=new Set()
          return variantsForOrder.flatMap(variant=>{
            const values={...order,...variant,company:'Nizamia Apparels'}
            const lines=Object.keys(fields).filter(key=>chosen.includes(key)).map(key=>[key,key==='po_number'&&values[key]?'PO#'+values[key]:String(values[key]??'')||'—'])
            const signature=JSON.stringify(lines)
            if(distinct.has(signature))return []
            distinct.add(signature)
            return [{kind,lines,count:Number(countFor(id))}]
          })
        })
      }else if(kind==='sample'){
        generated=selected.map(id=>{
          const sample=samples.get(id),order=orders.get(sample.order_id)||{}
          return {kind,number:sample.sample_number,url:'https://app.nizamia.com/sampling?sample='+encodeURIComponent(id),reference:[sample.version_label||'V'+(sample.version_no||1),dateLabel(date),order.job_number||'—',order.po_number||'—'].join('/'),count:Number(countFor(id))}
        })
      }else{
        const parcel=parcels.get(parcelId),totals=new Map()
        function add(name,qty){totals.set(name,(totals.get(name)||0)+Number(qty||0))}
        for(const item of parcel.items||[]){
          const sample=samples.get(item.sampleId)
          add(orders.get(sample?.order_id)?.style_number||sample?.sample_number||'Sample',item.qty??sample?.req_pcs)
        }
        for(const item of parcel.custom_items||[])if(item.description)add(item.description,item.qty)
        generated=[{kind,number:parcel.id,...parcelFields,buyer:includeBuyer?parcelFields.buyer:'',address:includeAddress?parcelFields.address:'',contents:[...totals].map(([name,qty])=>name+' × '+qty).join(', '),total:[...totals.values()].reduce((sum,qty)=>sum+qty,0),count:Number(countFor(parcelId))}]
      }
      if(generated.reduce((sum,item)=>sum+item.count,0)>500)throw new Error('Print up to 500 labels per batch.')
      setLabels(generated)
    }catch(error){setError(error.message||'Could not prepare labels.')}
    finally{setWorking(false)}
  }
  const changed=(setter,value)=>{setter(value);setLabels([]);setError('')}
  const canPrepare=dimensions&&selected.length&&selected.every(id=>quantity(countFor(id)))&&!working&&
    (kind!=='sample'||date&&confirmedDate)&&(kind!=='indication'||chosen.length)&&!(kind==='parcel'&&parcelBusy)
  function print() {
    if([...printArea.current.children].some(label=>label.scrollHeight>label.clientHeight+1||label.scrollWidth>label.clientWidth+1)){
      setError('The contents exceed the label size. Increase the dimensions or remove some fields.')
      return
    }
    printLabels(printArea.current,Number(width),Number(height))
  }
  return <section className="barcodes-labels-page">
    <Link to="/features">← Features</Link>
    <h1>Barcodes &amp; Labels</h1>
    <nav>{Object.entries(types).map(([key,label])=><button className={'btn '+(key===kind?'btn-primary':'btn-secondary')} key={key} aria-pressed={key===kind} disabled={working} onClick={()=>selectType(key)}>{label}</button>)}</nav>
    {loadError?<p role="alert">{loadError}</p>:!data?<p>Loading records…</p>:<fieldset disabled={working}>
      <div className="label-config">
        <div>
          <label>{kind==='parcel'?'Select parcel':kind==='sample'?'Select sample numbers':'Select orders or POs'}
            <input type="search" placeholder="Search records" value={search} onChange={e=>setSearch(e.target.value)}/>
          </label>
          <div className="label-records">{options.filter(([id,label])=>selected.includes(id)||label.toLowerCase().includes(search.trim().toLowerCase())).map(([id,label])=><div key={id}>
            <label><input type={kind==='parcel'?'radio':'checkbox'} name={kind==='parcel'?'parcel':undefined} checked={selected.includes(id)} onChange={()=>selectRow(id)}/>{label||id}</label>
            {selected.includes(id)&&<label>{kind==='sample'?'Sticker Qty':'Print Qty'} <input type="number" min="1" step="1" value={countFor(id)} onChange={e=>changed(setCopies,{...copies,[id]:e.target.value})}/></label>}
          </div>)}</div>
        </div>
        <div>
          <div className="label-dimensions">{[['Width (mm)',width,setWidth],['Height (mm)',height,setHeight]].map(([name,value,set])=><label key={name}>{name}<input type="number" min="1" max="300" step="any" value={value} onChange={e=>changed(set,e.target.value)}/></label>)}</div>
          {kind==='indication'&&<div className="label-fields">{Object.entries(fields).map(([key,label])=><label key={key}><input type="checkbox" checked={chosen.includes(key)} onChange={e=>changed(setChosen,e.target.checked?[...chosen,key]:chosen.filter(v=>v!==key))}/>{label}</label>)}</div>}
          {kind==='sample'&&<><label>Sticker date<input type="date" value={date} onChange={e=>{changed(setDate,e.target.value);setConfirmedDate(false)}}/></label>
            <label><input type="checkbox" checked={confirmedDate} onChange={e=>changed(setConfirmedDate,e.target.checked)}/>Confirm sticker date</label>
            {selected.some(id=>!orders.get(samples.get(id)?.order_id)?.po_number)&&<p>A selected sample has no linked PO number.</p>}
          </>}
          {kind==='parcel'&&parcelId&&<div className="label-parcel-fields">
            <label><input type="checkbox" checked={includeBuyer} onChange={e=>changed(setIncludeBuyer,e.target.checked)}/>Include Buyer Name</label>
            <label><input type="checkbox" checked={includeAddress} onChange={e=>changed(setIncludeAddress,e.target.checked)}/>Include Delivery Address</label>
            {[['buyer','Buyer name',includeBuyer],['address','Delivery address',includeAddress],['attention','Attention',true],['department','Department',true],['purpose','Purpose',true],['route','Route',true]].map(([key,label,enabled])=><PersonField key={key} {...{enabled,label}} value={parcelFields[key]} onChange={value=>changed(setParcelFields,{...parcelFields,[key]:value})}/>)}
            <label>Dispatch date<input type="date" value={parcelFields.date||''} onChange={e=>changed(setParcelFields,{...parcelFields,date:e.target.value})}/></label>
          </div>}
        </div>
      </div>
      <div className="label-actions"><button className="btn btn-secondary" disabled={!canPrepare} onClick={preview}>{working?'Preparing…':'Preview Labels'}</button>
      </div>
      {error&&!hasPreview&&<p role="alert">{error}</p>}
    </fieldset>}
    <dialog ref={previewDialog} className="label-preview-dialog" aria-labelledby="label-preview-title"
      onClose={()=>{setLabels([]);setError('')}}>
      <div className="label-preview-layout">
        <header>
          <h2 id="label-preview-title">Label Preview</h2>
          <p>{labels.reduce((sum,item)=>sum+item.count,0)} labels at {width} × {height} mm. Use Actual Size in the print dialog.</p>
        </header>
        <div className="label-preview" ref={printArea}>
          {labels.flatMap((item,i)=>Array.from({length:item.count},(_,copy)=><PrintLabel key={i+'-'+copy} item={item} width={Number(width)} height={Number(height)}/>))}
        </div>
        <footer>
          {error&&<p role="alert">{error}</p>}
          <div className="label-preview-actions">
            <button type="button" className="btn btn-secondary" onClick={()=>previewDialog.current.close()}>Close</button>
            <button type="button" className="btn btn-primary" disabled={!hasPreview} onClick={print}>Print Labels</button>
          </div>
        </footer>
      </div>
    </dialog>
  </section>
}
