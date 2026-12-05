import { dailySheetDate } from '../src/lib/dailySheetDate.js'
import { mayViewDailyTracker } from '../src/lib/dailySheetAccess.js'
import { createHash } from 'node:crypto'
import { splitShippingNotes } from '../src/lib/shippingNotes.js'

const modules = { parcels: 'parcels', containers: 'shipping', sampling: 'sampling', current: 'orders' }
const clean = value => String(value ?? '').trim()
const token = value => clean(value).toLowerCase()
const compare = (a,b) => a.localeCompare(b, undefined, { numeric: true })
const unique = values => [...new Set(values.map(clean).filter(Boolean))].sort(compare)
const liveRow = (section, identity, cells, details = []) => ({
  id: 'star-' + createHash('sha256').update(JSON.stringify([section, identity])).digest('hex').slice(0, 24),
  cells, details,
})

async function rows(db, table, columns, order = 'id') {
  const records = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await db.from(table).select(columns).order(order).range(offset, offset + 499)
    if (error) throw error
    records.push(...data)
    if (data.length < 500) return records
  }
}

const shipmentMeta = row => splitShippingNotes(row.notes).meta || {}
const shipmentStatus = row => shipmentMeta(row).display_status || row.status

export function parcelRows(records) {
  return records.filter(row => !row.delivered_at && token(row.status) !== 'delivered')
    .sort((a,b) => compare(b.id,a.id))
    .map(row => liveRow('parcels', row.id, ['', [row.id, row.status].filter(Boolean).join(' · ')]))
}

export function containerRows(records) {
  const groups = new Map()
  for (const row of records) {
    const status = shipmentStatus(row)
    const container = clean(row.container_no || shipmentMeta(row).container_no)
    if (!container || token(status) === 'delivered') continue
    const key = token(container)
    if (!groups.has(key)) groups.set(key, { container, statuses: [], shipments: [] })
    const group = groups.get(key)
    group.statuses.push(status)
    group.shipments.push(row.shipment_no)
  }
  return [...groups.entries()].sort(([a],[b]) => compare(a,b)).map(([key, group]) =>
    liveRow('containers', key, [group.container, '', unique(group.statuses).join(' / ')], unique(group.shipments)))
}

export function samplingRows(samples, orders) {
  const byId = new Map(orders.map(order => [order.id, order]))
  const groups = new Map()
  for (const sample of samples) {
    const order = byId.get(sample.order_id)
    const customer = clean(order?.buyer_name) || 'Unknown customer'
    const type = clean(sample.sample_type) || 'Sample'
    const key = JSON.stringify([token(customer), token(type)])
    if (!groups.has(key)) groups.set(key, { customer, type, samples: [], styles: new Set() })
    const group = groups.get(key)
    const version = clean(sample.version_label)
    const number = clean(sample.sample_number) || sample.id
    const reference = version && !number.toUpperCase().endsWith('-' + version.toUpperCase()) ? number + ' (' + version + ')' : number
    group.samples.push(reference)
    if (order?.style_number) group.styles.add(token(order.style_number))
  }
  return [...groups.entries()].sort(([,a],[,b]) => compare(a.customer,b.customer) || compare(a.type,b.type)).map(([key, group]) =>
    liveRow('sampling', key, [group.customer, String(group.styles.size), String(group.samples.length), '', group.type], group.samples.sort(compare)))
}

function logisticsTotals(lines, key) {
  const result = new Map()
  for (const line of lines) {
    if (!line.order_id || /^(draft|cancelled|canceled)$/i.test(shipmentStatus(line.parent))) continue
    result.set(line.order_id, (result.get(line.order_id) || 0) + (Number(line[key]) || 0))
  }
  return result
}

