const escape = value => String(value ?? '—').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char])

export function shipmentInformationSheet(header, lines, username, formatDate) {
  const field = (label, ...values) => '<div><b>' + label + '</b>' +
    values.map(value => '<div>' + escape(value || '—') + '</div>').join('') + '</div>'
  const unique = key => [...new Set(lines.map(row => row[key]).filter(Boolean))].join(', ')
  const amount = (value, digits = 0) => Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: digits })
  const sum = key => lines.reduce((total, row) => total + Number(row[key] || 0), 0)
  const pageSize = 20
  const pageCount = Math.max(1, Math.ceil(lines.length / pageSize))
  const cols = ['#', 'Style Number', 'Store', 'PO #', 'Ref #', 'Quantity', 'Cartons', 'CBM']
  return Array.from({ length: pageCount }, (_, page) => {
    const last = page === pageCount - 1
    const body = lines.slice(page * pageSize, (page + 1) * pageSize).map((row, index) =>
      [page * pageSize + index + 1, row.style, row.store, row.po, row.ref, amount(row.qty), amount(row.cartons), amount(row.cbm, 3)])
    while (body.length < pageSize) body.push(Array(8).fill(''))
    return `<section class="page shipment-sheet">
      <div class="shipment-top"><span>Document Ref# ESINF-${escape(header.shipment_no || 'DRAFT')}</span><span>Printed ${escape(new Intl.DateTimeFormat('en-GB', {dateStyle:'short',timeStyle:'short',timeZone:'Asia/Karachi'}).format(new Date()))}</span><span>Username: ${escape(username || '—')}</span></div>
      <div class="shipment-heading"><b>NIZAMIA<br>APPARELS</b><h2>SHIPMENT INFORMATION SHEET</h2><strong>${escape(header.shipment_no || 'Draft')}</strong></div>
      <div class="shipment-info">
        ${field('Customer / Brand', unique('buyer') || header.buyer, ...(unique('brand') ? [unique('brand')] : []))}
        ${field('Container Number / Seal #', header.container_no, header.seal_no)}
        ${field('Booking ID / CRO', header.booking_ref || header.cro_lp_no)}
        ${field('ETD', formatDate(header.etd))}
        ${field('ETA', formatDate(header.eta))}
        ${field('Ex-Factory Date', formatDate(header.shipment_date))}
        ${field('GD #', header.gd_no)}
        ${field('HBL # / HAWB #', header.hbl_hawb_no)}
        ${field('F.I #', header.fi_no)}
        ${field('LC #', header.lc_no)}
        ${field('Gate Pass # / Delivery Challan #', header.gate_pass_no, header.delivery_challan_no)}
      </div>
      <table><colgroup>${[6,24,13,17,11,10,10,9].map(width => `<col style="width:${width}%">`).join('')}</colgroup>
      <thead><tr>${cols.map(col => '<th>' + col + '</th>').join('')}</tr></thead>
      <tbody>${body.map(row => '<tr>' + row.map(cell => '<td>' + escape(cell) + '</td>').join('') + '</tr>').join('')}</tbody>
      ${last ? `<tfoot><tr><th colspan="5">TOTAL</th><td>${amount(sum('qty'))}</td><td>${amount(sum('cartons'))}</td><td>${amount(sum('cbm'), 3)}</td></tr></tfoot>` : ''}
      </table>
      ${last ? '<div class="shipment-signatures"><b>MERCHANDISER</b><b>EXPORT MANAGER / GM</b><b>DIRECTOR / CEO</b></div>' : ''}
    </section>`
  }).join('') + `<style>
    .shipment-sheet { padding:9mm; font: 10pt Arial,sans-serif; }
    .shipment-top,.shipment-heading { display:flex; justify-content:space-between; align-items:center; gap:4mm; }
    .shipment-top { font-size:8pt; }
    .shipment-heading { margin-top:2mm; padding-bottom:2mm; border-bottom:2px solid; }
    .shipment-heading h2 { font-size:14pt; }
    .shipment-heading strong { font-size:16pt; }
    .shipment-info { display:grid; grid-template-columns:1.15fr 1.65fr 1.05fr 1fr 1fr .9fr; gap:3mm 2mm; margin:2mm 0 5mm; font-size:8.5pt; overflow-wrap:anywhere; }
    .shipment-info > div:nth-child(11) { grid-column:span 2; }
    .shipment-sheet table { width:100%; border-collapse:collapse; table-layout:fixed; font-size:8.5pt; }
    .shipment-sheet table tr > :is(th, td) {
      border: 1pt solid #000;
      padding: 1mm 2mm;
      height: 6mm;
      color: #000;
      font-size: 8.5pt;
      overflow-wrap: anywhere;
      text-align: left;
      vertical-align: middle;
    }
    .shipment-sheet th, .shipment-sheet tfoot td {
      background: #e5e5e5;
      font-weight: 700;
    }
    .shipment-sheet th {
      letter-spacing: normal;
      text-transform: none;
      white-space: normal;
    }
    .shipment-sheet table tr > :is(:first-child, :nth-last-child(-n+3)) { text-align:center; }
    .shipment-sheet table tfoot tr > th:first-child { text-align:left; }
    .shipment-signatures { display:grid; grid-template-columns:repeat(3,1fr); margin-top:auto; border:1px solid; }
    .shipment-signatures b { display:flex; height:25mm; justify-content:center; align-items:end; padding:2mm; font-size:8pt; }
    .shipment-signatures b+b { border-left:1px solid; }
  </style>`
}
