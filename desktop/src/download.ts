import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, stat, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { setTimeout as wait } from 'node:timers/promises'

export type Asset = { url: string; sha256: string; file: string; bytes?: number }
export type Transfer = { received: number; total: number; speed: number; eta: number | null }

export async function digest(path: string, signal?: AbortSignal): Promise<string> {
  const sum = createHash('sha256')
  for await (const bytes of createReadStream(path, { signal, highWaterMark: 1024 * 1024 })) sum.update(bytes)
  return sum.digest('hex')
}

export async function matches(path: string, asset: Asset, signal?: AbortSignal): Promise<boolean> {
  try {
    if (asset.bytes !== undefined && (await stat(path)).size !== asset.bytes) return false
    return (await digest(path, signal)) === asset.sha256.toLowerCase()
  }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error }
}

export async function download(asset: Asset, destination: string, signal: AbortSignal,
  progress: (value: Transfer) => void, fetcher: typeof fetch = fetch, status?: (detail: string) => void,
  alreadyChecked = false): Promise<void> {
  if (new URL(asset.url).protocol !== 'https:' || !/^[a-f\d]{64}$/i.test(asset.sha256)) throw new Error('This package has no trusted download or checksum.')
  signal.throwIfAborted()
  if (!alreadyChecked && await matches(destination, asset, signal)) {
    const size = (await stat(destination)).size
    progress({ received: size, total: size, speed: 0, eta: 0 })
    return
  }
  await mkdir(dirname(destination), { recursive: true })
  const partial = destination + '.part'
  for (let attempt = 0; attempt < 3; attempt++) {
    signal.throwIfAborted()
    const idle = new AbortController()
    const attemptSignal = AbortSignal.any([signal, idle.signal])
    let timeout: NodeJS.Timeout | undefined
    const activity = () => {
      clearTimeout(timeout)
      timeout = setTimeout(() => idle.abort(new Error('The download stopped receiving data.')), 45_000)
    }
    try {
      let offset = await stat(partial).then(item => item.size, () => 0)
      if (offset && (asset.bytes === undefined || offset === asset.bytes)) {
        if (await matches(partial, asset, signal)) { await rename(partial, destination); return }
        if (asset.bytes === offset) { await unlink(partial); offset = 0 }
      }
      if (asset.bytes !== undefined && offset > asset.bytes) { await unlink(partial); offset = 0 }
      status?.(attempt ? `Retrying ${asset.file} (${attempt + 1}/3)` : offset ? `Resuming ${asset.file}` : `Downloading ${asset.file}`)
      if (offset && asset.bytes) progress({ received: offset, total: asset.bytes, speed: 0, eta: null })
      activity()
      const response = await fetcher(asset.url, { signal: attemptSignal, headers: offset ? { Range: `bytes=${offset}-` } : {} })
      if ((!response.ok && response.status !== 416) || (response.url && new URL(response.url).protocol !== 'https:')) {
        await response.body?.cancel()
        throw new Error(`Download failed with HTTP ${response.status}.`)
      }
      if (response.status === 416 && offset) {
        await response.body?.cancel()
        await unlink(partial)
        throw new Error('The saved download has an invalid length.')
      }
      const range = response.headers.get('content-range')?.match(/^bytes (\d+)-\d+\/(\d+)$/)
      if (response.status === 206 && (!range || Number(range[1]) !== offset)) {
        await response.body?.cancel()
        throw new Error('The server returned the wrong byte range.')
      }
      if (!response.body) throw new Error('The download returned an empty response.')
      if (response.status === 200) offset = 0
      const total = range ? Number(range[2]) : Number(response.headers.get('content-length')) || asset.bytes || 0
      let received = offset
      let lastUpdate = 0
      const started = Date.now()
      const report = () => {
        const speed = (received - offset) * 1000 / Math.max(1, Date.now() - started)
        progress({ received, total, speed, eta: speed && total ? Math.max(0, (total - received) / speed) : null })
      }
      const counter = new Transform({ transform(chunk: Buffer, _encoding, next) {
        activity()
        received += chunk.length
        if (Date.now() - lastUpdate > 250) { report(); lastUpdate = Date.now() }
        next(null, chunk)
      } })
      await pipeline(Readable.from(response.body as unknown as AsyncIterable<Uint8Array>), counter,
        createWriteStream(partial, { flags: offset ? 'a' : 'w' }), { signal: attemptSignal })
      clearTimeout(timeout)
      if (total && received < total) throw new Error('The download ended early. The partial file was kept for resume.')
      status?.(`Verifying ${asset.file}`)
      if (!await matches(partial, asset, signal)) {
        await unlink(partial)
        throw new Error(`Checksum mismatch for ${asset.file}.`)
      }
      await rename(partial, destination)
      report()
      return
    } catch (error) {
      signal.throwIfAborted()
      if (attempt === 2) throw idle.signal.aborted ? idle.signal.reason : error
      await wait(500 * 2 ** attempt, undefined, { signal })
    } finally { clearTimeout(timeout) }
  }
}
