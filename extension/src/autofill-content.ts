import type { AutofillCommand, AutofillResult, AutofillScan, Candidate, FieldKey } from './autofill-types'

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
type Entry = { control: Control; field: Candidate }
const hints = new Map<string, FieldKey>([
  ['name', 'name'], ['given-name', 'given_name'], ['family-name', 'family_name'], ['bday', 'dob'],
  ['email', 'email'], ['tel', 'phone'], ['street-address', 'street_address'], ['address-line1', 'address1'],
  ['address-line2', 'address2'], ['address-level2', 'city'], ['address-level1', 'region'],
  ['postal-code', 'postal_code'], ['country', 'country_code'], ['country-name', 'country'],
])
const aliases = new Map<string, FieldKey>([
  ['name', 'name'], ['full name', 'name'], ['first name', 'given_name'], ['given name', 'given_name'],
  ['last name', 'family_name'], ['surname', 'family_name'], ['family name', 'family_name'],
  ['date of birth', 'dob'], ['birth date', 'dob'], ['birthday', 'dob'], ['dob', 'dob'], ['age', 'age'],
  ['email', 'email'], ['email address', 'email'], ['e mail', 'email'], ['e mail address', 'email'],
  ['phone', 'phone'], ['phone number', 'phone'], ['mobile', 'phone'], ['mobile number', 'phone'],
  ['telephone', 'phone'], ['telephone number', 'phone'], ['contact number', 'phone'],
  ['address', 'address1'], ['street address', 'address1'], ['address line 1', 'address1'], ['address1', 'address1'],
  ['address line 2', 'address2'], ['address2', 'address2'], ['apartment', 'address2'],
  ['city', 'city'], ['town', 'city'], ['state', 'region'], ['province', 'region'], ['region', 'region'],
  ['state province', 'region'], ['state region', 'region'], ['zip', 'postal_code'], ['zip code', 'postal_code'],
  ['zip postal code', 'postal_code'], ['postal code', 'postal_code'], ['postcode', 'postal_code'],
  ['country', 'country'], ['country region', 'country'],
])
const sensitive = /\b(?:password|passcode|pin|pincode|otp|one time|verification|security code|cvv|cvc|credit card|debit card|card number|card name|cardholder|bank|social security|ssn|aadhaar|passport|tax id|username|user name|login|sign in|search)\b/i
const generic = /^(?:on|off|shipping|billing)$|^section-/
const textTypes = new Set(['text', 'email', 'tel', 'number', 'date'])
const selectKeys = new Set<FieldKey>(['city', 'region', 'country', 'country_code'])
const normalize = (value: string) => value.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim().replace(/ (?:optional|required)$/, '')
export const autofillInputEvents = new WeakSet<Event>()

function match(control: Control): Omit<Candidate, 'id' | 'group'> | undefined {
  if (control.value !== '' || control.matches(':disabled, [readonly], [aria-disabled=true]') ||
    control.closest('[inert], [aria-hidden=true]') || !control.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
    control.offsetWidth === 0 || control.offsetHeight === 0) return
  if (control instanceof HTMLInputElement && (!textTypes.has(control.type) || control.multiple)) return
  if (control instanceof HTMLSelectElement && control.multiple) return

  const labels = Array.from(control.labels ?? [], label => {
    const copy = label.cloneNode(true) as HTMLLabelElement
    copy.querySelectorAll('input, select, textarea, button').forEach(node => node.remove())
    return copy.textContent?.trim() ?? ''
  })
  const labelledBy = (control.getAttribute('aria-labelledby') ?? '').split(/\s+/)
    .map(id => document.getElementById(id)?.textContent?.trim() ?? '').filter(Boolean).join(' ')
  const words = [control.getAttribute('aria-label') ?? '', labelledBy, ...labels,
    control.getAttribute('placeholder') ?? '', control.name, control.id].filter(Boolean)
  const tokens = (control.getAttribute('autocomplete') ?? '').toLowerCase().trim().split(/\s+/)
  const hint = tokens.find(token => token && !generic.test(token))
  if ((hint && !hints.has(hint)) ||
    words.some(word => sensitive.test(normalize(word)) &&
      !(hint === 'postal-code' && ['pin code', 'pincode'].includes(normalize(word))))) return

  const labelKeys = [...new Set(words.flatMap(word => {
    const key = aliases.get(normalize(word))
    return key ? [key] : []
  }))]
  const key = hint ? hints.get(hint) : labelKeys.length === 1 ? labelKeys[0] : undefined
  if (!key) return
  if (control instanceof HTMLInputElement) {
    if ((control.type === 'date' && key !== 'dob') || (control.type === 'email' && key !== 'email') ||
      (control.type === 'tel' && key !== 'phone') || (control.type === 'number' && key !== 'age' && key !== 'postal_code')) return
    // Date widgets accept ISO dates. Free-text birthday fields can have ambiguous locale formats.
    if (key === 'dob' && control.type !== 'date') return
  }
  if (control instanceof HTMLTextAreaElement && key !== 'address1' && key !== 'address2' && key !== 'street_address') return
  if (control instanceof HTMLSelectElement) {
    if (!selectKeys.has(key) || control.options.length > 350) return
    const options = Array.from(control.options).filter(option => option.value && !option.hidden && !option.matches(':disabled'))
      .map(option => ({ label: option.label.slice(0, 120), value: option.value.slice(0, 160) }))
    return { label: words[0]?.slice(0, 100) ?? '', key, options }
  }
  return { label: words[0]?.slice(0, 100) ?? '', key }
}

