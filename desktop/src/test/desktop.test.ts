import { deepEqual, equal, ok, rejects, throws } from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, rmdir, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { extensionVersion, syncBrowserExtension } from '../browser-extension'
import { localCatalogPath } from '../catalog'
import { download } from '../download'
import { ManagedService, ServiceLog } from '../services'
import { SettingsStore, preferences } from '../settings'
import { adoptWheelPartial, chooseModelDirectory, model, ollamaModelDirectory } from '../setup'

async function temporary(): Promise<string> { return mkdtemp(join(tmpdir(), 'avid-desktop-test-')) }
async function tidy(root: string): Promise<void> {
  if (dirname(root) === tmpdir()) await rm(root, { recursive: true, force: true })
}

test('accepts copied local Word catalog paths and rejects paths outside this computer', () => {
  const share = '\\\\MY-PC\\word-catalog'
  equal(localCatalogPath(share, 'MY-PC'), share)
  equal(localCatalogPath(' "MY-PC/word-catalog/" ', 'MY-PC'), share)
  equal(localCatalogPath('//localhost/word-catalog', 'MY-PC'), '\\\\localhost\\word-catalog')
  equal(localCatalogPath('word-catalog (file://MY-PC/Users/Test%20User/word-catalog)', 'MY-PC'),
    '\\\\MY-PC\\Users\\Test User\\word-catalog')
  equal(localCatalogPath('file://localhost/word-catalog', 'MY-PC'), '\\\\localhost\\word-catalog')
  throws(() => localCatalogPath('\\\\OTHER-PC\\word-catalog', 'MY-PC'), /different computer/)
  throws(() => localCatalogPath('word-catalog (file://OTHER-PC/word-catalog)', 'MY-PC'), /different computer/)
  throws(() => localCatalogPath('C:\\word-catalog', 'MY-PC'), /Sharing tab/)
  throws(() => localCatalogPath('file:///C:/word-catalog', 'MY-PC'), /Sharing tab/)
  throws(() => localCatalogPath('\\\\localhost\\word-catalog\\..', 'MY-PC'), /shared folder path/)
  throws(() => localCatalogPath('file://localhost/word-catalog/%2e%2e', 'MY-PC'), /shared folder path/)
})

test('updates an already prepared extension and keeps a newer local version', async () => {
  const root = await temporary()
  try {
    const bundled = join(root, 'bundled')
    const staged = join(root, 'extension')
    await mkdir(bundled)
    await writeFile(join(bundled, 'manifest.json'), '{"version":"0.10.0"}')
    await writeFile(join(bundled, 'content.js'), '// new version')
    await syncBrowserExtension(bundled, staged)
    await rejects(stat(staged), { code: 'ENOENT' })
    await mkdir(staged)
    await writeFile(join(staged, 'manifest.json'), '{"version":"0.9.0"}')
    await syncBrowserExtension(bundled, staged)
    equal(await extensionVersion(staged), '0.10.0')
    equal(await readFile(join(staged, 'content.js'), 'utf8'), '// new version')
    await writeFile(join(staged, 'content.js'), '// same version')
    await syncBrowserExtension(bundled, staged)
    equal(await readFile(join(staged, 'content.js'), 'utf8'), '// same version')
    await syncBrowserExtension(bundled, staged, 'repair')
    equal(await readFile(join(staged, 'content.js'), 'utf8'), '// new version')
    await writeFile(join(staged, 'manifest.json'), '{"version":"0.11.0"}')
    await syncBrowserExtension(bundled, staged)
    equal(await extensionVersion(staged), '0.11.0')
  } finally { await tidy(root) }
})

test('retries an extension upgrade when publication stops before the manifest', async () => {
  const root = await temporary()
  try {
    const bundled = join(root, 'bundled')
    const staged = join(root, 'extension')
    await mkdir(bundled)
    await mkdir(join(staged, 'popup.html'), { recursive: true })
    await writeFile(join(bundled, 'manifest.json'), '{"version":"0.7.2"}')
    await writeFile(join(bundled, 'popup.html'), '<title>Avid</title>')
    await writeFile(join(staged, 'manifest.json'), '{"version":"0.7.1"}')
    await rejects(syncBrowserExtension(bundled, staged))
    equal(await extensionVersion(staged), '0.7.1')
    await rmdir(join(staged, 'popup.html'))
    await syncBrowserExtension(bundled, staged)
    equal(await extensionVersion(staged), '0.7.2')
    equal(await readFile(join(staged, 'popup.html'), 'utf8'), '<title>Avid</title>')
  } finally { await tidy(root) }
})

