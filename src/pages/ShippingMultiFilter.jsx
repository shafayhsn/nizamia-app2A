import React, { useState } from 'react'

export default function ShippingMultiFilter({label = 'Status', options, selected, onChange}) {
  const [open,setOpen] = useState(false)
  const count=selected===null?options.length:selected.length
  const chosen=selected===null?options:selected
  return <div className="shipping-status-filter" style={{position:'relative',minWidth:label==='Buyer'?105:135,zIndex:open?120:1}}>
    <button type="button" className="btn btn-secondary" style={{width:'100%',height:32,justifyContent:'space-between',whiteSpace:'nowrap'}} aria-expanded={open} onClick={()=>setOpen(x=>!x)}>{label}: {count===options.length?'All':count===0?'None':`${count} selected`} ▾</button>
    {open && <div className="shipping-status-menu" style={{position:'absolute',top:36,right:0,zIndex:500,minWidth:210,maxHeight:300,overflowY:'auto',background:'#fff',border:'1px solid #e5e7eb',boxShadow:'0 8px 28px #0002',borderRadius:8,padding:10}}>
      <div style={{display:'flex',gap:5,marginBottom:8}}><button type="button" className="btn btn-secondary" style={{height:27,padding:'0 7px',fontSize:11}} onClick={()=>onChange(null)}>Select All</button><button type="button" className="btn btn-secondary" style={{height:27,padding:'0 7px',fontSize:11}} onClick={()=>onChange([])}>Clear</button><button type="button" className="btn btn-primary" style={{height:27,padding:'0 8px',fontSize:11,marginLeft:'auto'}} onClick={()=>setOpen(false)}>Done</button></div>
      {options.map(st=><label key={st} style={{display:'flex',alignItems:'center',gap:8,padding:'5px 0',fontSize:12}}><input type="checkbox" checked={chosen.includes(st)} onChange={e=>onChange(e.target.checked?[...chosen,st]:chosen.filter(v=>v!==st))}/>{st}</label>)}
    </div>}
  </div>
}
