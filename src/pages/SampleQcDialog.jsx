import React, { useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { readMeasurementChart, sizeKey } from '../lib/qcSpec'
import { parseCommentPages, withCommentPdf } from '../lib/commentPdf'
import { readQcPdfPages } from '../lib/qcPdfSpec'
import { buildQcPdf } from '../lib/sampleQcPdf'

const emptyMapping = {header:'',start:'',end:'',description:'',sizes:'',code:'',tolerance:''}

function mappedChart(rows, mapping) {
  const column = value => {
    const letters=value.trim().toUpperCase()
    return /^[A-Z]{1,3}$/.test(letters) ? [...letters].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1 : -1
  }
  const header=Number(mapping.header), start=Number(mapping.start), end=Number(mapping.end)||rows.length
  const description=column(mapping.description), code=column(mapping.code), tolerance=column(mapping.tolerance)
  const sizes=mapping.sizes.split(',').map(column).map(index=>({column:index,label:String(rows[header-1]?.[index]??'').trim()}))
  if(![header,start,end].every(Number.isInteger)||header<1||start<=header||end<start||end>rows.length||description<0||
    sizes.some(size=>size.column<0||!size.label)||new Set([description,...sizes.map(size=>size.column),...[code,tolerance].filter(index=>index>=0)]).size!==1+sizes.length+[code,tolerance].filter(index=>index>=0).length||
    (mapping.code.trim()&&code<0)||(mapping.tolerance.trim()&&tolerance<0)) {
    throw new Error('Check the row numbers and enter distinct Excel column letters, such as B for descriptions and D,E,F for sizes.')
  }
  const measurements=rows.slice(start-1,end).flatMap(row=>{
    const descriptionText=String(row[description]??'').trim()
    const values=Object.fromEntries(sizes.map(size=>[size.column,String(row[size.column]??'').trim()]))
    return descriptionText&&Object.values(values).some(Boolean) ? [{
      description:descriptionText,code:String(row[code]??'').trim(),tolerance:String(row[tolerance]??'').trim(),values
    }] : []
  })
  if(!measurements.length)throw new Error('No measurement values found in the selected rows and columns.')
  return { sizes,measurements }
}

export default function SampleQcDialog({ samples, username, onClose }) {
  const [manual,setManual] = useState(false)
  const [manualChart,setManualChart] = useState(null)
  const [mapping,setMapping] = useState(emptyMapping)
  const [pasted,setPasted] = useState('')
  const [pdf,setPdf] = useState(null)
  const [range,setRange] = useState('')
  const [pdfChart,setPdfChart] = useState(null)
  const [sheets,setSheets] = useState([])
  const [sheetName,setSheetName] = useState('')
  const [assignments,setAssignments] = useState({})
  const [unit,setUnit] = useState('')
  const [previewId,setPreviewId] = useState(samples[0].id)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const request = useRef(0)
  const parsed = useMemo(()=>{
    const sheet=sheets.find(item=>item.name===sheetName)
    if(!sheet)return {}
    try{return { chart:readMeasurementChart(sheet.rows) }}catch(e){return { error:e.message }}
  },[sheets,sheetName])
  const sheet=sheets.find(item=>item.name===sheetName)
  const manualRows=sheet?.rows||(pasted ? pasted.replace(/\r/g,'').split('\n').map(line=>line.split('\t')).filter((row,index,all)=>index<all.length-1||row.some(Boolean)) : [])
  const chart=manual?manualChart:(pdfChart||parsed.chart)
  const chosenUnit=unit||chart?.unit||''
  const assignedSize=sample=>{
    const saved=assignments[sample.id]
    return chart?.sizes.find(size=>saved===undefined
      ? sizeKey(size.label.replace(/\s*\([^)]*\)$/, ''))===sizeKey(sample.size)
      : String(size.column)===saved)
  }
  const reports=samples.map(sample=>{
    const size=assignedSize(sample)
    return { sample, size:size?.label.replace(/\s*\([^)]*\)$/, ''), specRef:chart?.specRef||sheetName,
      rows:size?chart.measurements.map(row=>({...row,value:row.values[size.column]})):[] }
  })
  const preview=reports.find(item=>item.sample.id===previewId)
  async function upload(file) {
    const current=++request.current
    setManual(false);setManualChart(null);setMapping(emptyMapping);setPasted('')
    setPdf(null);setRange('');setPdfChart(null)
    setSheets([]);setSheetName('');setAssignments({});setUnit('');setError('')
    if(!file){setBusy(false);return}
    setBusy(true)
    try {
      if (/\.pdf$/i.test(file.name)||file.type==='application/pdf') {
        const count=await withCommentPdf(file,doc=>doc.numPages)
        if(current===request.current)setPdf({file,count})
        if(current===request.current&&count===1)setRange('1')
        return
      }
      const xlsx=await import('xlsx')
      const workbook=xlsx.read(await file.arrayBuffer(),{type:'array'})
      if(current!==request.current)return
      setSheets(workbook.SheetNames.map(name=>({name,rows:xlsx.utils.sheet_to_json(workbook.Sheets[name],{header:1,raw:false,defval:''})})))
      if(workbook.SheetNames.length===1)setSheetName(workbook.SheetNames[0])
    }catch(e){if(current===request.current)setError(e.message||'Could not open the specification file.')}
    finally{if(current===request.current)setBusy(false)}
  }
  async function extractPages() {
    const current=++request.current
    setBusy(true);setError('');setPdfChart(null);setAssignments({});setUnit('')
    try {
      const pages=parseCommentPages(range,pdf.count)
      const result=await withCommentPdf(pdf.file,doc=>readQcPdfPages(doc,pages))
      if(current===request.current)setPdfChart({...result,specRef:pdf.file.name+' · '+range.trim()})
    }catch(e){if(current===request.current)setError(e.message||'Could not read PDF measurements.')}
    finally{if(current===request.current)setBusy(false)}
  }
  async function download() {
    setBusy(true);setError('')
    try {
      const {jsPDF}=await import('jspdf')
      const file=samples.length===1?samples[0].sam.replace(/[^a-z0-9-]/gi,'-')+'-QC.pdf':'Sample-QC-Sheets.pdf'
      buildQcPdf(jsPDF,reports,{unit:chosenUnit,username}).save(file)
    }catch(e){setError(e.message||'Could not generate the QC PDF.')}
    finally{setBusy(false)}
  }
  const ready=chosenUnit&&reports.every(report=>report.rows.some(row=>row.value))
  const missingValues=reports.some(report=>report.rows.some(row=>!row.value))
  const missingTolerance=chart?.measurements.some(row=>!row.tolerance)
  const cell={padding:'6px 8px',borderBottom:'1px solid #e5e7eb',textAlign:'left'}
  return createPortal(<div style={{position:'fixed',inset:0,zIndex:450,background:'#0005',display:'grid',placeItems:'center',padding:16}}>
    <section role="dialog" aria-modal="true" aria-labelledby="sample-qc-title" style={{background:'#fff',borderRadius:12,width:'min(760px,100%)',maxHeight:'90vh',display:'flex',flexDirection:'column'}}>
      <header style={{padding:'18px 22px',borderBottom:'1px solid #e5e7eb'}}><h3 id="sample-qc-title" style={{margin:0}}>Generate QC Sheet</h3></header>
      <div style={{padding:'18px 22px',overflow:'auto',display:'grid',gap:12}}>
        <label>Buyer measurement spec <input style={{display:'block',marginTop:6}} type="file" accept=".xlsx,.xls,.xlsm,.pdf" onChange={e=>upload(e.target.files[0])}/></label>
        {pdf&&<div style={{display:'flex',alignItems:'end',gap:8,flexWrap:'wrap'}}>
          <label>Page or page range ({pdf.count} pages)
            <input style={{display:'block',marginTop:5}} value={range} disabled={busy} placeholder="e.g. 12–13"
              onChange={e=>{setRange(e.target.value);setPdfChart(null);setError('')}}/>
          </label>
          <button className="btn btn-secondary" disabled={busy||!range.trim()} onClick={extractPages}>{busy?'Reading…':'Read Pages'}</button>
        </div>}
        {pdfChart?.emptyPages.length>0&&<div role="status">No measurement rows found on PDF pages {pdfChart.emptyPages.join(', ')}.</div>}
        {sheets.length>0&&<label>Measurement sheet <select value={sheetName} onChange={e=>{setSheetName(e.target.value);setManualChart(null);setMapping(emptyMapping);setAssignments({});setUnit('');setError('')}}>
          <option value="">Select sheet</option>{sheets.map(sheet=><option key={sheet.name}>{sheet.name}</option>)}
        </select></label>}
        {(sheet||pdf)&&<button className="btn btn-secondary" aria-expanded={manual} style={{justifySelf:'start'}} onClick={()=>{setManual(!manual);setAssignments({});setError('')}}>
          {manual?'Use automatic detection':'Map columns manually'}
        </button>}
        {manual&&<>
          {!sheet&&<label>Paste measurement table from a spreadsheet (tab-separated)
            <textarea style={{display:'block',width:'100%',minHeight:76}} value={pasted}
              onChange={e=>{setPasted(e.target.value);setManualChart(null);setError('')}}/>
          </label>}
          {manualRows.length>0&&<div style={{overflow:'auto',maxHeight:165}}><table style={{fontSize:11,borderCollapse:'collapse'}}>
            <tbody>{manualRows.slice(0,35).map((row,i)=><tr key={i}><th style={cell}>{i+1}</th>{row.slice(0,32).map((value,j)=><td key={j} style={cell}>{value}</td>)}</tr>)}</tbody>
          </table></div>}
          <div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:8}}>
            {Object.entries({header:'Size header row',start:'First measurement row',end:'Last measurement row (optional)',description:'Description column',sizes:'Size columns (e.g. D,E,F)',code:'POM column (optional)',tolerance:'Tolerance column (optional)'}).map(([key,label])=><label key={key}>{label}
              <input style={{display:'block',width:'95%'}} value={mapping[key]} onChange={e=>{setMapping(prev=>({...prev,[key]:e.target.value}));setManualChart(null);setError('')}}/>
            </label>)}
          </div>
          <button className="btn btn-secondary" style={{justifySelf:'start'}} disabled={!manualRows.length} onClick={()=>{
            try{setManualChart({...mappedChart(manualRows,mapping),specRef:pdf?.file.name||sheetName});setAssignments({});setError('')}
            catch(e){setManualChart(null);setError(e.message)}
          }}>Review mapped measurements</button>
        </>}
        {(error||(!manual&&parsed.error))&&<div role="alert" style={{color:'#b91c1c'}}>{error||parsed.error}</div>}
        {chart&&<>
          <label>Measurement unit <select value={chosenUnit} onChange={e=>setUnit(e.target.value)}><option value="">Select unit</option><option value="cm">cm</option><option value="in">in</option></select></label>
          <div style={{display:'grid',gap:6}}>{samples.map(sample=><label key={sample.id} style={{display:'flex',justifyContent:'space-between',gap:12}}>
            <span>{sample.sam} · {sample.style} · Base size</span>
            <select value={assignedSize(sample)?.column??''} onChange={e=>setAssignments(prev=>({...prev,[sample.id]:e.target.value}))}><option value="">Select size</option>{chart.sizes.map(size=><option key={size.column} value={size.column}>{size.label}</option>)}</select>
          </label>)}</div>
          {missingTolerance&&<div style={{color:'#92400e'}}>Missing tolerances will be left blank.</div>}
          {missingValues&&<div style={{color:'#92400e'}}>Missing measurements for the selected sizes will be left blank.</div>}
          {samples.length>1&&<label>Preview sample <select value={previewId} onChange={e=>setPreviewId(e.target.value)}>{samples.map(sample=><option key={sample.id} value={sample.id}>{sample.sam}</option>)}</select></label>}
          {preview?.size&&<table style={{borderCollapse:'collapse',width:'100%',fontSize:12}}><thead><tr>{['POM','Point of Measurement',preview.size,'Tolerance'].map(title=><th key={title} style={cell}>{title}</th>)}</tr></thead><tbody>
            {preview.rows.map((row,i)=><tr key={i}>{[row.code,row.description,row.value,row.tolerance].map((field,j)=><td key={j} style={cell}>{field||'—'}</td>)}</tr>)}
          </tbody></table>}
        </>}
      </div>
      <footer style={{display:'flex',justifyContent:'flex-end',gap:8,padding:'14px 22px',borderTop:'1px solid #e5e7eb'}}>
        <button className="btn btn-secondary" onClick={onClose}>Close</button>
        <button className="btn btn-primary" disabled={!ready||busy} onClick={download}>Download QC PDF</button>
      </footer>
    </section>
  </div>,document.body)
}
