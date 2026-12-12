import type { ReactNode } from 'react'
import {
  AllSetArtwork, BrandLockup, BrandMark, BrandVariant, BrandWordmark, EmptyDictionaryArtwork, EmptyHistoryArtwork,
  IssueMarker, LowDiskArtwork, MissingModelArtwork, NoInternetArtwork, NoIssuesArtwork, OfflineArtwork,
  ProgressShimmer, Spinner, ToneBadge, WelcomeArtwork, componentIcons, issueIcons, navigationIcons,
  serviceIcons, setupIcons, statusIcons, toneIcons, toolbarIcons, brandVariantNames, windowsPreviewNames, WindowsPreview,
} from './index'
import type { IconCollection } from './index'

function Gallery({ title, entries }: { title: string; entries: [string, ReactNode][] }) {
  return <section><h2>{title}</h2><div className="asset-gallery">{entries.map(([name, asset]) => (
    <figure key={name}>{asset}<figcaption>{name}</figcaption></figure>
  ))}</div></section>
}

function Icons({ title, collection }: { title: string; collection: IconCollection }) {
  return <Gallery title={title} entries={Object.entries(collection).map(([name, Icon]) => [name, <Icon size={24} />])} />
}

const illustrations = {
  Welcome: WelcomeArtwork, 'All set': AllSetArtwork, 'No issues': NoIssuesArtwork,
  'Empty dictionary': EmptyDictionaryArtwork, 'Empty history': EmptyHistoryArtwork,
  Offline: OfflineArtwork, 'Model missing': MissingModelArtwork, 'No internet': NoInternetArtwork, 'Low disk': LowDiskArtwork,
}

export default function AssetShowcase() {
  return <main className="asset-catalog"><h1>Avid asset showcase</h1>
    <div className="asset-catalog-columns">{(['light', 'dark'] as const).map(theme => (
      <div key={theme} className="asset-palette" data-theme={theme}><h2>{theme === 'light' ? 'Light' : 'Dark'} theme</h2>
        <Gallery title="Brand" entries={[
          ['Mark', <BrandMark width={26} height={26} />], ['Wordmark', <BrandWordmark width={50} height={28} />],
          ['Lockup', <BrandLockup width={74} height={25} />],
          ...brandVariantNames.filter(name => name.includes(theme) || name === 'favicon.svg')
            .map((name): [string, ReactNode] => [name, <BrandVariant name={name} width={68} />]),
        ]} />
        <Icons title="Navigation" collection={navigationIcons} />
        <Icons title="Setup steps" collection={setupIcons} />
        <Icons title="Components" collection={componentIcons} />
        <Icons title="Status" collection={statusIcons} />
        <Gallery title="Activity" entries={ [['Spinner', <Spinner size={24} />], ['Progress shimmer', <ProgressShimmer />]] } />
        <Gallery title="Issue markers" entries={Object.keys(issueIcons).map(type => [type, <IssueMarker type={type as keyof typeof issueIcons} />])} />
        <Icons title="Toolbar" collection={toolbarIcons} />
        <Gallery title="Tone badges" entries={Object.keys(toneIcons).map(tone => [tone, <ToneBadge tone={tone} />])} />
        <Icons title="Services" collection={serviceIcons} />
        <Gallery title="Illustrations" entries={Object.entries(illustrations).map(([name, Art]) => [name, <Art className="asset-art" />])} />
        <Gallery title="Windows assets" entries={windowsPreviewNames
          .filter(name => !name.startsWith('tray-') || name.includes(`-${theme}-`))
          .map(name => [name, <WindowsPreview name={name} />])} />
      </div>
    ))}</div>
  </main>
}
