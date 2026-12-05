import React, { useState } from 'react'
import { X, Scissors, Box, Ruler, Scale, Palette, DollarSign, Send, Tag, BookImage } from 'lucide-react'

const TOOLS = [
  { id: 'thread', icon: Scissors, label: 'Sewing Thread Calc' },
  { id: 'cbm', icon: Box, label: 'CBM Calculator' },
  { id: 'fabric', icon: Ruler, label: 'Fabric Consumption' },
  { id: 'gsm', icon: Scale, label: 'Fabric GSM Finder' },
  { id: 'pantone', icon: Palette, label: 'Pantone Converter' },
  { id: 'costing', icon: DollarSign, label: 'Costing Sheet' },
  { id: 'dispatch', icon: Send, label: 'Parcel Dispatch' },
  { id: 'accessories', icon: Tag, label: 'Accessories / Trims', soon: true },
  { id: 'catalogue', icon: BookImage, label: 'Catalogue Maker', soon: true },
]

export function ThreadCalc() {
  const FACTORS = {
    'Lockstitch': 2.5, 'Overlock': 3.5, 'Double Needle': 4.0,
    'Coverstitch': 4.0, 'Flatlock': 4.5, 'Bartack': 10.0, 'Zigzag': 2.8,
  }
  const [rows, setRows] = useState([{ stitch: 'Lockstitch', length: '', }])
  const addRow = () => setRows([...rows, { stitch: 'Lockstitch', length: '' }])
  const updateRow = (i, k, v) => { const r = [...rows]; r[i][k] = v; setRows(r) }
  const total = rows.reduce((s, r) => s + (parseFloat(r.length) || 0) * (FACTORS[r.stitch] || 0), 0)

  return (
    <div>
      <p style={{ fontSize: 11, color: 'var(--text-light)', marginBottom: 12 }}>Consumption = seam length × machine factor</p>
      {rows.map((r, i) => (
        <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
          <div>
            <label>Stitch Type</label>
            <select className="select" value={r.stitch} onChange={e => updateRow(i, 'stitch', e.target.value)}>
              {Object.keys(FACTORS).map(k => <option key={k}>{k}</option>)}
            </select>
          </div>
          <div>
            <label>Seam Length (cm)</label>
            <input className="input" type="number" value={r.length} onChange={e => updateRow(i, 'length', e.target.value)} placeholder="0" />
          </div>
        </div>
      ))}
      <button className="btn btn-secondary btn-sm" onClick={addRow} style={{ marginBottom: 14 }}>+ Add Operation</button>
      {total > 0 && (
        <div style={{ background: '#f7f7f5', borderRadius: 6, padding: '10px 14px' }}>
          <div style={{ fontSize: 11, color: 'var(--text-light)' }}>Total Consumption</div>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{(total / 100).toFixed(1)} m <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-mid)' }}>({(total / 91.44).toFixed(1)} yd)</span></div>
        </div>
      )}
    </div>
  )
}

const emptyCarton = { l: '', w: '', h: '', qty: '', unit: 'cm' }
const cartonFields = [['l', 'Length'], ['w', 'Width'], ['h', 'Height'], ['qty', 'Carton Qty']]

function cartonVolume(row) {
  const [length, width, height, qty] = cartonFields.map(([key]) => Number(row[key]))
  if (![length, width, height].every(value => Number.isFinite(value) && value > 0) || !Number.isSafeInteger(qty) || qty < 1) return 0
  const meters = row.unit === 'cm' ? 0.01 : 0.0254
  const volume = length * meters * (width * meters) * (height * meters) * qty
  return Number.isFinite(volume) ? volume : 0
}

function estimateContainers(volume) {
  if (volume <= 15) return 'LCL'
  const count = Math.ceil((volume - 1e-9) / 68)
  if (!Number.isSafeInteger(count)) return 'Check load plan'
  // With the minimum number of containers, replacing 40HQs can lose less than 68 m³.
  let best = { small: 0, standard: 0, reduction: 0 }
  for (let small = 0; small <= Math.min(1, count); small++) {
    for (let standard = 0; standard <= Math.min(6, count - small); standard++) {
      const reduction = small * 40 + standard * 10
      if (reduction > best.reduction && count * 68 - reduction + 1e-9 >= volume) {
        best = { small, standard, reduction }
      }
    }
  }
  return [[best.small, '20FT'], [best.standard, '40FT'], [count - best.small - best.standard, '40HQ']]
    .filter(([qty]) => qty > 0).map(([qty, type]) => qty + ' × ' + type).join(' + ')
}

