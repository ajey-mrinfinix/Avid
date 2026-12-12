import { presetFields } from './autofill-types'
import type { AutofillCommand, AutofillResult, AutofillScan, Candidate, Preset } from './autofill-types'

function valueFor(field: Candidate, preset: Preset) {
  const { fields } = preset
  const name = [fields.given_name, fields.family_name].filter(Boolean).join(' ')
  const country = fields.country || (fields.country_code
    ? new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' }).of(fields.country_code) : '')
  let value: string | undefined
  switch (field.key) {
    case 'name': value = fields.name || name; break
    case 'country': value = country; break
    case 'street_address': value = [fields.address1, fields.address2].filter(Boolean).join(', '); break
    case 'age': {
      if (!fields.dob) return
      const today = new Date()
      const [year, month, day] = fields.dob.split('-').map(Number)
      const beforeBirthday = today.getMonth() + 1 < month ||
        (today.getMonth() + 1 === month && today.getDate() < day)
      value = String(today.getFullYear() - year - Number(beforeBirthday))
      break
    }
    default: value = fields[field.key]
  }
  if (!field.options) return value
  const accepted = new Set([value, ...(['country', 'country_code'].includes(field.key) ? [country, fields.country_code] : [])]
    .filter(Boolean).map(text => text!.trim().toLowerCase()))
  const matching = field.options.filter(({ label, value }) =>
    accepted.has(label.trim().toLowerCase()) || accepted.has(value.trim().toLowerCase()))
  return matching.length === 1 ? matching[0].value : undefined
}

export function installAutofillPopup() {
  const section = document.querySelector<HTMLDetailsElement>('#autofill')!
  const site = document.querySelector('#autofill-site')!
  const status = document.querySelector('#autofill-status')!
  const presetPicker = document.querySelector<HTMLSelectElement>('#autofill-preset')!
  const groupPicker = document.querySelector<HTMLSelectElement>('#autofill-group')!
  const results = document.querySelector('#autofill-matches')!
  const fill = document.querySelector<HTMLButtonElement>('#autofill-fill')!
  const rescan = document.querySelector<HTMLButtonElement>('#autofill-rescan')!
  const undo = document.querySelector<HTMLButtonElement>('#autofill-undo')!
  let presets: Preset[] = []
  let matches: AutofillScan | undefined
  let tabId: number | undefined
  let rows: { field: Candidate; value: string; checkbox: HTMLInputElement }[] = []
  let busy = false

  function buttons() {
    presetPicker.disabled = groupPicker.disabled = rescan.disabled = undo.disabled = busy
    fill.disabled = busy || !rows.some(row => row.checkbox.checked)
  }

  function render(message?: string) {
    results.replaceChildren()
    rows = []
    const preset = presets.find(item => item.id === presetPicker.value)
    if (preset && matches && groupPicker.value) {
      for (const field of matches.fields.filter(field => field.group === groupPicker.value)) {
        const value = valueFor(field, preset)
        if (!value) continue
        const label = document.createElement('label')
        label.className = 'autofill-match'
        const checkbox = document.createElement('input')
        checkbox.type = 'checkbox'
        checkbox.checked = true
        checkbox.addEventListener('change', buttons)
        const text = document.createElement('span')
        text.textContent = field.label || (field.key === 'age' ? 'Age' :
          field.key === 'street_address' ? 'Street address' : presetFields[field.key])
        const detail = document.createElement('small')
        detail.textContent = field.options?.find(option => option.value === value)?.label ?? value
        text.append(detail)
        label.append(checkbox, text)
        results.append(label)
        rows.push({ field, value, checkbox })
      }
    }
    status.textContent = message ?? (!presets.length ? 'Create a preset in Avid → Extensions → Autofill presets.' :
      !matches?.fields.length ? 'There are no supported empty fields on this page.' :
      !groupPicker.value ? 'Choose the form you want to fill.' :
      rows.length ? 'Review these values before filling.' : 'This preset has no matching values for the empty fields.')
    buttons()
  }

  async function send<T>(command: AutofillCommand): Promise<T> {
    if (tabId === undefined) throw new Error('Open a form in the active browser tab.')
    return chrome.tabs.sendMessage(tabId, command, { frameId: 0 }) as Promise<T>
  }

  async function scan(message?: string) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    tabId = tab?.id
    const url = tab?.url ? new URL(tab.url) : undefined
    site.textContent = url && /^https?:$/.test(url.protocol) ? url.hostname : ''
    matches = await send<AutofillScan>({ kind: 'autofill-scan' })
    const groups = [...new Set(matches.fields.map(field => field.group))]
    const previous = groupPicker.value
    groupPicker.replaceChildren(new Option('Choose a form', ''), ...groups.map(group => new Option(group)))
    groupPicker.value = groups.includes(previous) ? previous : groups.length === 1 ? groups[0] : ''
    groupPicker.parentElement!.hidden = groups.length < 2
    undo.hidden = !matches.canUndo
    render(message)
  }

  async function run(action: () => Promise<void>) {
    if (busy) return
    busy = true
    buttons()
    try { await action() } catch {
      matches = undefined
      undo.hidden = true
      render('Open or refresh an HTTPS form to use Autofill. Local development forms also work.')
    } finally {
      busy = false
      buttons()
    }
  }

  function load() {
    return run(async () => {
      status.textContent = 'Loading presets and finding fields…'
      const response = await chrome.runtime.sendMessage({ kind: 'autofill-presets' })
      if (!response?.presets) {
        presets = []
        matches = undefined
        presetPicker.parentElement!.hidden = groupPicker.parentElement!.hidden = undo.hidden = true
        render(response?.error ?? 'Avid could not load presets.')
        return
      }
      presets = response.presets as Preset[]
      const { lastAutofillPreset } = await chrome.storage.local.get('lastAutofillPreset')
      presetPicker.replaceChildren(...presets.map(preset => new Option(preset.label, preset.id)))
      if (typeof lastAutofillPreset === 'string' && presets.some(preset => preset.id === lastAutofillPreset)) {
        presetPicker.value = lastAutofillPreset
      }
      presetPicker.parentElement!.hidden = presets.length === 0
      if (!presets.length) { render(); return }
      await scan()
    })
  }

  section.addEventListener('toggle', () => { if (section.open) void load() })
  rescan.addEventListener('click', () => void load())
  presetPicker.addEventListener('change', () => {
    void chrome.storage.local.set({ lastAutofillPreset: presetPicker.value }).catch(() => {})
    render()
  })
  groupPicker.addEventListener('change', () => render())
  fill.addEventListener('click', () => void run(async () => {
    if (!matches) return
    const values = rows.filter(row => row.checkbox.checked).map(({ field, value }) => ({ id: field.id, value }))
    if (!values.length) return
    const { changed, skipped } = await send<AutofillResult>({ kind: 'autofill-fill', token: matches.token, values })
    await scan(`Filled ${changed} ${changed === 1 ? 'field' : 'fields'}.${skipped ? ` Skipped ${skipped} that changed or rejected the value.` : ''}`)
  }))
  undo.addEventListener('click', () => void run(async () => {
    const { changed, skipped } = await send<AutofillResult>({ kind: 'autofill-undo' })
    await scan(`Undid ${changed} ${changed === 1 ? 'field' : 'fields'}.${skipped ? ` Left ${skipped} changed ${skipped === 1 ? 'field' : 'fields'} alone.` : ''}`)
  }))
}
