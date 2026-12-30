import React, { useState, useRef, useEffect } from 'react'
import { Bell, Cloud, CloudOff, RefreshCw, AlertCircle, ClipboardCheck, Check, ExternalLink, X, Calculator, CalendarDays, Package, FilePlus2, ListTodo, PlusCircle, Scissors, Ship, BarChart3, ShoppingCart, Users, Truck, BookOpen, Settings } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { subscribeSync, syncSnapshot, resetSyncError } from '../../lib/syncTracker'
import { useAuth } from '../../lib/authContext'
import { supabase } from '../../lib/supabase'
import { NotificationCenter, useDeadlineEvents } from '../ui/DeadlinesTracker'
import { dueWithin24h, overdueEvents } from '../../lib/deadlineEvents'
import QuickCalculator from '../ui/QuickCalculator'
import DesktopLocalStatus from './DesktopLocalStatus'
import {TimeConverter,CurrencyConverter} from './TopbarConverters'
import {SHORTCUT_CATALOG,DEFAULT_SHORTCUTS,TOPBAR_SHORTCUTS_KEY} from '../../lib/topbarShortcuts'
import {loadSetting} from '../../lib/settingsStore'
import {can} from '../../lib/permissions'

function useSyncStatus() {
  const [snapshot, setSnapshot] = useState(syncSnapshot)
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(()=>subscribeSync(setSnapshot),[])
  const status = !online ? 'offline' : snapshot.pending ? 'syncing' : snapshot.failed ? 'error' : snapshot.lastSaved ? 'synced' : 'online'
  useEffect(() => {
    const handleOnline  = () => setOnline(true)
    const handleOffline = () => setOnline(false)
    window.addEventListener('online',  handleOnline)
    window.addEventListener('offline', handleOffline)
    if (!navigator.onLine) setOnline(false)
    return () => {
      window.removeEventListener('online',  handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])
  return {status,snapshot}
}

const CITIES = [
  { label: 'Karachi',  tz: 'Asia/Karachi' },
  { label: 'London',   tz: 'Europe/London' },
  { label: 'New York', tz: 'America/New_York' },
  { label: 'Dubai',    tz: 'Asia/Dubai' },
]

function useClock() {
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])
  return now
}

function getWeekNumber(d) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7))
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  return Math.ceil((((date - yearStart) / 86400000) + 1) / 7)
}

