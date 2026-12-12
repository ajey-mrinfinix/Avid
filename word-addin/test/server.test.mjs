import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handle } from '../server.mjs'

async function request(url) {
  const response = {
    writeHead(status, headers) { Object.assign(this, { status, headers }) },
    end(content) { this.body = content?.toString() },
  }
  await handle({ headers: { host: 'localhost:3010' }, method: 'GET', url }, response)
  return response
}

test('serves the Word task pane with Office host metadata in the URL', async () => {
  const page = await request('/?_host_Info=Word%24Win32%2416.0%24en-US')
  assert.equal(page.status, 200)
  assert.match(page.headers['Content-Type'], /^text\/html/)
  assert.equal(page.headers['X-Avid-Word-Api-Port'], String(Number(process.env.AVID_API_PORT ?? 8000)))
  assert.match(page.body, /<title>Avid for Word<\/title>/)
  assert.match(page.body, /src="\.\/task-pane-start\.js"/)
  assert.equal(page.headers['Cache-Control'], 'no-store')
  const startup = await request('/task-pane-start.js')
  assert.equal(startup.status, 200)
  assert.match(startup.headers['Content-Type'], /^text\/javascript/)
})

test('returns 404 for unknown pages and query strings on local API endpoints', async () => {
  assert.equal((await request('/missing?_host_Info=Word')).status, 404)
  assert.equal((await request('/api/health?unexpected=true')).status, 404)
})