export function CBMCalc() {
  const [rows, setRows] = useState([{ ...emptyCarton, id: 1 }])
  const [nextId, setNextId] = useState(2)
  const [copiedTotal, setCopiedTotal] = useState(null)
  const volumes = rows.map(cartonVolume)
  const total = volumes.reduce((sum, volume) => sum + volume, 0)
  const cartons = rows.reduce((sum, row, index) => sum + (volumes[index] > 0 ? Number(row.qty) : 0), 0)
  const incomplete = volumes.some((volume, index) => !volume && cartonFields.some(([key]) => rows[index][key] !== ''))
  const formattedTotal = total.toFixed(3)

  function updateRow(id, key, value) {
    setCopiedTotal(null)
    setRows(current => current.map(row => row.id === id ? { ...row, [key]: value } : row))
  }

  function addRow() {
    setRows(current => [...current, { ...emptyCarton, id: nextId, unit: current.at(-1).unit }])
    setNextId(nextId + 1)
  }

  async function copyTotal() {
    try {
      await navigator.clipboard.writeText(formattedTotal)
      setCopiedTotal(formattedTotal)
    } catch {
      setCopiedTotal(null)
    }
  }

  return (
    <div>
      <div style={{ maxHeight: '40vh', overflowY: 'auto', display: 'grid', gap: 8 }}>
        {rows.map((row, index) => (
          <fieldset key={row.id} style={{ margin: 0, border: '1px solid var(--border, #ddd)', borderRadius: 8, padding: '6px 10px', minWidth: 0 }}>
            <legend>Carton size {index + 1}</legend>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <label>Unit <select className="input" aria-label={'Unit for carton size ' + (index + 1)} value={row.unit} onChange={e => updateRow(row.id, 'unit', e.target.value)}>
                <option value="cm">cm</option><option value="inches">inches</option>
              </select></label>
              {cartonFields.map(([key, label]) => (
                <label key={key} style={{ flex: '1 1 65px' }}>{label}
                  <input className="input" type="number" min={key === 'qty' ? 1 : 0} step={key === 'qty' ? 1 : 'any'} value={row[key]} onChange={e => updateRow(row.id, key, e.target.value)} />
                </label>
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
              <span>Subtotal {volumes[index] ? volumes[index].toFixed(3) + ' m³' : '—'}</span>
              {rows.length > 1 && <button type="button" className="btn btn-secondary btn-sm" aria-label={'Remove carton size ' + (index + 1)} onClick={() => {
                setCopiedTotal(null)
                setRows(current => current.filter(item => item.id !== row.id))
              }}>Remove</button>}
            </div>
          </fieldset>
        ))}
      </div>
      <button type="button" className="btn btn-secondary btn-sm" style={{ margin: '10px 0' }} onClick={addRow}>+ Add Carton Size</button>
      {incomplete && <p role="status">Enter positive dimensions and a whole carton quantity for each size.</p>}
      {total > 0 && Number.isFinite(total) && (
        <div style={{ background: '#f7f7f5', borderRadius: 6, padding: '10px 14px' }}>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{incomplete ? 'Subtotal' : 'Total CBM'} {formattedTotal} m³ · {cartons.toLocaleString()} cartons{' '}
            <button type="button" className="btn btn-secondary btn-sm" onClick={copyTotal} disabled={incomplete} aria-label="Copy total CBM">{copiedTotal === formattedTotal ? 'Copied' : 'Copy'}</button>
          </div>
          {!incomplete && <div style={{ fontSize: 11, color: 'var(--text-mid)', marginTop: 4 }}>Estimated loading: <strong>{estimateContainers(total)}</strong> · usable CBM: 20FT 28, 40FT 58, 40HQ 68. Confirm actual fit with forwarder.</div>}
        </div>
      )}
    </div>
  )
}

export function PantoneConverter() {
  const [code, setCode] = useState('')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)

  const convert = async () => {
    if (!code.trim()) return
    setLoading(true)
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 300,
          messages: [{
            role: 'user',
            content: `For Pantone color ${code}, provide: RGB values, HEX code, closest thread color (brand + code), closest zipper color. Respond ONLY in JSON: {"rgb":"r,g,b","hex":"#XXXXXX","thread":"brand + code","zipper":"description"}`
          }]
        })
      })
      const data = await res.json()
      const text = data.content[0].text.replace(/```json|```/g, '').trim()
      setResult(JSON.parse(text))
    } catch (e) {
      setResult({ error: 'Could not convert. Check the Pantone code.' })
    }
    setLoading(false)
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        <input className="input" placeholder="e.g. 18-1550 TCX" value={code} onChange={e => setCode(e.target.value)} onKeyDown={e => e.key === 'Enter' && convert()} />
        <button className="btn btn-primary" onClick={convert} disabled={loading}>{loading ? '...' : 'Convert'}</button>
      </div>
      {result && !result.error && (
        <div style={{ background: '#f7f7f5', borderRadius: 6, padding: '12px 14px', display: 'flex', gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 6, background: result.hex, border: '1px solid #ddd', flexShrink: 0 }} />
          <div style={{ fontSize: 12, lineHeight: 1.7 }}>
            <div><strong>HEX</strong> {result.hex}</div>
            <div><strong>RGB</strong> {result.rgb}</div>
            <div><strong>Thread</strong> {result.thread}</div>
            <div><strong>Zipper</strong> {result.zipper}</div>
          </div>
        </div>
      )}
      {result?.error && <div style={{ color: 'var(--red)', fontSize: 12 }}>{result.error}</div>}
    </div>
  )
}

