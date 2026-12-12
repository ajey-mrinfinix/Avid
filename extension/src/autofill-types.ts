export const presetFields = {
  name: 'Full name',
  given_name: 'First name',
  family_name: 'Last name',
  dob: 'Date of birth',
  email: 'Email',
  phone: 'Mobile or phone',
  address1: 'Address line 1',
  address2: 'Address line 2',
  city: 'City or town',
  region: 'State or province',
  postal_code: 'Postal code',
  country: 'Country',
  country_code: 'Country code (two letters)',
} as const

export type PresetField = keyof typeof presetFields
export type Preset = { id: string; label: string; fields: Partial<Record<PresetField, string>> }
export type FieldKey = PresetField | 'age' | 'street_address'
export type Candidate = { id: number; group: string; label: string; key: FieldKey; options?: { label: string; value: string }[] }
export type AutofillScan = { token: string; fields: Candidate[]; canUndo: boolean }
export type AutofillCommand = { kind: 'autofill-scan' } | { kind: 'autofill-undo' } |
  { kind: 'autofill-fill'; token: string; values: { id: number; value: string }[] }
export type AutofillResult = { changed: number; skipped: number }
