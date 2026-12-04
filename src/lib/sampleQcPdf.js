const footItems = ['FABRIC','WASH','THREAD','ZIPPER','LABELS','METAL TRIM','BARCODES','PACKING']
const footDecisions = ['APPROVED BY QA','APPROVED W/ COMMENTS','REJECTED BY QA']
const widths = [11,77,23,18,17,18,20]
const pdfText = value => String(value ?? '').replace(/[–—]/g, '-').replace(/[’‘]/g, "'")
const fmtDate = () => new Intl.DateTimeFormat('en-GB', {dateStyle:'medium', timeStyle:'short', timeZone:'Asia/Karachi'}).format(new Date())

export function buildQcPdf(Pdf, reports, { unit, username }) {
  const doc = new Pdf({ unit:'mm', format:'a4' })
  doc.setProperties({title:'Sample Inspection Report'})
  const left = 13
  const width = 184
  function text(value,x,y,size=8,bold=false) {
    doc.setFont('helvetica',bold?'bold':'normal')
    doc.setFontSize(size)
    doc.text(pdfText(value),x,y)
  }
  function cell(value,x,y,w,h,{bold=false,shade=false,size=8}={}) {
    if(shade) doc.setFillColor(230)
    doc.rect(x,y,w,h,shade?'FD':'S')
    doc.setFont('helvetica',bold?'bold':'normal')
    doc.setFontSize(size)
    const lines=doc.splitTextToSize(pdfText(value),w-3)
    doc.text(lines,x+1.5,y+3.8)
  }
  function footer() {
    const y=223, height=7.5
    const cols=[25,15,20,47,77]
    let x=left
    ;['ITEM','ACTUAL','DIFF/SUB','DETAIL','QA COMMENTS & APPROVAL'].forEach((v,i)=>{
      cell(v,x,y,cols[i],height,{bold:true,shade:true,size:7})
      x+=cols[i]
    })
    footItems.forEach((item,i)=>{
      const rowY=y+(i+1)*height
      cell(item,left,rowY,25,height,{bold:true,size:7})
      cell('',left+25,rowY,15,height)
      cell('',left+40,rowY,20,height)
      cell('',left+60,rowY,47,height)
      doc.rect(left+31,rowY+2.4,2.6,2.6)
      doc.rect(left+48,rowY+2.4,2.6,2.6)
    })
    cell('',left+107,y+height,77,5*height)
    footDecisions.forEach((decision,i)=>{
      const rowY=y+(6+i)*height
      cell('',left+107,rowY,44,height)
      doc.rect(left+109,rowY+2.4,2.6,2.6)
      text(decision,left+113,rowY+4.5,6.5,true)
    })
    cell('',left+151,y+6*height,33,3*height)
    text('Merchandiser / QA Sign',left+153,y+8.7*height,6.5,true)
  }
  function header(report) {
    const { sample, specRef, size }=report
    text('Document Ref# SI-'+sample.sam+'-'+sample.version,left,12,7.5)
    text('Date Created: '+fmtDate(),78,12,7.5)
    if(username) text(username,156,12,7.5)
    text('NIZAMIA',left,20,12,true)
    text('APPARELS',left,25,12,true)
    text('SAMPLE INSPECTION REPORT',59,23,14,true)
    doc.setFont('helvetica','bold')
    doc.setFontSize(12)
    doc.text(pdfText(sample.sam),197,23,{align:'right'})
    doc.line(left,28,197,28)
    const fields=[
      ['Customer / Brand',[sample.buyer,sample.brand]],
      ['Style Number',[sample.style]],
      ['Fit Name / Spec Used',[sample.fit,specRef]],
      ['Wash / Size',[sample.wash,size]],
      ['PO# / Store Name',[sample.po,sample.store]]
    ]
    const columns=[37,31,46,31,39]
    let x=left, bottom=41
    fields.forEach(([label, values],i)=>{
      text(label,x,34,7.5,true)
      doc.setFont('helvetica','normal')
      doc.setFontSize(8)
      const lines=values.flatMap(value=>doc.splitTextToSize(pdfText(value||'-'),columns[i]-2))
      doc.text(lines,x,39)
      bottom=Math.max(bottom,39+lines.length*3.4)
      x+=columns[i]
    })
    cell('Sample Stage / Version: '+[sample.type,sample.version].join(' / '),left,bottom,width,7,{bold:true})
    return bottom+9
  }
  reports.forEach((report,index)=>{
    if(index) doc.addPage()
    let y=header(report)
    function tableRow(values,height,head=false) {
      let x=left
      values.forEach((value,i)=>{
        cell(value,x,y,widths[i],height,{bold:head||i===2,shade:head})
        x+=widths[i]
      })
      y+=height
    }
    const tableHeader = () => tableRow(['POM','Point of Measurement Description',report.size+' ('+unit+')','Tol (+/-)','Actual','Variance','Buyer QA'],11,true)
    tableHeader()
    for (const [i,row] of report.rows.entries()) {
      const values=[row.code,row.description,row.value,row.tolerance,'','','']
      const height=Math.max(6.4,...values.map((value,column)=>{
        doc.setFont('helvetica',column===2?'bold':'normal')
        doc.setFontSize(8)
        return 2.5+3.3*doc.splitTextToSize(pdfText(value),widths[column]-3).length
      }))
      const isLast=i===report.rows.length-1
      if (y+height > (isLast?219:282)) {
        doc.addPage()
        y=header(report)
        tableHeader()
      }
      if (y+height > (isLast?219:282)) throw new Error('A measurement row is too long to fit on the report.')
      tableRow(values,height)
    }
    footer()
  })
  return doc
}