export function GSMFinder() {
  const [gsm, setGsm] = useState('')
  const [oz, setOz] = useState('')
  const [query, setQuery] = useState('')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)

  const convertGSM = (v) => { setGsm(v); setOz(v ? (parseFloat(v) / 33.9062).toFixed(2) : '') }
  const convertOZ = (v) => { setOz(v); setGsm(v ? (parseFloat(v) * 33.9062).toFixed(0) : '') }

  const find = async () => {
    if (!gsm || !query) return
    setLoading(true)
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 300,
          messages: [{
            role: 'user',
            content: `Target GSM: ${gsm}. Fabric type/content: ${query}. Suggest the best fabric construction that would achieve this GSM. Respond ONLY in JSON: {"construction":"description","weave":"weave type","typical_use":"use case","notes":"any notes"}`
          }]
        })
      })
      const data = await res.json()
      const text = data.content[0].text.replace(/```json|```/g, '').trim()
      setResult(JSON.parse(text))
    } catch (e) { setResult({ error: 'Could not process.' }) }
    setLoading(false)
  }

  return (
    <div>
      <div style={{ background: '#f7f7f5', borderRadius: 6, padding: '10px 14px', marginBottom: 14 }}>
        <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-light)', marginBottom: 8, letterSpacing: '0.5px', textTransform: 'uppercase' }}>GSM ↔ OZ Converter</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <div><label>GSM</label><input className="input" type="number" value={gsm} onChange={e => convertGSM(e.target.value)} /></div>
          <div><label>oz/yd²</label><input className="input" type="number" value={oz} onChange={e => convertOZ(e.target.value)} /></div>
        </div>
      </div>
      <div className="form-group"><label>Fabric Type / Content</label>
        <input className="input" placeholder="e.g. 100% Cotton Denim" value={query} onChange={e => setQuery(e.target.value)} />
      </div>
      <button className="btn btn-primary btn-sm" onClick={find} disabled={loading || !gsm || !query}>{loading ? '...' : 'Find Construction'}</button>
      {result && !result.error && (
        <div style={{ background: '#f7f7f5', borderRadius: 6, padding: '10px 14px', marginTop: 12, fontSize: 12, lineHeight: 1.7 }}>
          <div><strong>Construction:</strong> {result.construction}</div>
          <div><strong>Weave:</strong> {result.weave}</div>
          <div><strong>Typical Use:</strong> {result.typical_use}</div>
          {result.notes && <div style={{ color: 'var(--text-mid)', marginTop: 4 }}>{result.notes}</div>}
        </div>
      )}
    </div>
  )
}

const TOOL_CONTENT = {
  thread: <ThreadCalc />,
  cbm: <CBMCalc />,
  pantone: <PantoneConverter />,
  gsm: <GSMFinder />,
}

export default function ToolsTray({ open, onClose }) {
  const [active, setActive] = useState('thread')

  if (!open) return null

  const tool = TOOLS.find(t => t.id === active)

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 100,
      display: 'flex', justifyContent: 'flex-end',
    }}>
      {/* Backdrop */}
      <div onClick={onClose} style={{ flex: 1, background: 'rgba(0,0,0,0.2)' }} />

      {/* Tray */}
      <div style={{
        width: 480, height: '100vh', background: '#fff',
        borderLeft: '1px solid var(--border)',
        display: 'flex', flexDirection: 'column',
        boxShadow: '-4px 0 24px rgba(0,0,0,0.08)',
      }}>
        {/* Header */}
        <div style={{
          height: 'var(--topbar-h)', display: 'flex', alignItems: 'center',
          justifyContent: 'space-between', padding: '0 20px',
          borderBottom: '1px solid var(--border)', flexShrink: 0,
        }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>Features</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-mid)', display: 'flex' }}>
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
          {/* Tool list */}
          <div style={{ width: 160, borderRight: '1px solid var(--border)', padding: '8px 0', overflowY: 'auto', flexShrink: 0 }}>
            {TOOLS.map(t => (
              <button key={t.id} onClick={() => !t.soon && setActive(t.id)} style={{
                display: 'flex', alignItems: 'center', gap: 8,
                width: '100%', padding: '9px 14px',
                background: active === t.id ? '#f0f0ee' : 'none',
                border: 'none', cursor: t.soon ? 'default' : 'pointer',
                textAlign: 'left', fontSize: 12,
                fontWeight: active === t.id ? 600 : 400,
                color: t.soon ? 'var(--text-light)' : active === t.id ? 'var(--text)' : 'var(--text-mid)',
              }}>
                <t.icon size={14} strokeWidth={1.8} />
                <span style={{ lineHeight: 1.3 }}>{t.label}{t.soon ? ' *' : ''}</span>
              </button>
            ))}
            <div style={{ padding: '8px 14px', fontSize: 10, color: 'var(--text-light)' }}>* Coming soon</div>
          </div>

          {/* Tool content */}
          <div style={{ flex: 1, padding: '20px', overflowY: 'auto' }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 14 }}>{tool?.label}</div>
            {TOOL_CONTENT[active] || (
              <div className="empty-state">
                <p>Coming soon</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
