const table = 'personal_daily_sheet_cells'

export async function personalDailySheet(req, res, db, user) {
  if (req.method === 'GET') {
    const { data, error } = await db.from(table).select('cell_key,cell_value').eq('user_id', user.id)
    return error ? res.status(503).json({ error: 'Could not load your daily sheet' }) : res.json({ data })
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (req.body?.accountId !== user.id) return res.status(409).json({ error: 'Your sign-in changed. Reopen My To-Dos.' })

  const cells = req.body?.cells
  if (!Array.isArray(cells) || cells.length < 1 || cells.length > 250 ||
      cells.some(cell => !cell || typeof cell.cell_key !== 'string' ||
        !/^[a-z]+-[0-9]{1,2}-[0-9]{1,2}$/.test(cell.cell_key) ||
        typeof cell.cell_value !== 'string' || cell.cell_value.length > 120) ||
      new Set(cells.map(cell => cell.cell_key)).size !== cells.length) {
    return res.status(400).json({ error: 'Invalid daily sheet cells' })
  }

  const rows = cells.map(({ cell_key, cell_value }) => ({ user_id: user.id, cell_key, cell_value }))
  const { error } = await db.from(table).upsert(rows, { onConflict: 'user_id,cell_key' })
  return error ? res.status(503).json({ error: 'Could not save your daily sheet' }) : res.json({ ok: true })
}
