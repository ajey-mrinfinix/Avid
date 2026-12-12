import { defaultGoals } from './api'
import type { JSONContent } from '@tiptap/core'
import type { Goals, IssueType, Language, RewriteMode } from './api'

export const issueLabels: Record<IssueType, string> = {
  spelling: 'Spelling', grammar: 'Grammar', punctuation: 'Punctuation', style: 'Style', clarity: 'Clarity',
}
export const languages: [Language, string][] = [
  ['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['en-IN', 'English (India)'],
]
export const modes: [RewriteMode, string][] = [
  ['fix', 'Fix writing'], ['shorten', 'Shorten'], ['expand', 'Expand'], ['formal', 'Make formal'],
  ['casual', 'Make casual'], ['friendly', 'Make friendly'], ['confident', 'Make confident'],
]

export interface Draft {
  title: string
  text: string
  document?: JSONContent
  language: Language
  goals: Goals
  theme: 'light' | 'dark'
}

export interface Selection {
  from: number
  to: number
  text: string
}

const sample = `Hi team,

I wanted to share a quick update on our neighbourhood reading room. The first event was organised by the volunteers, and several memebers brought books to share.

At this point in time, we really need to decide how often to meet. I think a saturday morning would work well, but I’d love to hear what works for everyone.

Thanks for making this happen!`

export const storageKey = 'avid.writing-desk.v1'

export function loadDraft(): Draft {
  const defaults: Draft = {
    title: 'Untitled draft', text: sample, language: 'en-US', goals: defaultGoals, theme: 'light',
  }
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Partial<Draft> | null
    if (!value) return defaults
    return {
      title: typeof value.title === 'string' ? value.title : defaults.title,
      text: typeof value.text === 'string' ? value.text : defaults.text,
      document: value.document?.type === 'doc' ? value.document : undefined,
      language: languages.some(([code]) => code === value.language) ? value.language! : defaults.language,
      goals: {
        audience: typeof value.goals?.audience === 'string' ? value.goals.audience : defaultGoals.audience,
        formality: typeof value.goals?.formality === 'string' ? value.goals.formality : defaultGoals.formality,
        domain: typeof value.goals?.domain === 'string' ? value.goals.domain : defaultGoals.domain,
      },
      theme: value.theme === 'dark' ? 'dark' : 'light',
    }
  } catch {
    return defaults
  }
}
