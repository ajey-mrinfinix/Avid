import type { ComponentType, SVGProps } from 'react'
import {
  Activity, BookOpen, BookPlus, Check, CircleAlert, CircleHelp, Clock3, CloudDownload, Copy, Expand,
  FileCheck2, FileText, Gauge, HardDriveDownload, Info, Laptop, LoaderCircle, Maximize2, MessageCircle,
  Minus, Pause, Play, Puzzle, Redo2, RotateCw, ScanText, Settings2, Shrink, Smile, Sparkles, SpellCheck,
  Undo2, WifiOff, X,
} from 'lucide-react'
import type { LucideIcon, LucideProps } from 'lucide-react'
import geometry from './brand/geometry.json'

export type AssetIconProps = LucideProps

function icon(Icon: LucideIcon) {
  return function AssetIcon(props: AssetIconProps) {
    return <Icon aria-hidden="true" strokeWidth={1.75} {...props} />
  }
}

export function BrandMark(props: SVGProps<SVGSVGElement>) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" {...props}>
    <path d={geometry.nib} fillRule="evenodd" />
  </svg>
}

export function BrandWordmark(props: SVGProps<SVGSVGElement>) {
  return <svg aria-hidden="true" viewBox="0 0 43 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" {...props}>
    <path d={geometry.word} />
  </svg>
}

export function BrandLockup(props: SVGProps<SVGSVGElement>) {
  return <svg aria-hidden="true" viewBox="0 0 72 24" {...props}>
    <path d={geometry.nib} fill="currentColor" fillRule="evenodd" />
    <path d={geometry.word} transform="translate(28)" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}

export const navigationIcons = {
  Editor: icon(FileText), Dashboard: icon(Activity), Dictionary: icon(BookOpen), Extensions: icon(Puzzle),
  Settings: icon(Settings2), About: icon(Info),
}

export const setupIcons = {
  System: icon(Laptop), Download: icon(CloudDownload), Install: icon(HardDriveDownload),
  Verify: icon(FileCheck2), Done: icon(Check),
}

function componentGlyph(path: string) {
  return function ComponentGlyph({ size = 24, ...props }: AssetIconProps) {
    return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d={path} />
    </svg>
  }
}

export const componentIcons = {
  Python: componentGlyph('M8 5 3 12l5 7m8-14 5 7-5 7m-3-14-2 14'),
  Java: componentGlyph('M4 6h16v12H4zM8 10l3 2-3 2m5 0h3'),
  LanguageTool: componentGlyph('M5 17 9 6l4 11m-6.5-4h5m3.5 1 2.5 2.5L21 12'),
  Ollama: componentGlyph('M4 5h16v11H9l-5 3Zm4 6h1m2.5 0h1m2.5 0h1'),
  GPU: componentGlyph('M5 6h14v11H5zM2 9h3m-3 5h3m14-5h3m-3 5h3M8 17v3m4-3v3m4-3v3M9 9h6v5H9z'),
  LanguageModel: componentGlyph('M12 3 4 7v9l8 5 8-5V7Zm0 4v10M8 9l4 3 4-3m-8 6 4-3 4 3'),
  Dictionary: componentGlyph('M6 4h13v15H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm1 0v15m3-10h5m-5 4h5'),
}

export const statusIcons = {
  Success: icon(Check), Warning: icon(CircleAlert), Error: icon(X), Pending: icon(Clock3),
}

export const issueIcons = {
  spelling: icon(SpellCheck), grammar: icon(ScanText), punctuation: icon(Minus),
  style: icon(Sparkles), clarity: icon(CircleHelp),
}

export const toolbarIcons = {
  Rewrite: icon(Sparkles), Shorten: icon(Shrink), Expand: icon(Expand), Formal: icon(FileCheck2),
  Casual: icon(MessageCircle), Friendly: icon(Smile), Confident: icon(Maximize2), Accept: icon(Check),
  Dismiss: icon(X), Dictionary: icon(BookPlus), Copy: icon(Copy), Undo: icon(Undo2), Redo: icon(Redo2),
}

export const toneIcons = {
  formal: toolbarIcons.Formal, casual: toolbarIcons.Casual, friendly: toolbarIcons.Friendly,
  confident: toolbarIcons.Confident, neutral: icon(Minus), urgent: icon(Gauge),
}

export const serviceIcons = {
  Running: icon(Play), Stopped: icon(Pause), Restarting: icon(RotateCw), Unreachable: icon(WifiOff),
}

export function Spinner(props: AssetIconProps) {
  return <LoaderCircle className="asset-spinner" strokeWidth={1.75} aria-hidden="true" {...props} />
}

export type IconCollection = Record<string, ComponentType<AssetIconProps>>
