import React, { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../lib/authContext'
import { can } from '../lib/permissions'
import { sections, cellKey, renderSheet, filledSheet, printSheet, autoModules, liveLabel } from './dailySheet'
import './myTodos.css'

export default function MyTodos() {
  const { user } = useAuth()
  return user ? <DailySheet key={user.id} user={user} /> : null
}

const settingsKey = index => 'autofill-' + index + '-0'
const manualKeys = section => Array.from({ length: section.rows }, (_, row) =>
  [...section.fields.map((_, column) => cellKey(section,row,column)), cellKey(section,row,99)]).flat()

async function fetchLive(ids, signal) {
  if (!ids) return {}
  const response = await fetch('/api/oms?action=dailySheetAuto&sections=' + encodeURIComponent(ids), { cache: 'no-store', signal })
  if (!response.ok) throw Error()
  return response.json()
}

function DailySheet({ user }) {
  const [saved, setSaved] = useState(null)
  const [edits, setEdits] = useState({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [live, setLive] = useState({})
  const values = { ...saved, ...edits }
  const enabled = saved ? sections.filter((section,index) =>
    Object.hasOwn(autoModules,section.id) && can(user,autoModules[section.id]) &&
    (values[settingsKey(index)] === '1' || (values[settingsKey(index)] == null && !manualKeys(section).some(key => values[key]))))
    .map(section => section.id).join(',') : ''
  const activeIds = enabled ? enabled.split(',') : []

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    let pending = false
    async function refresh() {
      if (pending) return
      pending = true
      try {
        const data = await fetchLive(enabled,controller.signal)
        if (!controller.signal.aborted) setLive(current => ({ ...current, ...data }))
      } catch {
        if (!controller.signal.aborted) setLive(current => ({ ...current, ...Object.fromEntries(
          enabled.split(',').map(id => [id,{ error: 'Could not refresh this tracker' }])
        ) }))
      } finally {
        pending = false
      }
    }
    refresh()
    window.addEventListener('focus',refresh)
    const interval = setInterval(refresh,60000)
    return () => {
      controller.abort()
      window.removeEventListener('focus',refresh)
      clearInterval(interval)
    }
  }, [enabled])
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
      const signal = AbortSignal.timeout(12000)
      const [response, currentLive] = await Promise.all([
        fetch('/api/market-rates', { signal }),
        fetchLive(blank ? '' : enabled,signal),
      ])
      if (!response.ok) throw Error()
      const rates = await response.json()
      const name = user.username || user.displayName || user.email || 'User'
      if (!blank && activeIds.some(id => !currentLive[id]?.rows)) {
        setError('Could not refresh every enabled tracker. Try again or switch the affected tracker to manual.')
        return
      }
      const liveRows = Object.fromEntries(Object.entries(currentLive).map(([id,result]) => [id,result.rows]))
      printSheet(blank ? renderSheet({},rates,name) : filledSheet(values,liveRows,rates,name))
    } catch {
      setError('Could not prepare the print sheet. Try printing again.')
    } finally {
      setBusy('')
    }
  }

  function editCells(changes) {
    setEdits(current => {
      const next = { ...current }
      for (const [key,value] of Object.entries(changes)) {
        if (value === (saved[key] ?? '')) delete next[key]
        else next[key] = value
      }
      return next
    })
  }

  function edit(key,value) { editCells({ [key]: value }) }

  function toggle(section,index,on) {
    const keys = manualKeys(section)
    if (on && keys.some(key => values[key]) &&
        !window.confirm('Replace the manual entries and priorities in ' + section.title + ' with live records?')) return
    if (on) {
      editCells({ ...Object.fromEntries(keys.map(key => [key,''])), [settingsKey(index)]: '1' })
    } else {
      edit(settingsKey(index),'0')
    }
  }

  function priorityButton(key,label) {
    const starred = values[key] === '1'
    return <button className="todo-star" type="button" aria-label={label}
      aria-pressed={starred} title={starred ? 'Remove priority' : 'Mark as priority'}
      disabled={busy === 'save'} onClick={() => edit(key,starred ? '' : '1')}>{starred ? '★' : '☆'}</button>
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
      {sections.map((section,sectionIndex) => {
        const auto = activeIds.includes(section.id)
        const available = Object.hasOwn(autoModules,section.id) && can(user,autoModules[section.id])
        const records = live[section.id]?.rows || []
        const fields = section.fields.map((field,column) => ({ ...field,column })).filter(field => !auto || !field.checkbox)
        const empty = live[section.id]?.error || (live[section.id] ? 'No records' : 'Loading live records…')
        return <section key={section.id} className={'todo-section todo-' + section.id}>
          <table>
            <caption><span className="todo-caption">{section.title}
              {available && <label><input type="checkbox" checked={auto} disabled={!!busy}
                aria-label={'Auto-fill ' + section.title} onChange={event => toggle(section,sectionIndex,event.target.checked)} /> Auto-fill</label>}
            </span></caption>
            <thead><tr><th scope="col" className="todo-done" aria-label="Priority">★</th>
              {fields.map(field => <th key={field.column} scope="col" className={field.checkbox ? 'todo-done' : undefined}>
                {auto ? liveLabel(section,field) : field.label}
              </th>)}
            </tr></thead>
            <tbody>{auto ? (records.length ? records.map(record => <tr key={record.id} className={values[record.id] === '1' ? 'todo-priority' : ''}>
              <td>{priorityButton(record.id,'Priority for ' + record.cells.filter(Boolean).join(', '))}</td>
              {fields.map((field,index) => <td key={field.column}>
                {record.cells[field.column] || '—'}
                {index === fields.length - 1 && record.details.length > 0 && <details>
                  <summary>{section.id === 'sampling' ? 'SAM#s' : 'Details'}</summary>
                  <ul>{record.details.map((detail,i) => <li key={i}>{detail}</li>)}</ul>
                </details>}
              </td>)}
            </tr>) : <tr><td colSpan={fields.length + 1}>{empty}</td></tr>)
              : Array.from({ length: section.rows }, (_, index) => {
                const priority = cellKey(section,index,99)
                return <tr key={index} className={values[priority] === '1' ? 'todo-priority' : ''}>
                  <td>{priorityButton(priority,section.title + ', row ' + (index + 1) + ', priority')}</td>
                  {fields.map(field => {
                    const key = cellKey(section,index,field.column)
                    const value = values[key] ?? ''
                    const label = section.title + ', row ' + (index + 1) + ', ' + field.label
                    return <td key={key}>{field.checkbox
                      ? <input type="checkbox" aria-label={label} checked={value === '1'} disabled={busy === 'save'} onChange={event => edit(key,event.target.checked ? '1' : '')} />
                      : <input type="text" aria-label={label} value={value} maxLength={120} disabled={busy === 'save'} onChange={event => edit(key,event.target.value)} />}</td>
                  })}
                </tr>
              })}</tbody>
          </table>
        </section>
      })}
    </div>}
    <img className="todo-calendar" alt="Calendar for the previous, current and next month" src={calendar} />
  </main>
}