function setValue(control: Control, value: string) {
  const prototype = control instanceof HTMLInputElement ? HTMLInputElement.prototype :
    control instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLTextAreaElement.prototype
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(control, value)
  const input = new Event('input', { bubbles: true, composed: true })
  autofillInputEvents.add(input)
  control.dispatchEvent(input)
  control.dispatchEvent(new Event('change', { bubbles: true }))
}

function fits(control: Control, value: string) {
  if (!value || value.length > 501) return false
  if (control instanceof HTMLSelectElement) {
    return Array.from(control.options).some(option => option.value === value && !option.hidden && !option.matches(':disabled'))
  }
  if (control.maxLength >= 0 && value.length > control.maxLength) return false
  const trial = control.cloneNode() as HTMLInputElement | HTMLTextAreaElement
  trial.value = value
  return trial.value === value && trial.validity.valid
}

export function installAutofill() {
  // Restrict Autofill to the top document and secure pages, plus local development forms.
  if (window.top !== window || (location.protocol !== 'https:' &&
    !(location.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)))) return
  let preview: { token: string; url: string; entries: Entry[] } | undefined
  let undo: { url: string; entries: { control: Control; value: string }[] } | undefined

  function scan(): AutofillScan {
    const groups = new Map(Array.from(document.forms, (form, index) => [form, index + 1]))
    const entries: Entry[] = []
    for (const control of document.querySelectorAll<Control>('input, select, textarea')) {
      const details = match(control)
      if (!details) continue
      const form = control.form
      const section = control.autocomplete.split(/\s+/).find(token => /^(shipping|billing)$/.test(token))
      const group = form ? `Form ${groups.get(form)}` : 'Page fields'
      entries.push({ control, field: { ...details, group: section ? group + ' · ' + section : group, id: entries.length } })
      if (entries.length >= 100) break
    }
    const token = crypto.randomUUID()
    preview = { token, url: location.href, entries }
    return { token, fields: entries.map(entry => entry.field), canUndo: undo?.url === location.href }
  }

  function fill(command: Extract<AutofillCommand, { kind: 'autofill-fill' }>): AutofillResult {
    const current = preview
    preview = undefined
    if (!current || current.token !== command.token || current.url !== location.href) {
      return { changed: 0, skipped: command.values.length }
    }
    const entries: { control: Control; value: string }[] = []
    for (const { id, value } of command.values) {
      const entry = current.entries[id]
      if (!entry || !entry.control.isConnected || JSON.stringify(match(entry.control)) !==
        JSON.stringify({ label: entry.field.label, key: entry.field.key, options: entry.field.options }) ||
        !fits(entry.control, value) || current.url !== location.href) continue
      setValue(entry.control, value)
      // A site may reject or replace the value during its own input handlers.
      if (entry.control.value === value) entries.push({ control: entry.control, value })
    }
    if (entries.length) undo = { url: current.url, entries }
    return { changed: entries.length, skipped: command.values.length - entries.length }
  }

  function restore(): AutofillResult {
    if (!undo || undo.url !== location.href) return { changed: 0, skipped: 0 }
    const { entries } = undo
    undo = undefined
    let changed = 0
    for (const { control, value } of entries) {
      if (!control.isConnected || control.value !== value || control.matches(':disabled, [readonly]')) continue
      if (control instanceof HTMLSelectElement && !Array.from(control.options).some(option => option.value === '')) continue
      setValue(control, '')
      if (control.value === '') changed++
    }
    return { changed, skipped: entries.length - changed }
  }

  chrome.runtime.onMessage.addListener((message: AutofillCommand, sender, reply) => {
    if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('popup.html')) return
    if (message?.kind === 'autofill-scan') reply(scan())
    if (message?.kind === 'autofill-fill') reply(fill(message))
    if (message?.kind === 'autofill-undo') reply(restore())
  })
}
