import { execFile } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { access, mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const officeId = '{e1a4f907-34b9-48ec-8341-c18831e79e2f}'
const catalogKey = `HKCU\\Software\\Microsoft\\Office\\16.0\\WEF\\TrustedCatalogs\\${officeId}`
const command = (name: string, args: string[]) => run(name, args, { windowsHide: true, timeout: 15000 })
const exists = (path: string) => access(path).then(() => true, () => false)

export function localCatalogPath(value: string, computer = hostname()): string {
  const copied = value.trim().replace(/^"([^"]+)"$/, '$1').trim()
  const link = /\((file:\/\/[^)\r\n]+)\)$/i.exec(copied)?.[1] ?? copied
  let path = link.replaceAll('/', '\\')
  if (/^file:/i.test(link)) {
    const share = /^file:\/\/([^/\\]+)(\/.+)$/i.exec(link)
    if (!share) throw new Error('Copy the Network Path from the word-catalog folder’s Sharing tab.')
    try {
      path = (share[1] + decodeURIComponent(share[2])).replaceAll('/', '\\')
    } catch {
      throw new Error('Windows copied an incomplete folder link. Copy the Network Path again.')
    }
  }
  if (/^[a-z]:/i.test(path)) {
    throw new Error('Copy the Network Path from the word-catalog folder’s Sharing tab.')
  }
  const segments = path.replace(/^\\+|\\+$/g, '').split('\\')
  const [server, ...folders] = segments
  if (folders.length === 0 || folders.some(part => !/^[\p{L}\p{N} _.$-]+$/u.test(part) || part === '.' || part === '..')) {
    throw new Error('Enter the shared folder path, for example \\\\localhost\\word-catalog.')
  }
  if (!['localhost', computer.toLowerCase()].includes(server.toLowerCase())) {
    throw new Error('This path names a different computer. Copy the Network Path from the folder’s Sharing tab on this PC.')
  }
  const normalized = '\\\\' + segments.join('\\')
  if (normalized.length > 260) throw new Error('The shared folder path is too long for Word’s catalog. Use a shorter share name.')
  return normalized
}

export class WordCatalog {
  readonly directory: string
  readonly manifest: string
  private readonly ca: string
  private readonly cert: string
  private readonly key: string
  private readonly record: string

  constructor(root: string, private readonly source: string,
    private readonly certificates: typeof import('office-addin-dev-certs')) {
    this.directory = join(root, 'word-catalog')
    this.manifest = join(this.directory, 'Avid-manifest.xml')
    const tls = join(root, 'word-certificates')
    this.ca = join(tls, 'ca.crt')
    this.cert = join(tls, 'localhost.crt')
    this.key = join(tls, 'localhost.key')
    this.record = join(tls, 'catalog.json')
  }

  private async rootCertificate() {
    return readFile(this.ca).then(bytes => new X509Certificate(bytes), () => null)
  }

  async status() {
    const ca = await this.rootCertificate()
    const leaf = await readFile(this.cert).then(bytes => new X509Certificate(bytes), () => null)
    const expires = leaf ? Date.parse(leaf.validTo) : null
    const trusted = Boolean(ca && expires && expires > Date.now() && leaf?.verify(ca.publicKey) &&
      await command('certutil.exe', ['-user', '-store', 'Root', ca.fingerprint.replaceAll(':', '')]).then(() => true, () => false))
    const registered = await command('reg.exe', ['query', catalogKey, '/v', 'Url']).then(() => true, () => false)
    return { trusted, expires, registered, staged: await exists(this.manifest), folder: this.directory }
  }

  async installCertificate() {
    await mkdir(join(this.directory, '..', 'word-certificates'), { recursive: true })
    const current = await this.status()
    if (current.trusted && current.expires! - Date.now() > 30 * 86400_000) return
    const prior = await this.rootCertificate()
    if (prior) await this.removeCertificate(prior)
    await this.certificates.generateCertificates(this.ca, this.cert, this.key, 90, ['localhost', '127.0.0.1'])
    await this.certificates.installCaCertificate(this.ca, false)
    if (!(await this.status()).trusted) throw new Error('Windows did not trust the Avid localhost certificate.')
  }

  async tls() {
    const [cert, key] = await Promise.all([readFile(this.cert), readFile(this.key)])
    return { cert, key }
  }

  async stage() {
    await mkdir(this.directory, { recursive: true })
    await writeFile(this.manifest, await readFile(this.source))
    return this.manifest
  }

  async register(share: string, confirm: () => Promise<boolean>): Promise<boolean> {
    const url = localCatalogPath(share)
    if (!await confirm()) return false
    const manifest = await this.stage()
    const entries = await readdir(url).catch(() => {
      throw new Error('Windows could not open this share. Open the Network Path in File Explorer to check that the word-catalog folder is shared with your account.')
    })
    const sharedManifest = join(url, 'Avid-manifest.xml')
    if (!(await readFile(sharedManifest).catch(() => Buffer.alloc(0))).equals(await readFile(manifest))) {
      throw new Error('The share must point to the Avid folder containing Avid-manifest.xml.')
    }
    if (entries.some(file => file.toLowerCase().endsWith('.xml') && file.toLowerCase() !== 'avid-manifest.xml')) {
      throw new Error('Use a dedicated Avid share containing only the Avid add-in manifest.')
    }
    await writeFile(this.record, JSON.stringify({ url }))
    try {
      await command('reg.exe', ['add', catalogKey, '/v', 'Id', '/t', 'REG_SZ', '/d', officeId, '/f'])
      await command('reg.exe', ['add', catalogKey, '/v', 'Url', '/t', 'REG_SZ', '/d', url, '/f'])
      await command('reg.exe', ['add', catalogKey, '/v', 'Flags', '/t', 'REG_DWORD', '/d', '1', '/f'])
    } catch (error) {
      await command('reg.exe', ['delete', catalogKey, '/f']).catch(() => {})
      throw error
    }
    return true
  }

  private async removeCertificate(ca: X509Certificate) {
    const fingerprint = ca.fingerprint.replaceAll(':', '')
    const installed = await command('certutil.exe', ['-user', '-store', 'Root', fingerprint]).then(() => true, () => false)
    if (installed) await command('certutil.exe', ['-user', '-delstore', 'Root', fingerprint])
  }

  async remove() {
    const keyExists = await command('reg.exe', ['query', catalogKey]).then(() => true, () => false)
    if (keyExists && await exists(this.record)) await command('reg.exe', ['delete', catalogKey, '/f'])
    const ca = await this.rootCertificate()
    if (ca) await this.removeCertificate(ca)
    for (const file of [this.manifest, this.ca, this.cert, this.key, this.record]) {
      if (await exists(file)) await unlink(file)
    }
  }
}