export function currentOrderRows(orders, memberships, batches, shipments, bookings) {
  const batchById = new Map(batches.map(batch => [batch.id,batch.name]))
  const batchByOrder = new Map(memberships.map(row => [row.order_id,row.batch_id]))
  const shipped = logisticsTotals(shipments,'shipped_qty')
  const booked = logisticsTotals(bookings,'qty')
  const short = logisticsTotals(bookings,'short_qty')
  const groups = new Map()
  for (const order of orders) {
    const stored = token(order.status)
    if (['draft','cancelled','canceled','shipped'].includes(stored)) continue
    const delivered = Math.max(0,shipped.get(order.id) || 0)
    const shortage = Math.max(0,short.get(order.id) || 0)
    const remaining = Number(order.total_qty) - delivered - shortage
    if (!(remaining > 0)) continue
    const bookedBalance = Math.min(remaining,Math.max(0,(booked.get(order.id) || 0) - delivered - shortage))
    const weights = order.status_manual_override && order.status
      ? [[order.status,remaining]]
      : [['Active',remaining - bookedBalance],['Booked',bookedBalance]]
    const batchId = batchByOrder.get(order.id)
    const customer = clean(order.buyer_name) || 'Unknown customer'
    const style = clean(order.style_number)
    const key = JSON.stringify([token(customer), batchId ? 'batch' : 'style', batchId || token(style) || order.id])
    if (!groups.has(key)) groups.set(key,{ customer, batch: batchById.get(batchId), style, orders: [] })
    groups.get(key).orders.push({ ...order, remaining, weights })
  }
  return [...groups.entries()].map(([key, group]) => {
    const pos = unique(group.orders.map(order => order.po_number))
    const dates = unique(group.orders.map(order => order.ship_date))
    const label = group.batch || (group.orders.length > 1 && pos.length > 1 ? 'Batch · ' + group.style : group.style)
    const totals = new Map()
    let quantity = 0
    for (const order of group.orders) {
      quantity += order.remaining
      for (const [status,weight] of order.weights) totals.set(status,(totals.get(status) || 0) + weight)
    }
    const status = [...totals].sort(([a,qtyA],[b,qtyB]) => qtyB - qtyA || compare(a,b))[0][0]
    return liveRow('current',key,[group.customer,label,pos.length > 1 ? pos.length + ' POs' : pos[0] || '',
      dates[0] || '', '', status, quantity.toLocaleString('en-US')],
      unique(group.orders.map(order => [order.style_number, order.po_number && 'PO ' + order.po_number,
        dailySheetDate(order.ship_date), order.remaining.toLocaleString('en-US') + ' pcs open'].filter(Boolean).join(' · '))))
  }).sort((a,b) => compare(a.cells[3] || '9999', b.cells[3] || '9999') || compare(a.cells[0],b.cells[0]))
}

const load = {
  parcels: async db => parcelRows(await rows(db,'parcels','id,status,delivered_at')),
  containers: async db => containerRows(await rows(db,'shipments','id,shipment_no,container_no,status,notes')),
  sampling: async db => samplingRows(...await Promise.all([
    rows(db,'samples','id,sample_number,sample_type,version_label,order_id'),
    rows(db,'orders','id,buyer_name,style_number'),
  ])),
  current: async db => currentOrderRows(...await Promise.all([
    rows(db,'orders','id,buyer_name,style_number,po_number,ship_date,status,status_manual_override,total_qty'),
    rows(db,'production_batch_orders','order_id,batch_id','order_id'),
    rows(db,'production_batches','id,name'),
    rows(db,'shipment_lines','id,order_id,shipped_qty,parent:shipments!inner(status,notes)'),
    rows(db,'shipping_booking_lines','id,order_id,qty,short_qty,parent:shipping_bookings!inner(status,notes)'),
  ])),
}

export async function dailySheetAuto(req,res,db,user,hasGrant) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const ids = [...new Set(String(req.query.sections || '').split(','))]
  if (ids.some(id => !Object.hasOwn(modules,id))) return res.status(400).json({ error: 'Unknown tracker' })
  const results = await Promise.all(ids.map(async id => {
    if (!mayViewDailyTracker(user.role,id) || !await hasGrant(modules[id],'view')) return [id,{ error: 'Permission required for this tracker' }]
    try { return [id,{ rows: await load[id](db) }] }
    catch { return [id,{ error: 'Could not refresh this tracker' }] }
  }))
  return res.json(Object.fromEntries(results))
}
