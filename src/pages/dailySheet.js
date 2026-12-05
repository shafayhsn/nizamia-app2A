import { dailySheetDate } from '../lib/dailySheetDate'
import { isAdminTracker } from '../lib/dailySheetAccess'
import { getISOWeek } from 'date-fns'
import template from './dailySheet.svg?raw'

const textField = (label, x, end) => ({ label, x, width: end - x })
const checkbox = x => ({ label: 'Done', x, checkbox: true })
const status = (x, end) => [checkbox(x), textField('Status', x + 12, end)]

export const sections = [
  { id: 'workleft', title: 'Work Priorities', y: 63.3, step: 18, rows: 11, fields: [checkbox(16.6), textField('Priority', 28, 201)] },
  { id: 'workright', title: 'Work Priorities (continued)', y: 63.3, step: 18, rows: 11, fields: [checkbox(209), textField('Priority', 220, 468)] },
  { id: 'personal', title: 'Personal', y: 63.3, step: 18, rows: 11, fields: [checkbox(476.5), textField('To-do', 488, 582)] },
  { id: 'expected', title: 'Expected Orders', y: 289, step: 18, rows: 8, fields: [
    { ...textField('Customer', 488, 582), pairedWith: 2, line: 1 },
    checkbox(476.5),
    { ...textField('Status', 488, 582), pairedWith: 0, line: 2 },
  ] },
  { id: 'current', title: 'Current Orders', y: 289, step: 18, rows: 8, fields: [
    textField('Customer', 16.5, 135),
    textField('Batch / Style Nr', 144.8, 310),
    textField('PO# / # of POs', 316.3, 354),
    { ...textField('Delivery Date', 398.8, 468), pairedWith: 5, line: 1, date: true },
    { ...checkbox(0), print: false },
    { ...textField('Status', 398.8, 468), pairedWith: 3, line: 2 },
    textField('Quantity', 361.8, 391),
  ] },
  { id: 'containers', title: 'Container Tracker', y: 461.1, step: 19.15, rows: 5, fields: [textField('Container #', 16.5, 135), ...status(143, 201)] },
  { id: 'payments', title: 'Payment Tracker', y: 575.8, step: 19.05, rows: 4, fields: [textField('Payment', 16.5, 135), ...status(143, 201)] },
  { id: 'sampling', title: 'Sampling Tracker', y: 461.6, step: 19.04, rows: 10, fields: [textField('Customer', 208.5, 311), textField('# of Styles', 316, 354), textField('SAM#', 360, 392), ...status(399, 468)] },
  { id: 'costings', title: 'Pending Costings', y: 461.1, step: 19.15, rows: 5, fields: [checkbox(476.5), textField('Customer / Batch', 488, 582)] },
  { id: 'parcels', title: 'Parcels Tracker', y: 575.8, step: 19.05, rows: 4, fields: [checkbox(476.5), textField('Parcel', 488, 582)] },
]
export const autoModules = { parcels: 'parcels', containers: 'shipping', sampling: 'sampling', current: 'orders' }
export function liveLabel(section, field) {
  if (section.id === 'sampling' && field.label === 'SAM#') return 'Samples'
  if (section.id === 'sampling' && field.label === 'Status') return 'Sample Type'
  if (section.id === 'parcels' && field.label === 'Parcel') return 'Parcel / Status'
  return field.label
}

export const cellKey = (section, row, column) => [section.id, row, column].join('-')

const escapeText = value => String(value).replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char])
const text = (value, x, y, size, { bold = false, centered = false, color = '#111' } = {}) =>
  '<text x="' + x + '" y="' + y + '" font-family="Arial, sans-serif" font-size="' + size + '" fill="' + color + '"' +
  (bold ? ' font-weight="700"' : '') + (centered ? ' text-anchor="middle"' : '') + '>' + escapeText(value) + '</text>'

const dayFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const monthFormat = new Intl.DateTimeFormat('en', { month: 'long' })
function calendar(left, first) {
  const start = new Date(first)
  start.setDate(1 - (first.getDay() + 6) % 7)
  let output = text(monthFormat.format(first), left + 84, 665.3, 13.5, { bold: true, centered: true })
  for (let week = 0; week < 6; week++) {
    const monday = new Date(start)
    monday.setDate(start.getDate() + week * 7)
    const y = 699 + week * 18.24
    if (week > 0 && monday.getMonth() !== first.getMonth()) break
    output += text(getISOWeek(monday), left + 2, y - 4.5, 6.75)
    for (let index = 0; index < 7; index++) {
      const date = new Date(monday)
      date.setDate(monday.getDate() + index)
      output += text(date.getDate(), left + 28 + index * 22.9, y, 12.75, {
        bold: true, centered: true, color: date.getMonth() === first.getMonth() ? '#111' : '#b5b5b5',
      })
    }
  }
  return output
}

export const completionKey = (section,row) => cellKey(section,row,section.fields.findIndex(field => field.checkbox))
export const liveCompletionKey = record => record.id.replace(/^star-/,'done-')
export function manualRows(section,values) {
  let completed = 0
  let lastUsed = 0
  for (let row = 0; row < 100; row++) {
    if (values[completionKey(section,row)] === '1') completed++
    if (values[cellKey(section,row,99)] || section.fields.some((_,column) => values[cellKey(section,row,column)])) lastUsed = row + 1
  }
  return Array.from({ length: Math.min(100,Math.max(lastUsed,section.rows + completed)) },(_,row) => row)
}

export function renderSheet(cells, market, username, now = new Date(), showAdminTrackers = true, calendarView = 'centered') {
  const parts = Object.fromEntries(dayFormat.formatToParts(now).map(({ type, value }) => [type, value]))
  const month = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(parts.month)
  const upcoming = calendarView === 'upcoming'
  let overlay = (upcoming ? [0, 1, 2] : [-1, 0, 1]).map((offset, index) =>
    calendar([16.5, 208, 399][index], new Date(Number(parts.year), month + offset, 1))).join('')
  const quotes = [market?.fx?.USD, market?.fx?.EUR, market?.fx?.GBP, market?.cotton]
  overlay += quotes.map((quote, index) => text(Number.isFinite(quote?.value) ? quote.value.toFixed(2) : '—',
    [40.25, 127.18, 212.61, 284.88][index], 822.9, 9.37, { bold: true })).join('')
  overlay += text('Printed on: ' + parts.day + '-' + parts.month + '-' + parts.year.slice(-2) + ' | ' + parts.hour + ':' + parts.minute, 397.8, 812.1, 9.37)
  overlay += text('User: ' + username.slice(0, 30), 397.8, 823.8, 9.37)
  const measure = document.createElement('canvas').getContext('2d')
  if (measure) measure.font = '8.5px Arial'
  for (const section of sections) {
    if (!showAdminTrackers && isAdminTracker(section.id)) continue
    for (let row = 0; row < section.rows; row++) {
      for (const [column, field] of section.fields.entries()) {
        let value = cells[cellKey(section, row, column)]
        if (!value || field.print === false) continue
        if (field.date) value = dailySheetDate(value)
        const y = section.y + row * section.step
        if (field.checkbox) {
          overlay += '<path d="M ' + (field.x + 1.5) + ' ' + (y + 4.5) + ' l 2 2 l 3.5 -4" fill="none" stroke="#111" stroke-width="1.1"/>'
        } else {
          const bold = cells[cellKey(section, row, 99)] === '1'
          const twoLines = field.pairedWith != null && cells[cellKey(section,row,field.pairedWith)]
          const fontSize = twoLines ? 7 : 8.5
          const baseline = twoLines ? (field.line === 1 ? 3 : 11) : 7.5
          if (measure) measure.font = (bold ? 'bold ' : '') + fontSize + 'px Arial'
          if (measure && measure.measureText(value).width > field.width) {
            while (value.length && measure.measureText(value + '…').width > field.width) value = value.slice(0, -1)
            value += '…'
          }
          overlay += text(value, field.x, y + baseline, fontSize, { bold })
        }
      }
    }
  }
  let background = showAdminTrackers ? template : template.replace(/<g id="(?:AdminTrackers|AdminTrackerPaymentBand)">[\s\S]*?<\/g>/g,'')
  if (upcoming) background = background.replace('>Next Month</text>','>In Two Months</text>')
    .replace('>Current Month</text>','>Next Month</text>')
    .replace('>Previous Month</text>','>Current Month</text>')
  return background.replace('</svg>', overlay + '</svg>')
}

