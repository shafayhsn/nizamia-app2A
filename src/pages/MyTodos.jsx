import { mayViewDailyTracker } from '../lib/dailySheetAccess'
import React, { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../lib/authContext'
import { trackedFetch } from '../lib/syncTracker'
import { can } from '../lib/permissions'
import { sections, cellKey, renderSheet, filledSheet, printSheet, autoModules, liveLabel, manualRows, completionKey, liveCompletionKey } from './dailySheet'
import './myTodos.css'

const isDesktop = typeof location !== 'undefined' && location.protocol === 'app2a:'

export default function MyTodos() {
  const { user } = useAuth()
  return user ? <DailySheet key={user.id} user={user} /> : null
}

const settingsKey = index => 'autofill-' + index + '-0'
const manualKeys = section => Array.from({ length: 100 }, (_, row) =>
  [...section.fields.map((_, column) => cellKey(section,row,column)), cellKey(section,row,99)]).flat()

async function fetchLive(ids, signal) {
  if (!ids) return {}
  const response = await fetch('/api/oms?action=dailySheetAuto&sections=' + encodeURIComponent(ids), { cache: 'no-store', signal })
  if (!response.ok) throw Error()
  return response.json()
}

function DailySheet({ user }) {
  const [saved, setSaved] = useState(null)
  const [cloudSaved,setCloudSaved] = useState(false)
  const [edits, setEdits] = useState({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [live, setLive] = useState({})
  const [completionHistory, setCompletionHistory] = useState({})
  const showAdminTrackers = user.role === 'admin'
  const values = { ...saved, ...edits }
  const enabled = saved ? sections.filter((section,index) =>
    mayViewDailyTracker(user.role,section.id) && Object.hasOwn(autoModules,section.id) && can(user,autoModules[section.id]) &&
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
  const calendarView = values['calendar-0-0'] || 'centered'
  const calendar = useMemo(() => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    renderSheet({}, null, '', undefined, showAdminTrackers, calendarView).replace('viewBox="0 0 595.3 841.9"', 'viewBox="11 647 573 152"')
  ), [calendarView,showAdminTrackers])
  const dirty = Object.keys(edits).length > 0

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const response = await fetch('/api/oms?action=personalDailySheet', { cache: 'no-store' })
        if (!response.ok) throw Error()
        const { data,synced } = await response.json()
        if (active) {
          setSaved(Object.fromEntries(data.map(row => [row.cell_key,row.cell_value])))
          setCloudSaved(Boolean(synced))
        }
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
      const response = await (isDesktop ? fetch : trackedFetch)('/api/oms?action=personalDailySheet', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'personalDailySheet', accountId: user.id, cells: rows }),
      })
      if (!response.ok) throw Error()
      if (isDesktop) setCloudSaved(Boolean((await response.json()).synced))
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
        fetch('/api/market-rates', { signal }).catch(error => { if (!isDesktop) throw error; return null }),
        fetchLive(blank ? '' : enabled,signal),
      ])
      let rates = null
      if (response?.ok) rates = await response.json()
      else if (isDesktop) {
        try { rates = JSON.parse(localStorage.getItem('app2a-market-quotes-v1') || 'null') } catch {}
      } else throw Error()
      const name = user.username || user.displayName || user.email || 'User'
      if (!blank && activeIds.some(id => !currentLive[id]?.rows)) {
        setError('Could not refresh every enabled tracker. Try again or switch the affected tracker to manual.')
        return
      }
      const liveRows = Object.fromEntries(Object.entries(currentLive).map(([id,result]) => [id,result.rows]))
      await printSheet(blank ? renderSheet({},rates,name,undefined,showAdminTrackers,calendarView) : filledSheet(values,liveRows,rates,name,showAdminTrackers,calendarView))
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

  function complete(section,key) {
    edit(key,'1')
    setCompletionHistory(current => ({ ...current, [section.id]: [...(current[section.id] || []),key] }))
  }

  function undo(section,key) {
    edit(key,'')
    setCompletionHistory(current => ({ ...current, [section.id]: (current[section.id] || []).filter(item => item !== key) }))
  }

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
      <span role="status">{busy === 'save' ? 'Saving…' : saved && (dirty ? 'Unsaved changes' : isDesktop ? (cloudSaved ? 'Saved locally and synced' : 'Saved locally') : 'Saved')}</span>
      <label style={{display:'flex',justifyContent:'center',alignItems:'center',gap:8}}>
        Calendar view
        <select className="input" style={{width:'auto'}} value={calendarView} disabled={!saved || !!busy}
          onChange={event => edit('calendar-0-0',event.target.value)}>
          <option value="centered">Previous, current, next</option>
          <option value="upcoming">Current + next two months</option>
        </select>
      </label>
      <button className="btn btn-secondary" disabled={!!busy} onClick={() => print(true)}>Print Blank Sheet</button>
      <button className="btn btn-secondary" disabled={!saved || !!busy} onClick={() => print(false)}>Print Filled Sheet</button>
      <button className="btn btn-primary" disabled={!dirty || !!busy} onClick={save}>Save</button>
    </header>
    {error && <p role="alert">{error} {!saved && <button className="btn btn-secondary" onClick={() => { setError(''); setReload(value => value + 1) }}>Retry</button>}</p>}
    {!saved && !error && <p role="status">Loading your daily sheet…</p>}
    {saved && <div className="my-todos-grid">
      {sections.map((section,sectionIndex) => {
        if (!mayViewDailyTracker(user.role,section.id)) return null
        const auto = activeIds.includes(section.id)
        const available = Object.hasOwn(autoModules,section.id) && can(user,autoModules[section.id])
        const allRecords = live[section.id]?.rows || []
        const records = allRecords.filter(record => values[liveCompletionKey(record)] !== '1')
        const slots = manualRows(section,values)
        const completed = (auto ? allRecords.map(liveCompletionKey) : slots.map(row => completionKey(section,row)))
          .filter(key => values[key] === '1')
        const undoKey = (completionHistory[section.id] || []).findLast(key => completed.includes(key)) || completed.at(-1)
        const fields = section.fields.map((field,column) => ({ ...field,column })).filter(field => !auto || !field.checkbox)
        const empty = live[section.id]?.error || (live[section.id] ? 'No records' : 'Loading live records…')
        return <section key={section.id} className={'todo-section todo-' + section.id}>
          <table>
            <caption><span className="todo-caption">{section.title}
              {undoKey && <button className="btn btn-secondary btn-sm" type="button" disabled={busy === 'save'}
                aria-label={'Undo completion in ' + section.title} onClick={() => undo(section,undoKey)}>Undo</button>}
              {available && <label><input type="checkbox" checked={auto} disabled={!!busy}
                aria-label={'Auto-fill ' + section.title} onChange={event => toggle(section,sectionIndex,event.target.checked)} /> Auto-fill</label>}
            </span></caption>
            <thead><tr><th scope="col" className="todo-done" aria-label="Priority">★</th>
              {auto && <th scope="col" className="todo-done">Done</th>}
              {fields.map(field => <th key={field.column} scope="col" className={field.checkbox ? 'todo-done' : undefined}>
                {auto ? liveLabel(section,field) : field.label}
              </th>)}
            </tr></thead>
            <tbody>{auto ? (records.length ? records.map(record => <tr key={record.id} className={values[record.id] === '1' ? 'todo-priority' : ''}>
              <td>{priorityButton(record.id,'Priority for ' + record.cells.filter(Boolean).join(', '))}</td>
              <td><input type="checkbox" checked={false} disabled={busy === 'save'}
                aria-label={'Complete ' + record.cells.filter(Boolean).join(', ')} onChange={() => complete(section,liveCompletionKey(record))} /></td>
              {fields.map((field,index) => <td key={field.column}>
                {record.cells[field.column] || '—'}
                {index === fields.length - 1 && record.details.length > 0 && <details>
                  <summary>{section.id === 'sampling' ? 'SAM#s' : 'Details'}</summary>
                  <ul>{record.details.map((detail,i) => <li key={i}>{detail}</li>)}</ul>
                </details>}
              </td>)}
            </tr>) : <tr><td colSpan={fields.length + 2}>{completed.length && !records.length ? 'All current rows completed' : empty}</td></tr>)
              : slots.filter(index => values[completionKey(section,index)] !== '1').map(index => {
                const priority = cellKey(section,index,99)
                return <tr key={index} className={values[priority] === '1' ? 'todo-priority' : ''}>
                  <td>{priorityButton(priority,section.title + ', row ' + (index + 1) + ', priority')}</td>
                  {fields.map(field => {
                    const key = cellKey(section,index,field.column)
                    const value = values[key] ?? ''
                    const label = section.title + ', row ' + (index + 1) + ', ' + field.label
                    return <td key={key}>{field.checkbox
                      ? <input type="checkbox" aria-label={label} checked={false} disabled={busy === 'save' || !section.fields.some((item,column) => !item.checkbox && values[cellKey(section,index,column)]?.trim())} onChange={() => complete(section,key)} />
                      : <input type="text" aria-label={label} value={value} maxLength={120} disabled={busy === 'save'} onChange={event => edit(key,event.target.value)} />}</td>
                  })}
                </tr>
              })}</tbody>
          </table>
        </section>
      })}
    </div>}
    <section aria-label="Calendar preview">
      <img className="todo-calendar" alt={calendarView === 'upcoming' ? 'Calendar for this month and the next two months' : 'Calendar for the previous, current and next month'} src={calendar} />
    </section>
  </main>
}
