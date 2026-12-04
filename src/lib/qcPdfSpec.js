import { isSpecSizeHeader, sizeKey } from './qcSpec.js'

const descriptionHeader = /^(?:sample description|measurement points?|points? of measure(?:ment)?|measurement description|pom description|description)(?:\b|$)/i
const toleranceHeader = /^(?:tol\b|tolerance\b)/i
const measurable = /^(?:[+-]?\d|[¼½¾⅛⅜⅝⅞])/u
const tidy = text => text.trim().replace(/\s+/g, ' ')

function textLines(items) {
  const lines = []
  const spans = items.filter(item => item.str?.trim() && item.transform).map(item => ({
    text:tidy(item.str), x:item.transform[4], y:item.transform[5]
  })).sort((a,b)=>b.y-a.y || a.x-b.x)
  for(const span of spans) {
    const last=lines.at(-1)
    if(last && Math.abs(last.y-span.y)<=2) last.spans.push(span)
    else lines.push({y:span.y,spans:[span]})
  }
  return lines.map(line=>line.spans.sort((a,b)=>a.x-b.x))
}

function readHeader(line) {
  const description=line.find(span=>descriptionHeader.test(span.text))
  if(!description)return null
  const sizes=line.filter(span=>span.x>description.x && isSpecSizeHeader(span.text))
  if(!sizes.length)return null
  const tolerance=line.find(span=>toleranceHeader.test(span.text))
  return {description:description.x,tolerance:tolerance?.x,sizes}
}

export async function readQcPdfPages(pdf, pageNumbers) {
  let header
  const measurements=[]
  const emptyPages=[]
  let unit=''
  for(const number of pageNumbers) {
    const page=await pdf.getPage(number)
    try {
      const {items}=await page.getTextContent()
      let found=0
      let pending
      for(const line of textLines(items)) {
        const next=readHeader(line)
        if(next) {
          if(header && next.sizes.map(size=>sizeKey(size.text)).join('|')!==header.sizes.map(size=>sizeKey(size.text)).join('|')) {
            throw new Error('The selected pages contain different size charts. Select the pages for one chart.')
          }
          header=next
          pending=undefined
          const labels=line.map(span=>span.text).join(' ')
          if(/\bcm\b|centimet/i.test(labels))unit='cm'
          else if(/\binches?\b|\(in\)/i.test(labels))unit='in'
          continue
        }
        if(!header)continue
        const firstNumber=Math.min(header.tolerance??Infinity,...header.sizes.map(size=>size.x))
        const numericColumns=[...header.sizes.map((size,i)=>({x:size.x,key:i})),...(header.tolerance===undefined?[]:[{x:header.tolerance,key:'tol'}])].sort((a,b)=>a.x-b.x)
        const fields={}
        const names=[]
        const codes=[]
        for(const span of line) {
          if(span.x<header.description-5)codes.push(span.text)
          else if(span.x<firstNumber-5)names.push(span.text)
          else {
            const col=numericColumns.findLast(c=>span.x>=c.x-5)
            if(col)(fields[col.key]??=[]).push(span.text)
          }
        }
        const description=names.join(' ')
        const code=codes.join(' ')
        const values=Object.fromEntries(header.sizes.map((_,i)=>[i,(fields[i]||[]).join(' ')]))
        if(description && Object.values(values).some(value=>measurable.test(value))) {
          pending={description,code,tolerance:(fields.tol||[]).join(' '),values}
          measurements.push(pending)
          found++
        } else if(pending && !Object.keys(fields).length && (description||code)) {
          if(description && !code)pending.description+=' '+description
          if(code && !description && /-$/.test(pending.code))pending.code+=code
        } else if(!description && !code) {
          pending=undefined
        }
      }
      if(!found)emptyPages.push(number)
    } finally { page.cleanup() }
  }
  if(!header||!measurements.length)throw new Error('No readable measurement chart was found. Include the page with the size headings and use a PDF with selectable text.')
  return {sizes:header.sizes.map((size,column)=>({label:size.text,column})),measurements,unit,emptyPages}
}
