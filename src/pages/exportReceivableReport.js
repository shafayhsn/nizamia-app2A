const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char])

const karaDate = new Intl.DateTimeFormat('en-CA', {
  timeZone:'Asia/Karachi', year:'numeric', month:'2-digit', day:'2-digit'
})
const shortDate = new Intl.DateTimeFormat('en-GB', {
  timeZone:'UTC', year:'2-digit', month:'short', day:'2-digit'
})
const quantity = new Intl.NumberFormat('en-US', {maximumFractionDigits:2})
const amount = new Intl.NumberFormat('en-US', {minimumFractionDigits:2, maximumFractionDigits:2})
const currencySymbols = {USD:'$', EUR:'€', GBP:'£', PKR:'Rs '}
const money = (value, currency) => (currencySymbols[currency] ?? currency+' ') + amount.format(value)
const day = 86400000
const date = (value, useKarachi = false) => {
  if (!value) return null
  const iso = String(value).match(/^\d{4}-\d{2}-\d{2}/)?.[0]
  if (iso && !useKarachi) return Date.parse(iso+'T00:00:00Z')
  const parsed = new Date(value)
  return Number.isFinite(parsed.getTime()) ? Date.parse(karaDate.format(parsed)+'T00:00:00Z') : null
}
const showDate = timestamp => Number.isFinite(timestamp) ? shortDate.format(timestamp).replaceAll(' ', '-') : '—'
const secondary = value => value ? '<small>'+escape(value)+'</small>' : ''
const days = count => Math.abs(count)+' day'+(Math.abs(count)===1?'':'s')