export function filledSheet(cells, live, rates, username, showAdminTrackers = true, calendarView = 'centered') {
  const front = { ...cells }
  let continuation = ''
  for (const section of sections) {
    if (!showAdminTrackers && isAdminTracker(section.id)) continue
    const automatic = Boolean(live[section.id])
    const records = automatic ? live[section.id].filter(record => cells[liveCompletionKey(record)] !== '1') :
      manualRows(section,cells).filter(row => cells[completionKey(section,row)] !== '1')
        .map(row => ({ id:cellKey(section,row,99), cells:section.fields.map((_,column) => cells[cellKey(section,row,column)] || '') }))
        .filter(record => record.cells.some(Boolean))
    for (let index = 0; index < section.rows; index++) {
      const record = records[index]
      section.fields.forEach((field, column) => { front[cellKey(section,index,column)] = record?.cells[column] || '' })
      front[cellKey(section,index,99)] = cells[record?.id] || ''
    }
    const overflow = records.slice(section.rows)
    if (!overflow.length) continue
    const headings = section.fields.filter(field => !field.checkbox)
      .map(field => '<th>' + escapeText(automatic ? liveLabel(section,field) : field.label) + '</th>').join('')
    const body = overflow.map(row => '<tr' + (cells[row.id] === '1' ? ' class="priority"' : '') + '>' +
      row.cells.map((value,index) => section.fields[index].checkbox ? '' : '<td>' + escapeText(section.fields[index].date ? dailySheetDate(value) : value) + '</td>').join('') + '</tr>').join('')
    continuation += '<h2>' + escapeText(section.title) + ' (continued)</h2><table><thead><tr>' +
      headings + '</tr></thead><tbody>' + body + '</tbody></table>'
  }
  let sheet = renderSheet(front,rates,username,undefined,showAdminTrackers,calendarView)
  if (live.sampling) sheet = sheet.replace('>SAM#</text>', '>SAMPLES</text>')
    .replace('398.9922 450.0176)" class="st2 st7 st12">STATUS</text>', '398.9922 450.0176)" class="st2 st7 st12">SAMPLE TYPE</text>')
  return sheet + (continuation ? '<section class="continuation">' + continuation + '</section>' : '')
}

export async function printSheet(svg) {
  const html = '<html><head><title>NZOS Daily Sheet</title><style>@page{size:A4;margin:0}body{margin:0}svg{display:block;width:210mm;height:297mm}.continuation{break-before:page;padding:12mm;font:11pt Arial}.continuation table{width:100%;border-collapse:collapse}.continuation th,.continuation td{border:1px solid #aaa;padding:5px;text-align:left;overflow-wrap:anywhere}.continuation tr{break-inside:avoid}.continuation h2{break-after:avoid;font-size:13pt}.priority{font-weight:bold}</style></head><body>' + svg + '</body></html>'
  if (location.protocol === 'app2a:') {
    const response = await fetch('/api/oms?action=printDailySheet', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ html }),
    })
    if (!response.ok) throw Error('Could not print daily sheet')
    return
  }
  const frame = document.createElement('iframe')
  frame.title = 'Daily sheet print document'
  frame.style.cssText = 'position:fixed;width:1px;height:1px;border:0;bottom:0;right:0'
  document.body.append(frame)
  const doc = frame.contentDocument
  doc.open()
  doc.write('<!doctype html>' + html)
  doc.close()
  const target = frame.contentWindow
  target.addEventListener('afterprint', () => frame.remove(), { once: true })
  target.focus()
  target.print()
}

