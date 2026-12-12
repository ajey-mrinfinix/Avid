import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative } from 'node:path'

type Mode = 'upgrade' | 'prepare' | 'repair'

export async function extensionVersion(folder: string): Promise<string | null> {
  try {
    const manifest = JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8')) as { version?: unknown } | null
    const version = manifest?.version
    return typeof version === 'string' && /^\d+(?:\.\d+){0,3}$/.test(version) ? version : null
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error instanceof SyntaxError) return null
    throw error
  }
}

function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  for (let i = 0; i < 4; i++) {
    const delta = (left[i] ?? 0) - (right[i] ?? 0)
    if (delta) return delta
  }
  return 0
}

export async function syncBrowserExtension(bundled: string, staged: string, mode: Mode = 'upgrade'): Promise<void> {
  const directory = await lstat(staged).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
  if (directory && !directory.isDirectory()) throw new Error('The local extension folder is unavailable.')
  if (!directory && mode === 'upgrade') return

  const next = await extensionVersion(bundled)
  if (!next) throw new Error('The bundled browser extension has no valid manifest.')
  const previous = await extensionVersion(staged)
  const change = previous ? compareVersions(next, previous) : 1
  if (change < 0 || (change === 0 && mode !== 'repair')) return

  const entries = await readdir(bundled, { recursive: true, withFileTypes: true })
  const files = await Promise.all(entries.filter(entry => entry.isFile()).map(async entry => {
    const path = join(entry.parentPath, entry.name)
    return { name: relative(bundled, path), bytes: await readFile(path) }
  }))
  const manifest = files.find(file => file.name === 'manifest.json')
  if (!manifest) throw new Error('The bundled browser extension has no manifest file.')
  await mkdir(staged, { recursive: true })
  const root = await realpath(staged)
  // Publish the manifest last. An interrupted copy keeps the old version eligible for a retry.
  for (const file of [...files.filter(file => file !== manifest), manifest]) {
    const target = join(root, file.name)
    const folder = dirname(target)
    await mkdir(folder, { recursive: true })
    const location = relative(root, await realpath(folder))
    if (location.startsWith('..') || isAbsolute(location)) throw new Error('An extension subfolder points outside the local extension folder.')
    const temporary = join(folder, `.avid-update-${randomUUID()}.tmp`)
    await writeFile(temporary, file.bytes, { flag: 'wx' })
    try { await rename(temporary, target) }
    finally { await unlink(temporary).catch(() => {}) }
  }
}
