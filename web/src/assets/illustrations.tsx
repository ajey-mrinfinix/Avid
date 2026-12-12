import type { ReactNode, SVGProps } from 'react'

export type IllustrationProps = SVGProps<SVGSVGElement>

function Scene({ children, ...props }: IllustrationProps) {
  return <svg viewBox="0 0 240 180" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <circle cx="119" cy="86" r="66" fill="var(--asset-wash)" stroke="none" />
    <path d="M35 146h34m108 0h27M53 59v12m-6-6h12m130 31v12m-6-6h12" stroke="var(--asset-detail)" />
    {children}
  </svg>
}

function Document() {
  return <>
    <path d="M78 30h63l25 25v76a9 9 0 0 1-9 9H78a9 9 0 0 1-9-9V39a9 9 0 0 1 9-9Z" fill="var(--asset-surface)" />
    <path d="M141 30v18a7 7 0 0 0 7 7h18M88 66h38m-38 14h55m-55 14h44m-44 14h30" stroke="var(--asset-detail)" />
  </>
}

export function WelcomeArtwork(props: IllustrationProps) {
  return <Scene {...props}><Document />
    <path d="M88 85q4-5 8 0t8 0t8 0t8 0m-32 14q4-5 8 0t8 0t8 0" stroke="var(--asset-error)" />
    <rect x="116" y="92" width="86" height="44" rx="9" fill="var(--asset-surface)" stroke="var(--asset-detail)" />
    <path d="m128 112 4 4 8-8m10 4h35m-35 8h24" stroke="var(--asset-accent-ink)" />
  </Scene>
}

function StatusArtwork({ symbol, children, ...props }: IllustrationProps & { symbol: ReactNode }) {
  return <Scene {...props}>{children}
    <circle cx="161" cy="113" r="25" fill="var(--asset-wash)" stroke="var(--asset-accent-ink)" />
    <g transform="translate(149 101)" stroke="var(--asset-accent-ink)">{symbol}</g>
  </Scene>
}

export function NoIssuesArtwork(props: IllustrationProps) {
  return <StatusArtwork {...props} symbol={<path d="m5 12 5 5 10-11" />}><Document /></StatusArtwork>
}
export function EmptyDictionaryArtwork(props: IllustrationProps) {
  return <StatusArtwork {...props} symbol={<path d="M12 5v14M5 12h14" />}>
    <path d="M117 63Q91 46 67 55v67q27-7 50 10 24-17 50-10V55q-26-9-50 8Zm0 0v69M81 73q11-2 22 4m-22 10q11-2 22 4" fill="var(--asset-surface)" />
  </StatusArtwork>
}
export function EmptyHistoryArtwork(props: IllustrationProps) {
  return <StatusArtwork {...props} symbol={<path d="M12 5v8h6" />}>
    <rect x="67" y="42" width="97" height="80" rx="11" fill="var(--asset-surface)" />
    <path d="M82 64h62M82 82h51m-51 18h29" stroke="var(--asset-detail)" />
  </StatusArtwork>
}
export function OfflineArtwork(props: IllustrationProps) {
  return <StatusArtwork {...props} symbol={<path d="M5 12h14" />}>
    <rect x="63" y="52" width="110" height="28" rx="7" fill="var(--asset-surface)" />
    <rect x="63" y="91" width="110" height="28" rx="7" fill="var(--asset-surface)" />
    <path d="M80 66h5m-5 39h5m12-39h53m-53 39h29" stroke="var(--asset-detail)" />
  </StatusArtwork>
}
export function MissingModelArtwork(props: IllustrationProps) {
  return <StatusArtwork {...props} symbol={<path d="M12 4v15m-5-5 5 5 5-5" />}>
    <path d="M67 69 116 43l48 26v48l-48 25-49-25Zm0 0 49 26 48-26m-48 26v47m-24-86 49 26" fill="var(--asset-surface)" />
  </StatusArtwork>
}
export function NoInternetArtwork(props: IllustrationProps) {
  return <StatusArtwork {...props} symbol={<path d="m6 6 12 12M6 18 18 6" />}>
    <path d="M62 68a77 77 0 0 1 112 0M79 87a53 53 0 0 1 78 0m-60 17a27 27 0 0 1 42 0m-21 17v1" stroke="var(--asset-accent-ink)" />
  </StatusArtwork>
}
export function LowDiskArtwork(props: IllustrationProps) {
  return <StatusArtwork {...props} symbol={<path d="M12 6v7m0 4v1" />}>
    <path d="M77 54h81l17 43v21a9 9 0 0 1-9 9H69a9 9 0 0 1-9-9V97Zm-17 43h115m-95 14h10m10 0h7" fill="var(--asset-surface)" />
  </StatusArtwork>
}

export function AllSetArtwork(props: IllustrationProps) {
  return <Scene {...props} className={`asset-all-set ${props.className ?? ''}`}>
    <path className="asset-rays" d="M120 20v16m48 6-11 12m31 34h-16m-14 34 11 12m-49 7v16m-48-23 12-12M52 88h16m4-46 12 12" stroke="var(--asset-accent-ink)" />
    <circle cx="120" cy="88" r="37" fill="var(--asset-surface)" stroke="var(--asset-accent-ink)" />
    <path className="asset-check" d="m102 88 13 13 25-27" pathLength="1" stroke="var(--asset-success)" strokeWidth="4" />
  </Scene>
}
