'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const initSqlJs = require('sql.js')

const keyPattern = /^(?:[a-z]+-[0-9]{1,2}-[0-9]{1,2}|(?:star|done)-[a-f0-9]{24})$/
const restricted = key => /^(containers|payments)-/.test(key) || key === 'autofill-5-0'
const valid = row => row && typeof row.cell_key === 'string' && keyPattern.test(row.cell_key) &&
  typeof row.cell_value === 'string' && row.cell_value.length <= 120
const visible = (user,key) => user.role === 'admin' || !restricted(key)

function createDailySheetStore(directory) {
  const wasm = require.resolve('sql.js/dist/sql-wasm.wasm').replace('app.asar' + path.sep,'app.asar.unpacked' + path.sep)
  let queue = Promise.resolve()
  const inFlight = new Map()

  function transaction(user,change,write = true) {
    const next = queue.then(async () => {
      fs.mkdirSync(directory,{recursive:true,mode:0o700})
      const file = path.join(directory,createHash('sha256').update(String(user.id)).digest('hex') + '.sqlite')
      const SQL = await initSqlJs({locateFile:() => wasm})
      const db = new SQL.Database(fs.existsSync(file) ? fs.readFileSync(file) : undefined)
      try {
        db.run('CREATE TABLE IF NOT EXISTS cells (key TEXT PRIMARY KEY, value TEXT NOT NULL, revision TEXT)')
        const result = change(db)
        if (write) {
          const temporary = file + '.' + randomUUID() + '.tmp'
          try {
            fs.writeFileSync(temporary,Buffer.from(db.export()),{flag:'wx',mode:0o600})
            fs.renameSync(temporary,file)
          } finally {
            if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
          }
        }
        return result
      } finally { db.close() }
    })
    queue = next.catch(() => {})
    return next
  }

  function read(user,pendingOnly = false) {
    return transaction(user,db => (db.exec('SELECT key,value,revision FROM cells' + (pendingOnly ? ' WHERE revision IS NOT NULL' : '') + ' ORDER BY key')[0]?.values || [])
      .filter(([key]) => visible(user,key)).map(([cell_key,cell_value,revision]) => ({cell_key,cell_value,revision})),false)
  }

  function save(user,cells) {
    if (!Array.isArray(cells) || !cells.length || cells.length > 1000 ||
        cells.some(row => !valid(row) || !visible(user,row.cell_key)) ||
        new Set(cells.map(row => row.cell_key)).size !== cells.length) throw Error('Invalid daily sheet cells')
    return transaction(user,db => {
      for (const row of cells) db.run('INSERT OR REPLACE INTO cells VALUES (?,?,?)',[row.cell_key,row.cell_value,randomUUID()])
    })
  }

  function sync(user,remote,isCurrent) {
    if (!remote || !isCurrent()) return Promise.resolve(false)
    const existing = inFlight.get(user.id)
    if (existing) return existing
    const running = (async () => {
      const pending = await read(user,true)
      for (let offset = 0; offset < pending.length; offset += 1000) {
        if (!isCurrent()) return false
        const batch = pending.slice(offset,offset + 1000)
        await remote({accountId:user.id,cells:batch.map(({cell_key,cell_value}) => ({cell_key,cell_value}))})
        if (!isCurrent()) return false
        await transaction(user,db => {
          for (const row of batch) db.run('UPDATE cells SET revision=NULL WHERE key=? AND revision=?',[row.cell_key,row.revision])
        })
      }
      if (!isCurrent()) return false
      const {data} = await remote()
      if (!Array.isArray(data) || data.some(row => !valid(row))) throw Error('Invalid cloud daily sheet')
      if (!isCurrent()) return false
      await transaction(user,db => {
        for (const row of data) {
          if (visible(user,row.cell_key)) db.run(
            'INSERT INTO cells VALUES (?,?,NULL) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE revision IS NULL',
            [row.cell_key,row.cell_value])
        }
      })
      return !(await read(user,true)).length
    })().catch(() => false).finally(() => {
      if (inFlight.get(user.id) === running) inFlight.delete(user.id)
    })
    inFlight.set(user.id,running)
    return running
  }

  return {read,save,sync}
}

module.exports = {createDailySheetStore}