export function exportReceivableReport(rows, {username, filters, now = new Date()} = {}) {
  const today = date(now, true)
  const printedAt = new Intl.DateTimeFormat('en-GB', {
    timeZone:'Asia/Karachi', dateStyle:'short', timeStyle:'short'
  }).format(now)
  const totals = new Map()
  const body = rows.map((row, index) => {
    const currency = String(row.currency || 'USD').toUpperCase()
    const total = totals.get(currency) || {quantity:0, invoice:0, received:0, balance:0}
    total.quantity += row.quantity
    total.invoice += row.invoice
    total.received += row.received
    total.balance += row.balance
    totals.set(currency, total)

    const eta = date(row.eta), revised = date(row.revisedEta), due = date(row.dueDate)
    const etaDays = Number.isFinite(revised ?? eta) ? ((revised ?? eta)-today)/day : null
    const etaShift = Number.isFinite(eta) && Number.isFinite(revised) ? (revised-eta)/day : 0
    const dueDays = Number.isFinite(due) ? (due-today)/day : null
    const dueDetail = dueDays === null || row.balance <= 0.01 ? ''
      : dueDays === 0 ? 'Due today' : days(dueDays)+(dueDays<0?' overdue':' remaining')
    const etaDetail = row.shipmentStatus === 'Delivered' ? 'Delivered' : etaDays === null ? '—'
      : etaDays === 0 ? 'Today' : etaDays < 0 ? days(etaDays)+' past ETA' : days(etaDays)
    const statusDate = date(row.statusAt, true)
    const status = [row.shipmentStatus, Number.isFinite(statusDate) ? showDate(statusDate) : ''].filter(Boolean).join(' / ')

    return `<tr><td>${index+1}</td>
      <td>${escape(row.invoiceNo || '—')}${secondary(row.buyer)}</td>
      <td>${escape(row.container || '—')}${secondary(status)}</td>
      <td>${showDate(date(row.shipDate))}</td><td>${showDate(date(row.etd))}</td><td>${showDate(eta)}</td>
      <td>${showDate(revised)}${secondary(etaShift ? (etaShift>0?'+':'−')+days(etaShift) : '')}</td>
      <td>${escape(etaDetail)}</td><td>${showDate(due)}${secondary(dueDetail)}</td>
      <td class="r-num">${quantity.format(row.quantity)}</td><td class="r-num">${escape(money(row.invoice,currency))}</td>
      <td class="r-num">${escape(money(row.received,currency))}</td><td class="r-num">${escape(money(row.balance,currency))}</td></tr>`
  }).join('')
  const multiCurrency = totals.size > 1
  const totalRows = [...totals].map(([currency, sum]) =>
    `<tr><th colspan="9" scope="row">TOTAL${multiCurrency?' · '+escape(currency):''}</th><td class="r-num">${quantity.format(sum.quantity)}</td>
      ${[sum.invoice, sum.received, sum.balance].map(value => '<td class="r-num">'+escape(money(value,currency))+'</td>').join('')}</tr>`).join('')
  const headings = ['#','Invoice # / Buyer','Container # / Status','Ex-Factory Date','ETD','ETA','Revised ETA','Days to ETA','Payment Due Date','Shipped Qty (Pcs)','Invoice Value','Received Amount','Balance Payment']
  const widths = [3,13,12,7,7,7,7,6,8,7,7,8,8]

  return `<style>
    @page { size: A4 landscape; margin: 9mm; }
    body { font: 9pt Arial,sans-serif; color: #000; }
    .receivables .r-meta,.receivables .r-filters { display:flex; flex-wrap:wrap; gap:2mm 5mm; font-size:8pt; }
    .receivables .r-meta { justify-content:space-between; }
    .receivables .r-heading { display:grid; grid-template-columns:1fr auto 1fr; align-items:center; border-bottom:1.2pt solid #000; padding:2.5mm 0; }
    .receivables .r-brand { font-size:12pt; line-height:1; font-weight:700; }
    .receivables h1 { font-size:16pt; font-weight:700; margin:0; }
    .receivables .r-filters { margin:3mm 0; overflow-wrap:anywhere; }
    .receivables table { width:100%; table-layout:fixed; border-collapse:collapse; }
    .receivables thead { display:table-header-group; }
    .receivables table tr { break-inside:avoid; }
    .receivables table tr > :is(th,td) { border:.85pt solid #000; padding:1.7mm 1.2mm; font:9pt/1.2 Arial,sans-serif; color:#000; text-align:center; vertical-align:top; overflow-wrap:anywhere; }
    .receivables table tr > th { font-weight:700; text-transform:none; letter-spacing:normal; white-space:normal; background:#e8e8e8; }
    .receivables table tr > :nth-child(2),.receivables table tr > :nth-child(3),.receivables table .r-totals th { text-align:left; }
    .receivables table tr > .r-num { text-align:right; font-variant-numeric:tabular-nums; }
    .receivables td small { display:block; margin-top:1mm; font-size:8pt; }
    .receivables .r-totals td { background:#e8e8e8; font-weight:700; }
  </style>
  <article class="receivables">
    <div class="r-meta"><span>Document Ref# ERR-${escape(karaDate.format(now).replaceAll('-',''))}</span><span>Printed ${escape(printedAt)}</span><span>Username: ${escape(username || '—')}</span></div>
    <div class="r-heading"><div class="r-brand">NIZAMIA<br>APPARELS</div><h1>EXPORT RECEIVABLE REPORT</h1></div>
    <div class="r-filters">${Object.entries(filters || {}).map(([key, value]) => '<span><b>'+escape(key)+':</b> '+escape(value)+'</span>').join('')}</div>
    <table><colgroup>${widths.map(width => '<col style="width:'+width+'%">').join('')}</colgroup>
    <thead><tr>${headings.map((heading, i) => '<th scope="col"'+(i>=9?' class="r-num"':'')+'>'+heading+'</th>').join('')}</tr></thead>
    <tbody>${body || '<tr><td colspan="13">No payments match the report filters.</td></tr>'}</tbody>
    ${totalRows ? '<tbody class="r-totals">'+totalRows+'</tbody>' : ''}</table>
  </article>`
}
