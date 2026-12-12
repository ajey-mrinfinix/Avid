import { readFile } from 'node:fs/promises'
import { createServer } from 'node:https'
import { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'

const port = 3010
const origin = `https://localhost:${port}`
const apiPort = Number(process.env.AVID_API_PORT ?? 8000)
if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535) throw new Error('Invalid local Avid API port.')
const defaults = { apiPort, token: process.env.AVID_API_TOKEN, managed: false }
/** @type {Map<string, [string, string]>} */
const assets = new Map([
  ['/', ['public/index.html', 'text/html; charset=utf-8']],
  ['/support', ['public/support.html', 'text/html; charset=utf-8']],
  ['/task-pane.css', ['public/task-pane.css', 'text/css; charset=utf-8']],
  ['/task-pane-start.js', ['public/task-pane-start.js', 'text/javascript; charset=utf-8']],
  ['/task-pane.mjs', ['public/task-pane.mjs', 'text/javascript; charset=utf-8']],
  ['/word-ranges.mjs', ['public/word-ranges.mjs', 'text/javascript; charset=utf-8']],
  ['/icons/80.png', ['public/icon-80.png', 'image/png']],
])
for (const size of [16, 32, 128]) {
  assets.set(`/icons/${size}.png`, [`../extension/static/icons/${size}.png`, 'image/png'])
}

function problem(response, status, detail, headers = {}) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers })
  response.end(JSON.stringify({ detail }))
}

async function forward(request, response, path, config) {
  const isPost = path !== '/health'
  if (request.method !== (isPost ? 'POST' : 'GET')) return problem(response, 405, 'Method unavailable.')
  if ((request.headers.origin && request.headers.origin !== origin) ||
      (isPost && request.headers.origin !== origin) || request.headers['sec-fetch-site'] === 'cross-site') {
    return problem(response, 403, 'Only the Avid Word pane can use this endpoint.')
  }
  if (isPost && request.headers['content-type']?.split(';')[0] !== 'application/json') {
    return problem(response, 415, 'Expected JSON.')
  }
  const key = request.headers['x-api-key']
  if (config.managed && isPost && (typeof key !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(key))) {
    return problem(response, 401, 'Paste the local API token from Avid’s Extensions tab.')
  }
  const controller = new AbortController()
  response.on('close', () => controller.abort())
  const chunks = []
  let bytes = 0
  if (isPost) {
    for await (const chunk of request) {
      bytes += chunk.length
      if (bytes > 700_000) return problem(response, 413, 'Select a smaller portion of the document.')
      chunks.push(chunk)
    }
  }
  const result = await fetch(`http://127.0.0.1:${config.apiPort}` + path, {
    method: request.method,
    body: isPost ? Buffer.concat(chunks) : undefined,
    headers: { ...(isPost ? { 'Content-Type': 'application/json' } : {}),
      ...(config.managed && typeof key === 'string' ? { 'X-API-Key': key, 'X-Avid-Origin': origin } : {}),
      ...(config.token ? { Authorization: `Bearer ${config.token}` } : {}) },
    redirect: 'error',
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(path === '/rewrite' ? 600_000 : 120_000)]),
  })
  response.writeHead(result.status, {
    'Content-Type': result.headers.get('content-type') ?? 'application/json',
    'Cache-Control': 'no-store',
    'X-Avid-Managed': config.managed ? '1' : '0',
  })
  if (!result.body) return response.end()
  const stream = Readable.fromWeb(result.body)
  stream.on('error', () => response.destroy())
  response.on('close', () => stream.destroy())
  stream.pipe(response)
}

export async function handle(request, response, config = defaults) {
  if (request.headers.host !== `localhost:${port}`) return problem(response, 421, 'Use the localhost Avid address.')
  const path = request.url
  if (['/api/health', '/api/check', '/api/rewrite', '/api/tone', '/api/integrations/heartbeat'].includes(path)) {
    return forward(request, response, path.slice(4), config)
  }
  // Office appends host metadata to the task pane URL. Static assets use only the path.
  const asset = assets.get(path?.split('?', 1)[0])
  if (!asset || !['GET', 'HEAD'].includes(request.method)) return problem(response, 404, 'Page unavailable.')
  const [file, contentType] = asset
  const content = await readFile(new URL(file, import.meta.url))
  response.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Avid-Word-Api-Port': String(config.apiPort),
    'Content-Security-Policy': "default-src 'self'; script-src 'self' https://appsforoffice.microsoft.com; object-src 'none'; base-uri 'none'; form-action 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(request.method === 'HEAD' ? undefined : content)
}

export function serve(tls, config = defaults) {
  return Promise.all(['127.0.0.1', '::1'].map(host => new Promise((accept, reject) => {
    const server = createServer(tls, (request, response) => {
      void handle(request, response, config).catch(() => {
        if (response.destroyed) return
        if (response.headersSent) return response.destroy()
        problem(response, 503, 'The local Avid service is unavailable. Start Avid and try again.',
          request.url === '/api/health' ? { 'X-Avid-Managed': config.managed ? '1' : '0' } : {})
      })
    })
    server.once('error', error => {
      if (host === '::1' && 'code' in error && ['EADDRNOTAVAIL', 'EAFNOSUPPORT'].includes(String(error.code))) return accept(null)
      reject(error)
    })
    server.listen(port, host, () => accept(server))
  })))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { getHttpsServerOptions } = await import('office-addin-dev-certs')
    await serve(await getHttpsServerOptions())
    console.log(`Avid Word task pane at ${origin}`)
  } catch (error) {
    console.error(`Could not start the Avid Word server. ${error.message}`)
    process.exit(1)
  }
}