// Cotton boll: same 1.8px stroke weight as the surrounding compact topbar icons.
function CottonBoll({size=15}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 19v3M12 19c-3-1-5-3-5-6M12 19c3-1 5-3 5-6"/>
    <path d="M7 14c-3.5.2-5-2.4-4-5 0-2 1.6-3.5 3.6-3.5C6 2.5 10 1.5 12 4c2-2.5 6-1.5 5.4 1.5 2 0 3.6 1.5 3.6 3.5 1 2.6-.5 5.2-4 5-1.1 2.6-3 3.5-5 2-2 1.5-3.9.6-5-2Z"/>
  </svg>
}
const MARKET_CACHE_KEY='app2a-market-quotes-v1'
function useMarketQuotes(){
  const [market,setMarket]=useState(()=>{try{return JSON.parse(localStorage.getItem(MARKET_CACHE_KEY)||'null')}catch{return null}})
  const [refreshToken,setRefreshToken]=useState(0)
  useEffect(()=>{
    let active=true
    const load=async()=>{
      try{
        const stored=JSON.parse(localStorage.getItem(MARKET_CACHE_KEY)||'null')
        if(refreshToken===0 && stored?.checkedAt && Date.now()-stored.checkedAt<30*60*1000){if(active)setMarket(stored);return}
        const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000)
        let response
        try{response=await fetch('/api/market-rates',{signal:controller.signal})}finally{clearTimeout(timeout)}
        if(!response.ok)throw Error('Quote service unavailable')
        const next=await response.json()
        const merged={fx:{...(stored?.fx||{}),...(next.fx||{})},cotton:next.cotton||stored?.cotton||null,checkedAt:Date.now()}
        if(!active)return
        localStorage.setItem(MARKET_CACHE_KEY,JSON.stringify(merged))
        if(active)setMarket(merged)
      }catch{/* Keep last verified values; never block the topbar. */}
    }
    load()
    const desktop=location.protocol==="app2a:"
    const reconnect=()=>setRefreshToken(v=>v+1)
    if(desktop)window.addEventListener("online",reconnect)
    const timer=setInterval(load,60*60*1000)
    return()=>{active=false;clearInterval(timer);if(desktop)window.removeEventListener("online",reconnect)}
  },[refreshToken])
  return {...market,refresh:()=>setRefreshToken(v=>v+1)}
}
const ICONS={ClipboardCheck,CalendarDays,Package,FilePlus2,ListTodo,PlusCircle,Scissors,Ship,BarChart3,ShoppingCart,Users,Truck,BookOpen,Settings}
export default function Topbar({onOpenDeadlines}) {
  const { user, userRole } = useAuth()
  const navigate = useNavigate()
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [tasksOpen, setTasksOpen] = useState(false)
  const [calculatorOpen,setCalculatorOpen]=useState(false)
  const [shortcutIds,setShortcutIds]=useState(DEFAULT_SHORTCUTS)
  useEffect(()=>{let live=true;const refresh=()=>loadSetting(TOPBAR_SHORTCUTS_KEY,DEFAULT_SHORTCUTS).then(v=>{if(live)setShortcutIds(Array.isArray(v)?v:DEFAULT_SHORTCUTS)});refresh();window.addEventListener('app2a-shortcuts-updated',refresh);return()=>{live=false;window.removeEventListener('app2a-shortcuts-updated',refresh)}},[])
  const openShortcut=(entry)=>{
    setNotificationsOpen(false);setTasksOpen(false);setCalculatorOpen(false)
    if(entry.id==='tasks'){setTasksOpen(true);return}
    if(entry.id==='calendar'){onOpenDeadlines?.();return}
    if(entry.type==='action'){
      navigate(entry.path)
      window.setTimeout(()=>{const match=(entry.buttonText||'').split('|');const buttons=[...document.querySelectorAll('main button')];const target=buttons.find(b=>!b.disabled&&match.some(x=>(b.textContent||'').trim().toLowerCase().includes(x)));if(target)target.click();else window.alert('Open this action from its page. A direct shortcut is not available for this screen yet.')},500)
      return
    }
    navigate(entry.path)
  }
  const [assignedTasks, setAssignedTasks] = useState([])
  const [taskReadIds, setTaskReadIds] = useState([])
  const [taskError, setTaskError] = useState('')
  const userId = user?.id ? String(user.id) : null
  const storageKey = userId ? `app2a_read_deadline_notifications_${userId}` : null
  const [readNotificationIds, setReadNotificationIds] = useState([])
  const [notificationView, setNotificationView] = useState('all')
  const { events } = useDeadlineEvents()
  const desktopNotifications = location.protocol === 'app2a:'
  const [desktopUpdate, setDesktopUpdate] = useState(null)
  const promptingUpdate = useRef(false)
  const availableUpdate = desktopUpdate?.userId === userId ? desktopUpdate.version : null
  useEffect(() => {
    if (!desktopNotifications || !userId) return
    let active = true
    let checking = false
    let checked = false
    async function check() {
      if (checking || checked || !navigator.onLine) return
      checking = true
      try {
        const response = await fetch('/api/offline/app-update', { cache:'no-store' })
        if (!response.ok) return
        const { available, retry } = await response.json()
        if (!active || retry) return
        checked = true
        setDesktopUpdate({ userId, version:available })
      } catch {
        // A release check is optional and independent of sign-in.
      } finally {
        checking = false
      }
    }
    check()
    window.addEventListener('online', check)
    return () => { active = false; window.removeEventListener('online', check) }
  }, [desktopNotifications, userId])

  async function openNotifications() {
    if (notificationsOpen || !availableUpdate) {
      setNotificationsOpen(open => !open)
      return
    }
    if (promptingUpdate.current) return
    promptingUpdate.current = true
    try {
      await fetch('/api/offline/app-update', { method:'POST' })
    } catch {
      // Deadline notifications remain available when the desktop prompt fails.
    } finally {
      promptingUpdate.current = false
      setNotificationsOpen(true)
    }
  }
  const readStoredIds = key => {
    try {
      const ids = JSON.parse(localStorage.getItem(key) || '[]')
      return Array.isArray(ids) ? ids : []
    } catch { return [] }
  }
  const storeIds = (key, ids) => {
    try { localStorage.setItem(key, JSON.stringify(ids)) } catch { /* In-memory read state still works. */ }
  }
  const syncDesktopNotifications = async key => {
    const pendingKey = key + ':pending'
    const pending = readStoredIds(pendingKey)
    let cloud = []
    for (let offset = 0; offset < Math.max(1, pending.length); offset += 500) {
      const sent = pending.slice(offset, offset + 500)
      const response = await fetch('/api/offline/notification-reads', { method:'POST',
        headers:{'Content-Type':'application/json'}, body:JSON.stringify({action:'notificationReads',userId,ids:sent}) })
      if (!response.ok) return null
      const {ids} = await response.json()
      cloud = ids
      const confirmed = new Set(sent)
      storeIds(pendingKey, readStoredIds(pendingKey).filter(id => !confirmed.has(id)))
    }
    return cloud
  }
  useEffect(() => {
    if (!storageKey) { setReadNotificationIds([]); return }
    let active = true
    setReadNotificationIds(readStoredIds(storageKey))
    const refresh = async () => {
      try {
        const cloud = desktopNotifications
          ? await syncDesktopNotifications(storageKey)
          : await supabase.from('notification_reads').select('event_id').eq('user_id', userId)
            .then(({data,error}) => error ? null : (data || []).map(row => row.event_id))
        if (!active || !cloud) return
        const ids = [...new Set([...readStoredIds(storageKey), ...cloud])]
        storeIds(storageKey, ids)
        setReadNotificationIds(prev => [...new Set([...prev, ...ids])])
      } catch { /* Reads remain available locally while disconnected. */ }
    }
    refresh()
    if (desktopNotifications) {
      window.addEventListener('online',refresh)
      window.addEventListener('focus',refresh)
      window.addEventListener('app2a-notification-reads-changed',refresh)
    }
    return () => {
      active = false
      window.removeEventListener('online',refresh)
      window.removeEventListener('focus',refresh)
      window.removeEventListener('app2a-notification-reads-changed',refresh)
    }
  }, [userId, storageKey, desktopNotifications])
  useEffect(() => {
    if (!userId) { setAssignedTasks([]); setTaskReadIds([]); return }
    let active = true
    const load = async () => {
      const [tasks, reads] = await Promise.all([
        supabase.from('app_tasks').select('id,title,status,due_date,priority,created_at').eq('assignee_id',userId).neq('status','Completed').order('due_date',{ascending:true}).limit(30),
        supabase.from('app_task_reads').select('task_id').eq('user_id',userId),
      ])
      if (!active) return
      if (tasks.error) { setTaskError('Tasks database setup required'); return }
      setTaskError('')
      setAssignedTasks(tasks.data || [])
      if (!reads.error) setTaskReadIds((reads.data || []).map(r=>r.task_id))
    }
    load()
    const refresh = () => { if(document.visibilityState==='visible') load() }
    window.addEventListener('focus',refresh)
    window.addEventListener('app2a-tasks-changed',refresh)
    const interval = setInterval(load,60000)
    return () => { active=false; clearInterval(interval); window.removeEventListener('focus',refresh); window.removeEventListener('app2a-tasks-changed',refresh) }
  },[userId])
  const markTaskRead = async (taskIds) => {
    if (!userId || !taskIds.length) return
    const fresh=taskIds.filter(id=>!taskReadIds.includes(id))
    if (!fresh.length) return
    const {error}=await supabase.from('app_task_reads').upsert(fresh.map(task_id=>({task_id,user_id:userId})),{onConflict:'task_id,user_id'})
    if (error) { setTaskError(error.message); return }
    setTaskReadIds(ids=>[...new Set([...ids,...fresh])])
  }
  const notificationRows = [...overdueEvents(events), ...dueWithin24h(events).filter(e => e.status !== 'overdue')]
  const notificationCount = notificationRows.filter(e => !readNotificationIds.includes(e.id)).length + (availableUpdate ? 1 : 0)
  const markNotificationsRead = (ids) => {
    if (!userId || !storageKey) return
    const fresh = ids.filter(id => id && !readNotificationIds.includes(id))
    if (!fresh.length) return
    const next = [...new Set([...readStoredIds(storageKey), ...readNotificationIds, ...fresh])]
    setReadNotificationIds(next)
    storeIds(storageKey, next)
    if (desktopNotifications) {
      const pendingKey = storageKey + ':pending'
      storeIds(pendingKey, [...new Set([...readStoredIds(pendingKey), ...fresh])])
      window.dispatchEvent(new Event('app2a-notification-reads-changed'))
      return
    }
    supabase.from('notification_reads').upsert(fresh.map(event_id => ({user_id:userId,event_id})), {onConflict:'user_id,event_id'})
      .then(({error}) => { if (error) {
        // A failed write must not appear successfully synced.
        setReadNotificationIds(prev => prev.filter(id => !fresh.includes(id)))
        try { const local = JSON.parse(localStorage.getItem(storageKey) || '[]'); localStorage.setItem(storageKey,JSON.stringify(local.filter(id => !fresh.includes(id)))) } catch (_) {}
        window.alert('Could not mark notifications as read: ' + error.message)
      } })
  }
  const markNotificationRead = (event) => markNotificationsRead([event?.id])
  const now = useClock()
  const week = getWeekNumber(now)
  const {status:syncStatus,snapshot:syncInfo} = useSyncStatus()
  const [globalSave,setGlobalSave]=useState(null)
  const [globalSaveError,setGlobalSaveError]=useState(false)
  useEffect(()=>{
    let active=true
    const load=async()=>{
      if(!navigator.onLine)return
      const {data,error}=await supabase.from('app_database_sync_status').select('last_saved_at').eq('id',1).maybeSingle()
      if(!active)return
      if(error){setGlobalSaveError(true);return}
      setGlobalSaveError(false)
      setGlobalSave(data?.last_saved_at||null)
    }
    load()
    const timer=setInterval(load,30000)
    return()=>{active=false;clearInterval(timer)}
  },[])
  const [syncOpen,setSyncOpen]=useState(false)
  const [syncDetailsOpen,setSyncDetailsOpen]=useState(false)
  const [syncNow,setSyncNow]=useState(Date.now())
  useEffect(()=>{const id=setInterval(()=>setSyncNow(Date.now()),15000);return()=>clearInterval(id)},[])

  const syncConfig = {
    online:  { icon: Cloud, color: '#16a34a', bg: '#f0fdf4', label: 'Connected' },
    synced: { icon: Cloud, color: '#16a34a', bg: '#f0fdf4', label: 'Synced' },
    offline: { icon: CloudOff,     color: '#dc2626', bg: '#fef2f2', label: 'Offline' },
    syncing: { icon: RefreshCw,    color: '#d97706', bg: '#fff7ed', label: 'Syncing' },
    error:   { icon: AlertCircle,  color: '#dc2626', bg: '#fef2f2', label: 'Sync Error' },
  }[syncStatus] || { icon: Cloud, color: '#16a34a', bg: '#f0fdf4', label: 'Online' }

  const market=useMarketQuotes()
  const [converter,setConverter]=useState(null)
  const rates = [
    { sym: String.fromCharCode(36), code: 'USD' },
    { sym: '€', code: 'EUR' },
    { sym: '£', code: 'GBP' },
  ]

  const dayStr = now.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' })
  const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Karachi' })

  return (
    <header style={{
      height: 'var(--topbar-h)', background: '#fff',
      borderBottom: '1px solid var(--border)',
      display: 'flex', alignItems: 'center',
      padding: '0 20px', flexShrink: 0,
    }}>
      <div style={{ display: 'flex', gap: 18, alignItems: 'center',position:'relative' }}>
        {CITIES.map(({ label, tz }) => {
          const time = now.toLocaleTimeString('en-US', {
            timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false,
          })
          return (
            <button key={label} type="button" onClick={()=>setConverter(v=>v?.type==='time'&&v.zone===tz?null:{type:'time',zone:tz})} title={'Convert meeting time for '+label} style={{ display: 'flex', alignItems: 'baseline', gap: 5,border:0,background:'none',padding:0,cursor:'pointer' }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#1a1a2e' }}>{label}</span>
              <span style={{ fontSize: 12, fontWeight: 400, fontVariantNumeric: 'tabular-nums', color: '#1a1a2e' }}>{time}</span>
            </button>
          )
        })}
        {converter?.type==='time'&&<><div onClick={()=>setConverter(null)} style={{position:'fixed',inset:0,zIndex:90}}/><TimeConverter key={converter.zone} initialZone={converter.zone} onClose={()=>setConverter(null)}/></>}
      </div>

      <div style={{ width: 1, height: 20, background: 'var(--border)', margin: '0 16px' }} />
      <div style={{ display: 'flex', gap: 12, alignItems: 'center',position:'relative' }}>
        {rates.map(({ sym, code }) => {
          const quote=market?.fx?.[code]
          return <button key={code} type="button" onClick={()=>setConverter(v=>v?.type==='currency'&&v.code===code?null:{type:'currency',code})} title={quote?.date?`${code}/PKR · Reference rate dated ${quote.date} · Frankfurter (official-source blend)`:`${code}/PKR · Waiting for reference rate`} style={{ display: 'flex', alignItems: 'baseline', gap: 1,border:0,background:'none',padding:0,cursor:'pointer' }}>
            <span style={{ fontSize: 11, color: '#1a1a2e', fontWeight: 700 }}>{sym}</span>
            <span style={{ fontSize: 12, fontWeight: 400, color: '#1a1a2e', fontVariantNumeric: 'tabular-nums' }}>{Number.isFinite(Number(quote?.value))&&quote?.value!=null?Number(quote.value).toFixed(2):'—'}</span>
          </button>
        })}
        <div title={market?.cotton?`USDA AMS seven-market upland cotton spot average · ${market.cotton.value} US cents/lb · Quotation: ${market.cotton.date} · ${market.cotton.source || 'USDA AMS'}`:'USDA seven-market cotton spot quotation currently unavailable'} style={{display:'flex',alignItems:'center',gap:3,color:'#1a1a2e'}}>
          <CottonBoll size={15}/>
          <span style={{fontSize:12,fontWeight:400,fontVariantNumeric:'tabular-nums'}}>{market?.cotton?Number(market.cotton.value).toFixed(2)+'¢':'—'}</span>
        </div>
        {converter?.type==='currency'&&<><div onClick={()=>setConverter(null)} style={{position:'fixed',inset:0,zIndex:90}}/><CurrencyConverter key={converter.code} initialCode={converter.code} market={market} onRefresh={market.refresh} onClose={()=>setConverter(null)}/></>}
      </div>

      <div style={{flex:1}} />
      <div style={{position:'relative',marginRight:6}}>
        <button onClick={()=>setSyncOpen(v=>!v)} aria-expanded={syncOpen} aria-label="Database sync status" style={{display:'flex',alignItems:'center',gap:5,padding:'3px 8px',borderRadius:6,background:syncConfig.bg,border:'none',cursor:'pointer'}}>
          <syncConfig.icon size={13} color={syncConfig.color} style={syncStatus==='syncing'?{animation:'spin 1s linear infinite'}:{}}/>
          <span style={{fontSize:10,fontWeight:700,color:syncConfig.color}}>{syncConfig.label}</span>
        </button>
        {syncOpen&&<>
          <div onClick={()=>setSyncOpen(false)} style={{position:'fixed',inset:0,zIndex:90}}/>
          <div role="dialog" aria-label="Database Sync Status" style={{position:'absolute',top:35,right:0,zIndex:91,width:275,maxHeight:'calc(100vh - 75px)',overflowY:'auto',padding:15,background:'#fff',border:'1px solid #e5e7eb',borderRadius:10,boxShadow:'0 12px 35px #0002',fontSize:12}}>
            <div style={{fontWeight:750,marginBottom:12}}>Database Sync Status</div>
            <div style={{display:'flex',alignItems:'center',gap:7,color:syncConfig.color,fontWeight:700,marginBottom:12}}><syncConfig.icon size={15}/>{syncConfig.label}</div>
            <div style={{background:'#f8fafc',padding:10,borderRadius:7}}>
              <div style={{color:'#64748b',fontSize:11,marginBottom:4}}>Last successful save (this browser session)</div>
              <div style={{fontSize:15,fontWeight:750}}>{syncInfo.lastSaved ? (()=>{const secs=Math.max(0,Math.floor((syncNow-new Date(syncInfo.lastSaved).getTime())/1000));return secs<60?'Just now':secs<3600?`${Math.floor(secs/60)} min ago`:`${Math.floor(secs/3600)} hr ago`})():'No recent save recorded'}</div>
              {syncInfo.lastSaved&&<div style={{fontSize:10,color:'#64748b',marginTop:4}}>{new Date(syncInfo.lastSaved).toLocaleTimeString()}</div>}
            </div>
            <div style={{borderTop:'1px solid #e5e7eb',marginTop:12,paddingTop:12}}>
              <div style={{color:'#64748b',fontSize:11,marginBottom:4}}>Last database update · All users</div>
              <div style={{fontSize:15,fontWeight:750}}>{globalSaveError?'Unavailable':globalSave?(()=>{const secs=Math.max(0,Math.floor((syncNow-new Date(globalSave).getTime())/1000));return secs<60?'Just now':secs<3600?`${Math.floor(secs/60)} min ago`:`${Math.floor(secs/3600)} hr ago`})():'No save recorded yet'}</div>
              {globalSave&&!globalSaveError&&<div style={{fontSize:10,color:'#64748b',marginTop:4}}>{new Date(globalSave).toLocaleTimeString()}</div>}
            </div>
            {syncStatus==='error'&&<div style={{marginTop:10}}>
              <div style={{fontSize:11,color:'#475569',lineHeight:1.5,marginBottom:8}}>
                A save request couldn't be confirmed. This does <strong>not necessarily mean data was lost</strong>. Check the affected item before trying again.
              </div>
              <div style={{display:'flex',gap:8,alignItems:'center'}}>
                <button onClick={()=>{resetSyncError();setSyncOpen(false)}} style={{border:'1px solid #e5e7eb',borderRadius:6,padding:7,background:'#fff',cursor:'pointer',fontSize:11}}>Dismiss warning</button>
                <button onClick={()=>setSyncDetailsOpen(v=>!v)} aria-expanded={syncDetailsOpen} style={{border:'1px solid #e5e7eb',borderRadius:6,padding:7,background:'#f8fafc',cursor:'pointer',fontSize:11}}>{syncDetailsOpen?'Hide details ▲':'View error details ▼'}</button>
              </div>
              {syncDetailsOpen&&<div style={{marginTop:9,padding:9,border:'1px solid #e5e7eb',background:'#f8fafc',borderRadius:7,fontSize:11,lineHeight:1.5,overflowWrap:'anywhere'}}>
                {syncInfo.lastFailure?<div>
                  <div><strong>Data area:</strong> {syncInfo.lastFailure.area}</div>
                  <div><strong>Action:</strong> {syncInfo.lastFailure.action}</div>
                  <div><strong>Time:</strong> {new Date(syncInfo.lastFailure.time).toLocaleString()}</div>
                  <div><strong>Response:</strong> {syncInfo.lastFailure.status?`HTTP ${syncInfo.lastFailure.status} · `:''}{syncInfo.lastFailure.message}</div>
                </div>:<div>Details for the earlier request weren't captured.</div>}
                <div style={{color:'#64748b',marginTop:5}}>Dismiss clears the alert, but does not retry or verify the save.</div>
              </div>}
            </div>}
            {window.location.protocol === 'app2a:' && <DesktopLocalStatus />}
            <div style={{color:'#94a3b8',fontSize:10,marginTop:10}}>Browser time shows local confirmed writes. Database time shows the latest tracked write from any user; refreshed every 30 seconds.</div>
          </div>
        </>}
      </div>

      <div style={{ position: 'relative' }}>
        <button onClick={openNotifications} title={availableUpdate ? 'App update available · '+availableUpdate : 'Deadline notifications'} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6b7280', padding: 6, position: 'relative', display: 'flex', borderRadius: 6 }}
          onMouseEnter={e => e.currentTarget.style.background = '#f3f4f6'}
          onMouseLeave={e => e.currentTarget.style.background = 'none'}>
          <Bell size={18} strokeWidth={1.9} />
          {notificationCount > 0 && <span style={{ position: 'absolute', top: 1, right: 1, minWidth: 14, height: 14, background: '#dc2626', borderRadius: 999, border: '1.5px solid #fff', color: '#fff', fontSize: 8.5, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1 }}>{notificationCount > 9 ? '9+' : notificationCount}</span>}
        </button>
        <NotificationCenter open={notificationsOpen} onClose={() => setNotificationsOpen(false)} onEventViewed={markNotificationRead} onMarkAllRead={() => markNotificationsRead(notificationRows.map(e => e.id))} readIds={readNotificationIds} view={notificationView} onViewChange={setNotificationView} />
      </div>
      {shortcutIds.slice(0,5).map(id=>{
        const entry=SHORTCUT_CATALOG.find(x=>x.id===id)
        if(!entry || (entry.module&&(!can(userRole,entry.module,'view')||!can(userRole,entry.module,entry.permission||'view'))))return null
        const Icon=ICONS[entry.icon]||Package
        if(id==='tasks')return <div key={id} style={{position:'relative'}}><button title="My tasks" aria-label="Open assigned tasks" onClick={()=>{setTasksOpen(v=>!v);setNotificationsOpen(false);setCalculatorOpen(false)}} style={{background:'none',border:0,cursor:'pointer',color:'#6b7280',padding:6,display:'flex',borderRadius:6}}><ClipboardCheck size={18} strokeWidth={1.9}/></button>
        {tasksOpen&&<>
          <div onClick={()=>setTasksOpen(false)} style={{position:'fixed',inset:0,zIndex:90}} />
          <div style={{position:'absolute',top:38,right:0,width:345,maxWidth:'calc(100vw - 24px)',background:'#fff',border:'1px solid #e5e7eb',borderRadius:10,boxShadow:'0 12px 35px #0002',zIndex:91,overflow:'hidden'}}>
            <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'12px 14px',borderBottom:'1px solid #eee'}}><strong style={{fontSize:13}}>Assigned to Me</strong><button onClick={()=>setTasksOpen(false)} aria-label="Close" style={{background:'none',border:0,cursor:'pointer'}}><X size={15}/></button></div>
            {taskError&&<div style={{padding:12,fontSize:11,color:'#b91c1c'}}>{taskError}</div>}
            <div style={{maxHeight:325,overflowY:'auto'}}>{!assignedTasks.length&&!taskError&&<div style={{padding:18,fontSize:12,color:'#6b7280'}}>No open tasks assigned to you.</div>}
              {assignedTasks.map(t=><div key={t.id} style={{display:'flex',alignItems:'center',gap:8,padding:'10px 13px',borderBottom:'1px solid #f3f4f6',background:taskReadIds.includes(t.id)?'#fff':'#f8fafc'}}>
                <div style={{flex:1,minWidth:0,cursor:'pointer'}} onClick={()=>{markTaskRead([t.id]);setTasksOpen(false);navigate('/tasks')}}><div style={{fontSize:12,fontWeight:taskReadIds.includes(t.id)?500:700,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{t.title}</div><div style={{fontSize:10,color:'#64748b',marginTop:3}}>Due {t.due_date} · {t.status}</div></div>
                {!taskReadIds.includes(t.id)&&<button title="Mark as read" onClick={()=>markTaskRead([t.id])} style={{border:'1px solid #e5e7eb',background:'#fff',borderRadius:6,padding:5,cursor:'pointer'}}><Check size={13}/></button>}
              </div>)}
            </div>
            <div style={{display:'flex',justifyContent:'space-between',gap:8,padding:'9px 12px',borderTop:'1px solid #eee'}}><button onClick={()=>markTaskRead(assignedTasks.map(t=>t.id))} style={{border:0,background:'none',fontSize:11,cursor:'pointer',color:'#475569'}}>Mark all read</button><button onClick={()=>{setTasksOpen(false);navigate('/tasks')}} style={{border:0,background:'none',fontSize:11,fontWeight:700,cursor:'pointer',display:'flex',alignItems:'center',gap:4}}>View All Tasks <ExternalLink size={12}/></button></div>
          </div>
        </>}
      </div>
        return <button key={id} title={entry.label} aria-label={entry.label} onClick={()=>openShortcut(entry)} style={{background:'none',border:0,cursor:'pointer',color:'#6b7280',padding:6,display:'flex',borderRadius:6}}><Icon size={18} strokeWidth={1.9}/></button>
      })}
      <div style={{position:'relative'}}><button title="Calculator" aria-label="Open calculator" onClick={()=>{setCalculatorOpen(v=>!v);setTasksOpen(false);setNotificationsOpen(false)}} style={{background:'none',border:0,cursor:'pointer',color:'#6b7280',padding:6,display:'flex'}}><Calculator size={18}/></button>{calculatorOpen&&<QuickCalculator onClose={()=>setCalculatorOpen(false)}/>}</div>
      <div style={{width:1,height:20,background:'var(--border)',margin:'0 8px'}} />
      <div style={{display:'flex',alignItems:'center',gap:9,whiteSpace:'nowrap'}}><span style={{fontSize:11,fontWeight:700,background:'#dc2626',padding:'3px 9px',borderRadius:5,color:'#fff'}}>W{week}</span><span style={{fontSize:12,color:'#1a1a2e',fontWeight:700}}>{dayStr}</span><span style={{fontSize:13,fontWeight:700,color:'#1a1a2e',fontVariantNumeric:'tabular-nums'}}>{timeStr}</span></div>
    </header>
  )
}
