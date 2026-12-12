import type { ComponentType, ReactNode } from 'react'
import { issueIcons, toneIcons } from './icons'
import type { IllustrationProps } from './illustrations'

export function EmptyState({ title, description, action, artwork: Artwork }: {
  title: string
  description?: string
  action?: ReactNode
  artwork: ComponentType<IllustrationProps>
}) {
  return <div className="asset-empty"><Artwork /><strong>{title}</strong>
    {description && <p>{description}</p>}{action}</div>
}

export function IssueMarker({ type }: { type: keyof typeof issueIcons }) {
  const Icon = issueIcons[type]
  return <span className={`asset-issue asset-issue-${type}`}><Icon size={13} /></span>
}

export function ToneBadge({ tone, confidence }: { tone: string; confidence?: number }) {
  const Icon = Object.hasOwn(toneIcons, tone) ? toneIcons[tone as keyof typeof toneIcons] : toneIcons.neutral
  return <strong className="tone-badge asset-tone" title={confidence === undefined ? undefined : `${Math.round(confidence * 100)}% confidence`}>
    <Icon size={14} /> {tone}
  </strong>
}

export function ProgressShimmer() {
  return <span className="asset-shimmer" aria-hidden="true"><span /></span>
}
