export type IssueType = 'spelling' | 'grammar' | 'punctuation' | 'style' | 'clarity'
export type Language = 'en-US' | 'en-GB' | 'en-IN'
export type RewriteMode = 'fix' | 'shorten' | 'expand' | 'formal' | 'casual' | 'friendly' | 'confident'

export interface Issue {
  id: string
  start: number
  end: number
  type: IssueType
  message: string
  suggestions: string[]
  rule_id: string
  severity: 'error' | 'warning' | 'info'
}

export interface Stats {
  word_count: number
  sentence_count: number
  reading_time_minutes: number
  average_sentence_length: number | null
  flesch_reading_ease: number | null
  flesch_kincaid_grade: number | null
}

export interface Goals {
  audience: string
  formality: string
  domain: string
}

export interface CheckResult {
  issues: Issue[]
  stats: Stats
}

export interface Tone {
  label: string
  confidence: number
}

export const defaultGoals: Goals = { audience: 'general', formality: 'neutral', domain: 'general' }

function apiUrl(path: string) {
  if (window.location.protocol === 'avid:') return new URL('/api' + path, window.location.href)
  const base = new URL(import.meta.env.VITE_AVID_API_URL || 'http://127.0.0.1:8000')
  if (
    !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) ||
    !['http:', 'https:'].includes(base.protocol) ||
    base.username || base.password || base.pathname !== '/' || base.search || base.hash
  ) {
    throw new Error('Avid requires a loopback API URL.')
  }
  return new URL(path, base)
}

async function request(path: string, body?: object, signal?: AbortSignal) {
  let response: Response
  try {
    response = await fetch(apiUrl(path), {
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      redirect: 'error',
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error('The local Avid API is unreachable. Start the Avid backend and try again.', { cause: error })
  }

  if (!response.ok) {
    const error = await response.json().catch(() => null)
    const message = typeof error?.detail === 'string' ? error.detail : 'Avid could not process this request.'
    throw new Error(message)
  }
  return response
}

export const health = async (signal?: AbortSignal): Promise<{ status: string }> =>
  (await request('/health', undefined, signal)).json()

export const check = async (
  text: string, language: Language, goals: Goals, signal: AbortSignal, deep = false,
): Promise<CheckResult> => (await request(deep ? '/check?deep=true' : '/check', { text, language, goals }, signal)).json()

export const tone = async (text: string, signal: AbortSignal): Promise<{ tones: Tone[] }> =>
  (await request('/tone', { text, top_k: 1 }, signal)).json()

export async function addToDictionary(word: string, asName = false) {
  await request(asName ? '/dictionary/names' : '/dictionary', { word })
}

export type RewriteProgress =
  | { kind: 'token' | 'variant'; index: number; text: string }
  | { kind: 'reset'; index: number }
  | { kind: 'variant_error'; index: number; detail: string }

type RewriteEvent =
  | RewriteProgress
  | { kind: 'done'; count: number }
  | { kind: 'error'; detail: string }

function readEvent(frame: string): RewriteEvent | null {
  const lines = frame.split(/\r?\n/)
  const kind = lines.find(line => line.startsWith('event:'))?.slice(6).trim()
  const data = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n')
  if (!kind || !data) return null
  return { ...JSON.parse(data), kind } as RewriteEvent
}

export async function rewrite(
  text: string, mode: RewriteMode, variants: 1 | 3, signal: AbortSignal,
  update: (event: RewriteProgress) => void,
) {
  const response = await request('/rewrite', { text, mode, variants, stream: true }, signal)
  if (!response.body) throw new Error('Avid did not return a rewrite stream.')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) throw new Error('The rewrite stopped before it finished.')
      pending += value
      const frames = pending.split(/\r?\n\r?\n/)
      pending = frames.pop() ?? ''
      for (const frame of frames) {
        const event = readEvent(frame)
        if (!event) continue
        if (event.kind === 'error') throw new Error(event.detail)
        if (event.kind === 'done') return
        update(event)
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
