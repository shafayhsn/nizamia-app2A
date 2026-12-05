import React, { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../lib/authContext'
import { sections, cellKey, renderSheet, printSheet } from './dailySheet'
import './myTodos.css'

export default function MyTodos() {
  const { user } = useAuth()
  return user ? <DailySheet key={user.id} user={user} /> : null
}

function DailySheet({ user }) {
  const [saved, setSaved] = useState(null)
  const [edits, setEdits] = useState({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const calendar = useMemo(() => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    renderSheet({}, null, '').replace('viewBox="0 0 595.3 841.9"', 'viewBox="11 647 573 152"')
  ), [])
  const dirty = Object.keys(edits).length > 0

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const response = await fetch('/api/oms?action=personalDailySheet', { cache: 'no-store' })
        if (!response.ok) throw Error()
        const { data } = await response.json()
        if (active) setSaved(Object.fromEntries(data.map(row => [row.cell_key, row.cell_value])))
      } catch {
        if (active) setError('Could not load your daily sheet.')
      }
    }
    load()
    return () => { active = false }
  }, [reload])

  useEffect(() => {
    if (!dirty) return
    const warn = event => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  async function save() {
    setBusy('save')
    setError('')
    try {
      const rows = Object.entries(edits).map(([cell_key, cell_value]) => ({ cell_key, cell_value }))
      const response = await fetch('/api/oms', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'personalDailySheet', accountId: user.id, cells: rows }),
      })
      if (!response.ok) throw Error()
      setSaved({ ...saved, ...edits })
      setEdits({})
    } catch {
      setError('Could not save your changes. Try Save again.')
    } finally {
      setBusy('')
    }
  }

  async function print(blank) {
    setBusy('print')
    setError('')
    try {
      const response = await fetch('/api/market-rates', { signal: AbortSignal.timeout(12000) })
      if (!response.ok) throw Error()
      const rates = await response.json()
      const name = user.username || user.displayName || user.email || 'User'
      printSheet(renderSheet(blank ? {} : { ...saved, ...edits }, rates, name))
    } catch {
      setError('Could not prepare the print sheet. Try printing again.')
    } finally {
      setBusy('')
    }
  }

  function edit(key, value) {
    setEdits(current => {
      const next = { ...current }
      if (value === (saved[key] || '')) delete next[key]
      else next[key] = value
      return next
    })
  }

  return <main className="my-todos">
    <header className="my-todos-toolbar">
      <h1>My To-Dos</h1>
      <span role="status">{busy === 'save' ? 'Saving…' : saved && (dirty ? 'Unsaved changes' : 'Saved')}</span>
      <button className="btn btn-secondary" disabled={!!busy} onClick={() => print(true)}>Print Blank Sheet</button>
      <button className="btn btn-secondary" disabled={!saved || !!busy} onClick={() => print(false)}>Print Filled Sheet</button>
      <button className="btn btn-primary" disabled={!dirty || !!busy} onClick={save}>Save</button>
    </header>
    {error && <p role="alert">{error} {!saved && <button className="btn btn-secondary" onClick={() => { setError(''); setReload(value => value + 1) }}>Retry</button>}</p>}
    {!saved && !error && <p role="status">Loading your daily sheet…</p>}
    {saved && <div className="my-todos-grid">
      {sections.map(section => <section key={section.id} className={'todo-section todo-' + section.id}>
        <table>
          <caption>{section.title}</caption>
          <thead><tr>{section.fields.map(({ label }) => <th key={label} scope="col" className={label === 'Done' ? 'todo-done' : undefined}>{label}</th>)}</tr></thead>
          <tbody>{Array.from({ length: section.rows }, (_, index) => <tr key={index}>
            {section.fields.map((field, column) => {
              const key = cellKey(section, index, column)
              const value = edits[key] ?? saved[key] ?? ''
              const label = section.title + ', row ' + (index + 1) + ', ' + field.label
              return <td key={key}>{field.checkbox
                ? <input type="checkbox" aria-label={label} checked={value === '1'} disabled={busy === 'save'} onChange={event => edit(key, event.target.checked ? '1' : '')} />
                : <input type="text" aria-label={label} value={value} maxLength={120} disabled={busy === 'save'} onChange={event => edit(key, event.target.value)} />}</td>
            })}
          </tr>)}</tbody>
        </table>
      </section>)}
    </div>}
    <img className="todo-calendar" alt="Calendar for the previous, current and next month" src={calendar} />
  </main>
}
