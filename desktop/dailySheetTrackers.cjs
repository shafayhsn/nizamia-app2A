'use strict'
const {parcelRows,containerRows,samplingRows,currentOrderRows} = require('./dailySheetAuto.bundle.cjs')
const {listCombinedRecords} = require('./standaloneRecords.cjs')
const modules = {parcels:'parcels',containers:'shipping',sampling:'sampling',current:'orders'}

async function localTrackers(directory,user,ids) {
  const {can} = await import('./permissions.mjs')
  const cache = new Map()
  function rows(table) {
    if (!cache.has(table)) cache.set(table,listCombinedRecords(directory,table))
    return cache.get(table)
  }

  const load = {
    parcels: async () => parcelRows(await rows('parcels')),
    containers: async () => containerRows(await rows('shipments')),
    sampling: async () => samplingRows(...await Promise.all([rows('samples'),rows('orders')])),
    current: async () => {
      const [orders,memberships,batches,shipments,lines,bookings,bookLines] = await Promise.all(
        ['orders','production_batch_orders','production_batches','shipments','shipment_lines','shipping_bookings','shipping_booking_lines'].map(rows))
      function attachChildren(children,parents,key) {
        const map = new Map(parents.map(parent => [parent.id,parent]))
        return children.filter(child => map.has(child[key])).map(child => ({...child,parent:map.get(child[key])}))
      }
      return currentOrderRows(orders,memberships,batches,attachChildren(lines,shipments,'shipment_id'),
        attachChildren(bookLines,bookings,'booking_id'))
    },
  }

  return Object.fromEntries(await Promise.all(ids.map(async id => {
    if (!Object.hasOwn(modules,id) || (id === 'containers' && user.role !== 'admin') || !can(user,modules[id],'view')) {
      return [id,{error:'Permission required for this tracker'}]
    }
    try { return [id,{rows:await load[id]()}] }
    catch { return [id,{error:'Could not read local tracker records'}] }
  })))
}
module.exports = {localTrackers}
