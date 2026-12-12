import type { ImgHTMLAttributes } from 'react'

export type BrandVariantName = `${'mark' | 'wordmark' | 'lockup'}-${'light' | 'dark'}.svg` | 'favicon.svg'
export type WindowsPreviewName =
  | 'app-icon.png'
  | `app-${16 | 24 | 32 | 48 | 64 | 128 | 256}.png`
  | `tray-${'idle' | 'checking' | 'checking-alt' | 'paused' | 'error'}-${'light' | 'dark'}-${16 | 32}.png`
  | 'installerSidebar.png'
  | 'installerHeader.png'

function byFilename(files: Record<string, string>) {
  return Object.fromEntries(Object.entries(files).map(([file, path]) => [file.split('/').at(-1)!, path]))
}

const svg = byFilename(import.meta.glob<string>('./brand/*.svg', { eager: true, query: '?url', import: 'default' }))
const png = byFilename(import.meta.glob<string>('../../../electron/resources/{app-icon.png,preview/*.png,tray/*.png}', {
  eager: true, query: '?url', import: 'default',
}))

export const brandVariantNames = Object.keys(svg) as BrandVariantName[]
export const windowsPreviewNames = Object.keys(png) as WindowsPreviewName[]

type PreviewProps<T> = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { name: T }

export function BrandVariant({ name, ...props }: PreviewProps<BrandVariantName>) {
  return <img src={svg[name]} alt="" {...props} />
}

export function WindowsPreview({ name, ...props }: PreviewProps<WindowsPreviewName>) {
  return <img src={png[name]} alt="" {...props} />
}
