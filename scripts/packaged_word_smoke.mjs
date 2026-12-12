import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rmdir, unlink } from 'node:fs/promises'
import { createServer } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const resources = process.env.AVID_WORD_RESOURCES || fileURLToPath(new URL('../desktop/dist/win-unpacked/resources/', import.meta.url))
const packagePath = join(resources, 'app.asar.unpacked', 'node_modules', 'office-addin-dev-certs')
const require = createRequire(import.meta.url)
const certificates = require(packagePath)
const installScript = join(packagePath, 'scripts', 'install.ps1')
// Invoke its argument validation only. No certificates are added to Windows.
const command = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', installScript],
  { encoding: 'utf8', windowsHide: true })
assert.notEqual(command.status, 0)
assert.match(command.stderr, /Usage: install\.ps1/)

const temp = await mkdtemp(fileURLToPath(new URL('../artifacts/word-tls-', import.meta.url)))
const paths = ['ca.crt', 'localhost.crt', 'localhost.key'].map(file => join(temp, file))
const token = 'a'.repeat(43)
const backend = createServer((request, response) => {
  if (request.url !== '/health' && (request.headers['x-api-key'] !== token || request.headers['x-avid-origin'] !== 'https://localhost:3010')) {
    response.writeHead(401).end()
    return
  }
  response.writeHead(200, { 'Content-Type': 'application/json' }).end('{"status":"ok"}')
})
let servers = []
try {
  await certificates.generateCertificates(...paths, 1, ['localhost'])
  const [ca, cert, key] = await Promise.all(paths.map(path => readFile(path)))
  await new Promise(resolve => backend.listen(0, '127.0.0.1', resolve))
  const { serve } = await import(pathToFileURL(join(resources, 'word-addin', 'server.mjs')).href)
  servers = await serve({ cert, key }, { apiPort: backend.address().port, managed: true })
  async function request(path, body, headers = {}) {
    return new Promise((resolve, reject) => {
      const connection = httpsRequest({ hostname: '127.0.0.1', port: 3010, path, servername: 'localhost', ca,
        method: body ? 'POST' : 'GET', headers: { Host: 'localhost:3010', ...(body ? {
          Origin: 'https://localhost:3010', 'Content-Type': 'application/json',
        } : {}), ...headers }, agent: false }, async response => {
        try {
          let body = ''
          for await (const chunk of response) body += chunk
          resolve({ status: response.statusCode, body })
        } catch (error) { reject(error) }
      }).once('error', reject)
      connection.end(body)
    })
  }
  const pane = await request('/')
  assert.equal(pane.status, 200)
  assert.match(pane.body, /Avid/)
  assert.match(pane.body, /task-pane-start\.js/)
  const startup = await request('/task-pane-start.js')
  assert.equal(startup.status, 200)
  assert.match(startup.body, /Edge WebView2 Runtime/)
  assert.deepEqual(await request('/api/health'), { status: 200, body: '{"status":"ok"}' })
  const heartbeat = '/api/integrations/heartbeat'
  const payload = '{"integration":"word","version":"1.1.0.0"}'
  assert.equal((await request(heartbeat, payload)).status, 401)
  assert.equal((await request(heartbeat, payload, { Origin: 'https://other.invalid', 'X-API-Key': token })).status, 403)
  assert.deepEqual(await request(heartbeat, payload, { 'X-API-Key': token }), { status: 200, body: '{"status":"ok"}' })
  console.log('Packaged Word PowerShell script launches, HTTPS pane loads and API authentication works.')
} finally {
  for (const server of servers) server?.close()
  backend.close()
  await Promise.allSettled(paths.map(path => unlink(path)))
  await rmdir(temp)
}