test('verifies and resumes a partial download', async () => {
  const root = await temporary()
  try {
    const path = join(root, 'file.zip')
    await writeFile(path + '.part', '1234')
    const sha256 = createHash('sha256').update('12345678').digest('hex')
    const headers: (string | null)[] = []
    const fetcher: typeof fetch = async (_url, request) => {
      headers.push(new Headers(request?.headers).get('range'))
      return new Response('5678', { status: 206, headers: { 'content-range': 'bytes 4-7/8' } })
    }
    await download({ file: 'file.zip', url: 'https://offline.invalid/test', sha256 }, path, new AbortController().signal, () => {}, fetcher)
    deepEqual(headers, ['bytes=4-'])
    equal(await readFile(path, 'utf8'), '12345678')
  } finally { await tidy(root) }
})

test('rejects an insecure source and honors a cancellation', async () => {
  const controller = new AbortController()
  controller.abort()
  const asset = { file: 'file.zip', url: 'https://offline.invalid/test', sha256: '0'.repeat(64) }
  await rejects(download(asset, join(tmpdir(), 'avid-aborted-test'), controller.signal, () => {}))
  await rejects(download({ ...asset, url: 'http://offline.invalid/test' }, join(tmpdir(), 'avid-insecure-test'), new AbortController().signal, () => {}), /trusted/)
})

test('reuses a verified package without fetching it', async () => {
  const root = await temporary()
  try {
    const path = join(root, 'file.zip')
    await writeFile(path, '12345678')
    const sha256 = createHash('sha256').update('12345678').digest('hex')
    const totals: number[] = []
    await download({ file: 'file.zip', url: 'https://offline.invalid/test', sha256, bytes: 8 }, path,
      new AbortController().signal, update => totals.push(update.received), async () => { throw new Error('Unexpected download') })
    deepEqual(totals, [8])
  } finally { await tidy(root) }
})

test('retries an early transfer with the saved bytes and reports resume progress', async () => {
  const root = await temporary()
  try {
    const path = join(root, 'file.zip')
    const sha256 = createHash('sha256').update('12345678').digest('hex')
    const requests: (string | null)[] = []
    const transfer: number[] = []
    const status: string[] = []
    const fetcher: typeof fetch = async (_url, request) => {
      const range = new Headers(request?.headers).get('range')
      requests.push(range)
      return range ? new Response('5678', { status: 206, headers: { 'content-range': 'bytes 4-7/8' } })
        : new Response('1234', { headers: { 'content-length': '8' } })
    }
    await download({ file: 'file.zip', url: 'https://offline.invalid/test', sha256, bytes: 8 }, path,
      new AbortController().signal, update => transfer.push(update.received), fetcher, detail => status.push(detail))
    deepEqual(requests, [null, 'bytes=4-'])
    ok(transfer.includes(4))
    equal(transfer.at(-1), 8)
    ok(status.some(detail => detail.startsWith('Retrying')))
    equal(await readFile(path, 'utf8'), '12345678')
  } finally { await tidy(root) }
})

test('adopts an old pip wheel and preserves an existing resumable download', async () => {
  const root = await temporary()
  try {
    const temp = join(root, 'temp')
    const packages = join(root, 'downloads')
    const pip = join(temp, 'pip-unpack-old')
    await mkdir(pip, { recursive: true })
    const wheel = { file: 'torch-test.whl', url: 'https://offline.invalid/test', sha256: '0'.repeat(64), bytes: 3 * 1024 ** 2 }
    const old = join(pip, wheel.file)
    const oldTime = new Date(Date.now() - 60_000)
    await writeFile(old, Buffer.alloc(2 * 1024 ** 2))
    await utimes(old, oldTime, oldTime)
    equal(await adoptWheelPartial(packages, temp, wheel), true)
    equal((await stat(join(packages, wheel.file + '.part'))).size, 2 * 1024 ** 2)
    equal(await adoptWheelPartial(packages, temp, wheel), false)
    const models = join(root, 'models')
    await mkdir(join(models, 't5-base-grammar-correction'), { recursive: true })
    equal(await chooseModelDirectory(models), models)
  } finally { await tidy(root) }
})

