export const LANGUAGES = ['en-US', 'en-GB', 'en-IN'] as const
export type Language = typeof LANGUAGES[number]
export type Kind = 'spelling' | 'grammar' | 'punctuation' | 'style' | 'clarity'
export const REWRITE_MODES = {
  fix: 'Fix writing', shorten: 'Shorten', expand: 'Expand', formal: 'Make formal',
  casual: 'Make casual', friendly: 'Make friendly', confident: 'Make confident',
} as const
export type RewriteMode = keyof typeof REWRITE_MODES
export const REWRITE_LIMIT = 2800
export type RewriteRequest = { kind: 'start'; text: string; mode: RewriteMode; variants: 1 | 3 }
export type RewriteEvent =
  | { kind: 'token'; index: number; text: string }
  | { kind: 'reset'; index: number }
  | { kind: 'variant_error'; index: number; detail: string }
  | { kind: 'variant'; text: string }
  | { kind: 'done' }
  | { kind: 'error'; detail: string }

export const labels: Record<Kind, string> = {
  spelling: 'Spelling', grammar: 'Grammar', punctuation: 'Punctuation', style: 'Style', clarity: 'Clarity',
}

export interface Issue {
  id: string
  start: number
  end: number
  type: Kind
  message: string
  suggestions: string[]
  rule_id: string
}

export interface Settings {
  enabled: boolean
  language: Language
  blocked: string[]
  policy?: Policy
}
export type Preferences = { underlines: boolean; rewrite: boolean; tone: boolean; auto_check: boolean; language: Language | null;
  goals: { audience: string; formality: string; domain: string } | null }
export type Policy = { allow_only: boolean; sites: Record<string, { enabled: boolean | null }>; preferences: Record<'browser' | 'word', Preferences> }

export const defaults: Settings = { enabled: true, language: 'en-US', blocked: [] }

export async function getSettings(): Promise<Settings> {
  const raw = await chrome.storage.local.get({ ...defaults, policy: null as Policy | null })
  return {
    enabled: raw.enabled !== false,
    language: LANGUAGES.find(option => option === raw.language) ?? defaults.language,
    blocked: Array.isArray(raw.blocked) ? raw.blocked.filter((entry): entry is string => typeof entry === 'string') : [],
    policy: raw.policy && typeof raw.policy === 'object' && 'preferences' in raw.policy ? raw.policy as Policy : undefined,
  }
}

export function siteEnabled(settings: Settings, domain: string): boolean {
  return settings.policy?.sites[domain]?.enabled ?? (!settings.policy?.allow_only && !settings.blocked.includes(domain))
}

export function siteOf(value: string | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.hostname : null
  } catch {
    return null
  }
}

export function excluded(value: string): boolean {
  const url = new URL(value)
  return (url.hostname === 'docs.google.com' && /^\/document(?:\/|$)/.test(url.pathname)) ||
    ((url.hostname === '127.0.0.1' || url.hostname === 'localhost') && url.port === '5173')
}

export type Message =
  | { kind: 'check'; text: string }
  | { kind: 'cancel' }
  | { kind: 'health' }
  | { kind: 'demo'; text: string }
  | { kind: 'heartbeat' }
  | { kind: 'pair'; code: string }
  | { kind: 'site'; domain: string; enabled: boolean }
  | { kind: 'allow-name'; word: string }

export type CheckReply = { ok: true; issues: Issue[]; tone?: string; underlines?: boolean } | { ok: false; message?: string }
export type HealthReply = { status: 'ok' | 'degraded' | 'offline' | 'unpaired' }
export type NameReply = { ok: boolean; message?: string }
