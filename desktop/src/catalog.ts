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

  async register(share: string) {
    const segments = share.trim().replace(/\\+$/, '').split('\\')
    if (segments[0] !== '' || segments[1] !== '' || !['localhost', hostname().toLowerCase()].includes(segments[2]?.toLowerCase())
        || segments.length < 4 || segments.slice(3).some(part => !/^[\p{L}\p{N} _.$-]+$/u.test(part) || part === '.' || part === '..')) {
      throw new Error('Share the Avid catalog folder on this PC and enter its local UNC path.')
    }
    const manifest = await this.stage()
    const url = segments.join('\\')
    const sharedManifest = join(url, 'Avid-manifest.xml')
    if (!(await readFile(sharedManifest).catch(() => Buffer.alloc(0))).equals(await readFile(manifest))) {
      throw new Error('The share must point to the Avid folder containing Avid-manifest.xml.')
    }
    if ((await readdir(url)).some(file => file.toLowerCase().endsWith('.xml') && file.toLowerCase() !== 'avid-manifest.xml')) {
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