test('stores settings atomically and does not authorize renderer token replacement', async () => {
  const root = await temporary()
  try {
    const store = new SettingsStore(root)
    const initial = await store.read()
    const updated = preferences(initial, { profile: 'balanced', apiPort: 18281, login: true, token: 'injected' })
    await store.save(updated)
    const saved = await store.read()
    equal(saved.profile, 'balanced'); equal(saved.apiPort, 18281); equal(saved.login, true)
    equal(saved.token, initial.token); equal(saved.token.length, 43)
    equal(preferences(saved, { apiPort: 13 }).apiPort, 18281)
  } finally { await tidy(root) }
})

test('offers the intro to new installs without prompting existing users or showing it after repair', async () => {
  const root = await temporary()
  try {
    const store = new SettingsStore(root)
    equal((await store.read()).introSeen, false)
    await writeFile(join(root, 'settings.json'), JSON.stringify({ installed: 'light' }))
    equal((await store.read()).introSeen, true)
    const initial = await store.read()
    await writeFile(join(root, 'settings.json'), JSON.stringify({ installed: 'light', introPending: true }))
    equal((await store.read()).introSeen, false)
    await store.save({ ...initial, installed: null, introSeen: true })
    equal((await store.read()).introSeen, true)
  } finally { await tidy(root) }
})

test('reuses a complete external Ollama installation and rejects incomplete model files', async () => {
  const root = await temporary()
  try {
    const external = join(root, 'external')
    const models = join(root, 'avid')
    const [name, tag] = model.split(':')
    const manifests = join(external, 'manifests', 'registry.ollama.ai', 'library', name)
    const blobs = join(external, 'blobs')
    await mkdir(manifests, { recursive: true })
    await mkdir(blobs)
    const config = { digest: 'sha256:' + '1'.repeat(64), size: 2 }
    const layer = { digest: 'sha256:' + '2'.repeat(64), size: 3 }
    await writeFile(join(manifests, tag), JSON.stringify({ config, layers: [layer] }))
    await writeFile(join(blobs, config.digest.replace(':', '-')), '{}')
    equal(await ollamaModelDirectory(models, external), join(models, 'ollama'))
    await writeFile(join(blobs, layer.digest.replace(':', '-')), 'abc')
    equal(await ollamaModelDirectory(models, external), external)
  } finally { await tidy(root) }
})

test('a failed managed service hits the three-retry limit and can be stopped', async () => {
  const root = await temporary()
  try {
    const log = new ServiceLog(root, 150)
    const states: string[] = []
    const service = new ManagedService({ id: 'backend', args: [], cwd: root, probe: async () => false }, log,
      () => states.push(service.status.state), { poll: 1, retry: 1, start: 2 })
    await service.start()
    equal(service.status.state, 'error'); equal(service.status.retries, 3)
    equal(states.filter(state => state === 'retrying').length, 3)
    ok(log.tail('backend').includes('health check'))
    await service.stop()
    equal(service.status.state, 'stopped')
  } finally { await tidy(root) }
})

test('a listening service stays unready until warm-up completes and warms again after restart', async () => {
  const root = await temporary()
  let finish: (() => void) | undefined
  let preparations = 0
  const service = new ManagedService({ id: 'language', args: [], cwd: root, probe: async () => true,
    prepare: () => new Promise(resolve => {
      preparations++
      finish = () => resolve(true)
    }) }, new ServiceLog(root), () => {})
  try {
    for (const start of [() => service.start(), () => service.restart()]) {
      finish = undefined
      const starting = start()
      await new Promise(resolve => setImmediate(resolve))
      equal(service.status.state, 'starting')
      ok(finish)
      ;(finish as () => void)()
      await starting
      equal(service.status.state, 'ready')
    }
    equal(preparations, 2)
  } finally {
    await service.stop()
    await tidy(root)
  }
})
