import { useState } from 'react'
import { ContactRound, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { presetFields } from '../../extension/src/autofill-types'
import type { Preset, PresetField } from '../../extension/src/autofill-types'
import './autofill.css'

type Draft = Omit<Preset, 'id'> & { id?: string }
const blank = (): Draft => ({ label: '', fields: {} })
const fields = Object.entries(presetFields) as [PresetField, string][]

async function request(path = '', method = 'GET', draft?: Draft) {
  const response = await fetch(new URL('/api/integrations/autofill' + path, location.href), {
    method, headers: draft ? { 'Content-Type': 'application/json' } : undefined,
    body: draft ? JSON.stringify(draft) : undefined,
  })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new Error(typeof error?.detail === 'string' ? error.detail : 'Check the preset details and try again.')
  }
  return response
}

export function AutofillPresets() {
  const [open, setOpen] = useState(false)
  const [presets, setPresets] = useState<Preset[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [notice, setNotice] = useState('')

  async function run(action: () => Promise<string>) {
    setBusy(true)
    setNotice('')
    try { setNotice(await action()) }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Avid could not open Autofill.') }
    finally { setBusy(false) }
  }

  function reload() {
    return run(async () => {
      setPresets(await (await request()).json() as Preset[])
      setLoaded(true)
      return ''
    })
  }

  function edit(value: Draft | null) {
    setDraft(value)
    setConfirmDelete(false)
    setNotice('')
  }

  return <section className="desktop-card autofill-card" aria-labelledby="autofill-title">
    <header className="operation-header">
      <span className="operation-icon"><ContactRound size={19} aria-hidden /></span>
      <div><h2 id="autofill-title">Autofill presets</h2><p>Keep different contact and address details for personal, work, or college forms.</p></div>
      <button type="button" aria-expanded={open} aria-controls="autofill-manager" onClick={() => {
        setOpen(!open)
        if (!open && !loaded) void reload()
        if (open) edit(null)
      }}>{open ? 'Close presets' : 'Manage presets'}</button>
    </header>
    {open && <div id="autofill-manager" className="autofill-manager">
      <p>Presets are protected by your Windows account. On a form, open the Avid browser popup and choose <strong>Autofill</strong> to preview what you’ll share.</p>
      <div className="desktop-actions">
        <button type="button" className="desktop-primary" disabled={busy || !loaded || presets.length >= 20} onClick={() => edit(blank())}><Plus size={15} aria-hidden /> New preset</button>
        <button type="button" disabled={busy || !!draft} onClick={() => void reload()}><RefreshCw size={15} aria-hidden /> Refresh</button>
      </div>
      {!!presets.length && <ul className="autofill-preset-list" aria-label="Saved presets">
        {presets.map(preset => <li key={preset.id}><button type="button" disabled={busy} aria-pressed={draft?.id === preset.id}
          onClick={() => edit(preset)}>{preset.label}</button></li>)}
      </ul>}
      {loaded && presets.length === 0 && !draft && <p>No presets yet.</p>}
      {draft && <form className="autofill-editor" autoComplete="off" onSubmit={event => {
        event.preventDefault()
        void run(async () => {
          const saved: Preset = await (await request('', 'PUT', draft)).json()
          setPresets(current => current.some(item => item.id === saved.id)
            ? current.map(item => item.id === saved.id ? saved : item) : [...current, saved])
          edit(saved)
          return 'Preset saved.'
        })
      }}>
        <label className="autofill-field autofill-preset-label">Preset name
          <input required maxLength={60} value={draft.label} placeholder="e.g. College" disabled={busy}
            onChange={event => setDraft({ ...draft, label: event.target.value })} />
        </label>
        <div className="autofill-fields">
          {fields.map(([key, label]) => <label key={key} className="autofill-field">{label}
            <input type={key === 'dob' ? 'date' : key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'}
              maxLength={key === 'country_code' ? 2 : 250} pattern={key === 'country_code' ? '[A-Za-z]{2}' : undefined}
              value={draft.fields[key] ?? ''} disabled={busy}
              onChange={event => setDraft({ ...draft, fields: { ...draft.fields, [key]: event.target.value } })} />
          </label>)}
        </div>
        <div className="desktop-actions">
          <button type="submit" className="desktop-primary" disabled={busy || !draft.label.trim() ||
            !Object.values(draft.fields).some(value => value.trim())}>Save preset</button>
          <button type="button" disabled={busy} onClick={() => edit(null)}>Close editor</button>
          {draft.id && !confirmDelete && <button type="button" disabled={busy} onClick={() => setConfirmDelete(true)}><Trash2 size={15} aria-hidden /> Delete preset</button>}
        </div>
        {draft.id && confirmDelete && <div className="autofill-delete">
          <p>Delete <strong>{draft.label}</strong> from this device?</p>
          <div className="desktop-actions"><button type="button" disabled={busy} onClick={() => void run(async () => {
            const id = draft.id!
            await request('?id=' + encodeURIComponent(id), 'DELETE')
            setPresets(current => current.filter(item => item.id !== id))
            edit(null)
            return 'Preset deleted.'
          })}>Confirm delete</button><button type="button" onClick={() => setConfirmDelete(false)}>Keep preset</button></div>
        </div>}
      </form>}
      <p className="autofill-notice" role="status">{busy ? 'Working…' : notice}</p>
    </div>}
  </section>
}
