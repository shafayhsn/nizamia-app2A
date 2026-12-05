export function parseCottonQuote(items) {
  const text = items.map(item => item.str).join(' ')
  const published = text.match(/\b(\d{1,2})\s*-\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s*-\s*(\d{2})\b/i)
  const average = text.match(/\bAverage\s+[−+-]?\d[\d,]*\s+[A-Za-z]{3}-\d{2}\s+(\d{2,3}\.\d{2})\s+[−+-]?\d[\d,]*\s+[A-Za-z]{3}-\d{2}\s+\d{2,3}\.\d{2}\s+Previous\s+day\b/i)
  if (!published || !average) return null
  const date = new Date(published[2] + ' ' + published[1] + ' 20' + published[3] + ' UTC')
  const value = Number(average[1])
  if (!Number.isFinite(date.getTime()) || value <= 20 || value >= 250) return null
  return { value, date: date.toISOString().slice(0, 10), source: 'USDA AMS Daily Spot Cotton Quotations' }
}

async function readCottonReport(get) {
  const response = await get('https://www.ams.usda.gov/mnreports/ams_3804.pdf')
  const bytes = new Uint8Array(await response.arrayBuffer())
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  // Load the worker explicitly so the serverless bundle includes it.
  globalThis.pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
  const task = getDocument({ data: bytes, useSystemFonts: false })
  try {
    const document = await task.promise
    const page = await document.getPage(1)
    const { items } = await page.getTextContent()
    const itemsByRow = items.filter(item => item.str?.trim()).sort((a,b) => b.transform[5] - a.transform[5])
    const rows = []
    for (const item of itemsByRow) {
      const row = rows.at(-1)
      if (row && row.y - item.transform[5] < 2) row.items.push(item)
      else rows.push({ y: item.transform[5], items: [item] })
    }
    const readingOrder = rows.flatMap(row => row.items.sort((a,b) => a.transform[4] - b.transform[4]))
    return parseCottonQuote(items) || parseCottonQuote(readingOrder)
  } finally {
    await task.destroy()
  }
}

// Lightweight server-side market quote proxy. Public data only; no database reads.
export default async function handler(req,res) {
  res.setHeader('Cache-Control','public, s-maxage=1800')
  const result={fx:{},cotton:null}
  const get=async(url)=>{const c=new AbortController();const t=setTimeout(()=>c.abort(),6500);try{const r=await fetch(url,{signal:c.signal,headers:{'User-Agent':'NizamiaApp/1.0'}});if(!r.ok)throw Error('HTTP '+r.status);return r}finally{clearTimeout(t)}}
  await Promise.all([
    (async()=>{try{
      const data=await (await get('https://api.frankfurter.dev/v2/rates?base=USD&quotes=PKR,EUR,GBP')).json()
      const rates=Array.isArray(data)?data:[]
      const lookup=Object.fromEntries(rates.map(x=>[String(x.quote||'').toUpperCase(),x]))
      const pkr=Number(lookup.PKR?.rate),eur=Number(lookup.EUR?.rate),gbp=Number(lookup.GBP?.rate)
      if(pkr>0&&eur>0&&gbp>0)result.fx={USD:{value:pkr,date:lookup.PKR.date},EUR:{value:pkr/eur,date:lookup.EUR.date},GBP:{value:pkr/gbp,date:lookup.GBP.date}}
    }catch(e){result.fxError='Reference rates temporarily unavailable'}})(),
    (async()=>{try{
      result.cotton=await readCottonReport(get)
    }catch(e){console.warn('USDA cotton quote unavailable:',e.message)}})()
  ])
  if(!result.cotton)res.setHeader('Cache-Control','public, s-maxage=60')
  res.status(200).json(result)
}
