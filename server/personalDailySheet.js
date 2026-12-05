import { isAdminDailySheetCell } from '../src/lib/dailySheetAccess.js'

const table = 'personal_daily_sheet_cells'

export async function personalDailySheet(req, res, db, user) {
  if (req.method === 'GET') {
    const cells = []
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await db.from(table).select('cell_key,cell_value').eq('user_id', user.id)
        .order('cell_key').range(offset,offset + 499)
      if (error) return res.status(503).json({ error: 'Could not load your daily sheet' })
      cells.push(...data)
      if (data.length < 500) return res.json({ data: user.role === 'admin' ? cells : cells.filter(row => !isAdminDailySheetCell(row.cell_key)) })
    }
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (req.body?.accountId !== user.id) return res.status(409).json({ error: 'Your sign-in changed. Reopen My To-Dos.' })

  const cells = req.body?.cells
  if (!Array.isArray(cells) || cells.length < 1 || cells.length > 1000 ||
      cells.some(cell => !cell || typeof cell.cell_key !== 'string' ||
        !/^(?:[a-z]+-[0-9]{1,2}-[0-9]{1,2}|(?:star|done)-[a-f0-9]{24})$/.test(cell.cell_key) ||
        typeof cell.cell_value !== 'string' || cell.cell_value.length > 120) ||
      new Set(cells.map(cell => cell.cell_key)).size !== cells.length) {
    return res.status(400).json({ error: 'Invalid daily sheet cells' })
  }

  if (user.role !== 'admin' && cells.some(cell => isAdminDailySheetCell(cell.cell_key))) {
    return res.status(403).json({ error: 'Administrator access required for these trackers' })
  }
  const rows = cells.map(({ cell_key, cell_value }) => ({ user_id: user.id, cell_key, cell_value }))
  const { error } = await db.from(table).upsert(rows, { onConflict: 'user_id,cell_key' })
  return error ? res.status(503).json({ error: 'Could not save your daily sheet' }) : res.json({ ok: true })
}
