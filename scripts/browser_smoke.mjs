import assert from 'node:assert/strict'
import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { get as httpsGet } from 'node:https'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium, expect } from '@playwright/test'

const project = fileURLToPath(new URL('../', import.meta.url))
const screenshots = join(project, 'artifacts', 'screenshots')
await mkdir(screenshots, { recursive: true })

function onlyLocal(page) {
  const unexpected = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.protocol.startsWith('http') && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
      unexpected.push(url.origin)
    }
  })
  return unexpected
}

async function web() {
  const webRequire = createRequire(new URL('../web/package.json', import.meta.url))
  const { preview } = await import(pathToFileURL(webRequire.resolve('vite')).href)
  const previewServer = await preview({ root: join(project, 'web'), configFile: false,
    preview: { host: '127.0.0.1', port: 0 } })
  const previewPort = previewServer.httpServer.address().port
  let browser
  try {
    browser = await chromium.launch({ channel: 'chromium', headless: true })
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
    const external = onlyLocal(page)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`http://127.0.0.1:${previewPort}`)
    await expect(page.getByText('Local API online', { exact: true })).toBeVisible()
    const editor = page.locator('.tiptap')
    const draft = '😀 Teh memebers arrived.'
    const checked = page.waitForResponse(response => {
      const request = response.request()
      return new URL(response.url()).pathname === '/check' && request.method() === 'POST' &&
        request.postDataJSON()?.text === draft
    }, { timeout: 30_000 })
    await editor.fill(draft)
    assert.equal((await checked).status(), 200)
    const typo = editor.locator('.issue-marker').filter({ hasText: /^Teh$/ })
    await expect(typo.first()).toBeVisible()
    await typo.first().click()
    const accept = page.getByRole('button', { name: 'Accept The', exact: true })
    await expect(accept).toBeVisible()
    await page.screenshot({ path: join(screenshots, 'web-suggestion.png'), animations: 'disabled' })
    await accept.click()
    await expect(editor).toHaveText('😀 The memebers arrived.')
    await editor.press('Control+Home')
    await page.keyboard.insertText('Note. ')
    const second = editor.locator('.issue-marker').filter({ hasText: /^memebers$/ })
    await expect(second).toHaveText('memebers')
    await second.click()
    await page.getByRole('button', { name: 'Accept members', exact: true }).click()
    await expect(editor).toHaveText('Note. 😀 The members arrived.')
    await page.screenshot({ path: join(screenshots, 'web-corrected.png'), animations: 'disabled' })
    const requested = []
    await page.route('**/rewrite', route => {
      const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type' }
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      const count = route.request().postDataJSON().variants
      requested.push(count)
      const frames = Array.from({ length: count }, (_, index) =>
        `event: variant\ndata: ${JSON.stringify({ index, text: `The members arrived. Version ${index + 1}.` })}\n\n`)
      return route.fulfill({ contentType: 'text/event-stream', headers,
        body: frames.join('') + `event: done\ndata: ${JSON.stringify({ count })}\n\n` })
    })
    await page.getByRole('button', { name: 'Fix it', exact: true }).click()
    const compare = page.getByRole('button', { name: 'Compare 3 versions' })
    await expect(compare).toBeVisible()
    assert.deepEqual(requested, [1])
    await compare.click()
    await expect(page.getByRole('button', { name: 'Use version 3' })).toBeVisible()
    assert.deepEqual(requested, [1, 3])
    await page.getByRole('button', { name: 'Close rewrite' }).click()
    assert.deepEqual(external, [])
    assert.deepEqual(errors, [])
    console.log('Web editor: live corrections and offsets, one-version rewrites, optional comparison and local-only requests passed.')
  } finally {
    await browser?.close()
    await new Promise(resolve => previewServer.httpServer.close(resolve))
  }
}

function* children(node) {
  yield node
  for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) yield* children(child)
}

async function extension() {
  const token = 'x'.repeat(43)
  let fixtureManaged = false
  const browserPrefs = { underlines: true, rewrite: true, tone: true, auto_check: true, language: null, goals: null }
  const policy = { allow_only: false, sites: {}, preferences: { browser: browserPrefs, word: browserPrefs } }
  const checked = []
  const fixture = createServer(async (req, res) => {
    const json = (payload, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(payload))
    }
    if (req.url === '/health') return json({ status: 'ok' })
    if (req.url === '/tone') return json({ tones: [{ label: 'neutral' }] })
    if (req.url === '/integrations/pair/confirm') return json({ token })
    if (req.url === '/integrations/sites' && !fixtureManaged) return json({}, 404)
    if (req.url?.startsWith('/integrations/')) return req.headers['x-api-key'] === token ? json(policy) : json({}, 401)
    if (req.method === 'POST' && (req.url === '/check' || req.url === '/rewrite')) {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const payload = JSON.parse(Buffer.concat(chunks).toString())
      if (req.url === '/check') {
        checked.push(payload.text)
        const issues = [
          ['Teh', 'The', 'spelling'], ['memebers', 'members', 'spelling'],
          ['arrive', 'arrived', 'grammar'], ['we', 'We', 'punctuation'],
          ["don't", "doesn't", 'grammar'], ['wait', null, 'style'],
        ].flatMap(([word, correction, type]) => {
          const match = new RegExp(`\\b${word}\\b`).exec(payload.text)
          if (!match) return []
          const start = [...payload.text.slice(0, match.index)].length
          return [{ id: word, start, end: start + word.length, type, suggestions: correction ? [correction] : [],
            rule_id: type, message: correction ? 'Fixture suggestion' : 'Review the style manually.' }]
        })
        if (payload.text.endsWith('arrive')) {
          const end = [...payload.text].length
          issues.push({ id: 'period', start: end, end, type: 'punctuation', suggestions: ['.'],
            rule_id: 'punctuation', message: 'Add end punctuation.' })
        }
        return json({ issues })
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      const event = (kind, data) => res.write(`event: ${kind}\ndata: ${JSON.stringify(data)}\n\n`)
      event('token', { index: 0, text: 'Clear ' })
      await delay(900)
      event('variant', { index: 0, text: 'Clear writing helps.' })
      if (payload.variants === 3) {
        event('token', { index: 1, text: 'Better ' })
        event('variant', { index: 1, text: 'Better writing helps.' })
        event('variant_error', { index: 2, detail: 'Timed out' })
      }
      event('done', { count: payload.variants === 3 ? 2 : 1 })
      res.end()
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(`<!doctype html><title>Avid fixtures</title>
      <style>body{margin:45px;font:18px system-ui} textarea,article{font:inherit;width:350px;padding:10px;border:1px solid black}
        textarea{height:90px} #grammar-scroll{margin-top:24px;width:360px;height:62px;overflow:auto}
        #grammar-draft{min-height:150px;padding:6px;font:16px/24px Arial,sans-serif}</style>
      <textarea aria-label="Draft"></textarea><article contenteditable="true">The <b>memebers</b> arrived.</article>
      <input type="password" aria-label="Password">
      <div id="grammar-scroll"><div id="grammar-draft" contenteditable="true" aria-label="Grammar draft">
        She <span id="first">do</span><span id="last">n't</span> like coffee in the morning.</div></div>`)
  })
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve))
  const port = fixture.address().port
  const temp = await realpath(tmpdir())
  const profile = await mkdtemp(join(temp, 'avid-extension-'))
  const dist = join(project, 'extension', 'dist')
  let context
  try {
    context = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true,
      viewport: { width: 1100, height: 820 },
      args: ['--disable-extensions-except=' + dist, '--load-extension=' + dist] })
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 15_000 })
    await worker.evaluate(apiPort => chrome.storage.local.set({ apiPort }),
      process.env.AVID_BROWSER_SMOKE_API_PORT ?? String(port))
    const page = context.pages()[0] ?? await context.newPage()
    const external = onlyLocal(page)
    await page.goto(`http://127.0.0.1:${port}`)
    const cdp = await context.newCDPSession(page)
    async function locateAll(predicate) {
      const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true })
      return [...children(root)].filter(node => {
        const values = node.attributes ?? []
        const attrs = Object.fromEntries(values.filter((_value, i) => i % 2 === 0).map((key, i) => [key, values[2 * i + 1]]))
        return !('hidden' in attrs) && predicate(attrs, node)
      })
    }
    const locate = async predicate => (await locateAll(predicate))[0]
    const underline = () => locate(attrs => attrs['aria-label']?.startsWith('Spelling suggestion:'))
    const suggestion = word => locate(attrs => attrs['aria-label'] === `Apply ${word}`)
    async function click(find) {
      await expect.poll(async () => Boolean(await find()), { timeout: 15_000 }).toBe(true)
      const node = await find()
      const { model } = await cdp.send('DOM.getBoxModel', { nodeId: node.nodeId })
      const [left, top, , , right, bottom] = model.border
      await page.mouse.click((left + right) / 2, (top + bottom) / 2)
    }
    async function computedValue(node, property) {
      if (!node) return undefined
      const { object } = await cdp.send('DOM.resolveNode', { nodeId: node.nodeId })
      try {
        const computed = await cdp.send('Runtime.callFunctionOn', {
          objectId: object.objectId, functionDeclaration: 'function (key) { return getComputedStyle(this).getPropertyValue(key) }',
          arguments: [{ value: property }], returnByValue: true,
        })
        return computed.result.value
      } finally { await cdp.send('Runtime.releaseObject', { objectId: object.objectId }) }
    }
    const modelBorder = async node => (await cdp.send('DOM.getBoxModel', { backendNodeId: node.backendNodeId })).model.border
    async function dragAndClickAway(label) {
      const find = () => locate(attrs => attrs['aria-label'] === label)
      await expect.poll(async () => computedValue(await find(), 'opacity')).toBe('1')
      const [left, top] = await modelBorder(await find())
      const x = left + 40
      const y = top + 21
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + (left > 300 ? -150 : 150), y + 70, { steps: 7 })
      await page.mouse.up()
      const [movedLeft, movedTop] = await modelBorder(await find())
      assert(Math.abs(movedLeft - left) >= 100 && movedTop - top >= 60, 'Did not drag ' + label)
      await page.mouse.click(10, 760)
      assert.deepEqual((await modelBorder(await find())).slice(0, 2), [movedLeft, movedTop])
    }
    const textarea = page.getByRole('textbox', { name: 'Draft' })
    await textarea.fill('😀 Teh dog arrived.')
    await click(underline)
    await expect.poll(async () => Boolean(await suggestion('The'))).toBe(true)
    await page.screenshot({ path: join(screenshots, 'extension-suggestion.png'), animations: 'disabled' })
    await dragAndClickAway('Avid suggestion')
    await click(() => suggestion('The'))
    await expect(textarea).toHaveValue('😀 The dog arrived.')

    if (process.env.AVID_BROWSER_SMOKE_LANGUAGETOOL === '1') {
      await textarea.fill("She don't like coffee in the morning.")
      await click(() => locate(attrs => attrs['aria-label']?.startsWith('Grammar suggestion:')))
      await expect.poll(async () => Boolean(await suggestion("didn't"))).toBe(true)
      await click(() => suggestion("doesn't"))
      await expect(textarea).toHaveValue("She doesn't like coffee in the morning.")

      const grammarDraft = page.getByLabel('Grammar draft')
      await grammarDraft.focus()
      const grammarMarks = () => locateAll(attrs => attrs['aria-label']?.startsWith('Grammar suggestion:'))
      await expect.poll(async () => (await grammarMarks()).length).toBe(1)
      const [mark] = await grammarMarks()
      const wave = mark.children.find(node => node.localName === 'svg')
      assert(wave, 'The extension should draw a wave beneath the grammar range')
      const { model: { border } } = await cdp.send('DOM.getBoxModel', { nodeId: wave.nodeId })
      const word = await grammarDraft.evaluate(field => {
        const first = field.querySelector('#first').firstChild
        const last = field.querySelector('#last').firstChild
        const range = document.createRange()
        range.setStart(first, 0)
        range.setEnd(last, last.textContent.length)
        const { left, right, bottom } = range.getBoundingClientRect()
        return { left, right, bottom }
      })
      assert(Math.abs(border[0] - word.left) < 1 && Math.abs(border[2] - word.right) < 1 &&
        Math.abs(border[5] - word.bottom) < 1, 'The wave should follow the exact contraction range')
      await expect.poll(() => computedValue(mark, 'opacity')).toBe('1')
      await page.locator('#grammar-scroll').screenshot({ path: join(screenshots, 'extension-grammar-underline.png') })
      await page.locator('#grammar-scroll').evaluate(scroller => { scroller.scrollTop = 65 })
      await expect.poll(async () => (await grammarMarks()).length).toBe(0)
      await page.locator('#grammar-scroll').evaluate(scroller => { scroller.scrollTop = 0 })
      await expect.poll(async () => (await grammarMarks()).length).toBe(1)
      await click(async () => (await grammarMarks())[0])
      await click(() => suggestion("doesn't"))
      await expect(grammarDraft).toHaveText("She doesn't like coffee in the morning.")

      if (process.env.AVID_BROWSER_SMOKE_NARRATIVE === '1') {
        const narrative = 'last saturday morning me and my brother decide to go to the park for a walk. ' +
          "there was lots of people there. i seen a small dog chasing it's tail, it look so funny! " +
          "we stayed for like two hour's before the sky get dark and start raining heavily."
        await textarea.fill(narrative)
        await click(() => locate(attrs => attrs.class === 'launcher' && attrs['aria-expanded'] === 'false'))
        await click(() => locate((_attrs, node) => node.nodeName === 'BUTTON' &&
          node.children?.some(child => child.nodeValue?.startsWith('Accept all · '))))
        await expect(textarea).toHaveValue(/Last Saturday morning.*decided.*looked so funny.*got dark and started raining/s)
        await click(() => locate((_attrs, node) => node.nodeName === 'BUTTON' && node.children?.some(child => child.nodeValue === 'Undo')))
        await expect(textarea).toHaveValue(narrative)
      }
    }

    const rich = page.locator('article[contenteditable]')
    await rich.click()
    await click(underline)
    await click(() => suggestion('members'))
    await expect(rich).toHaveText('The members arrived.')
    await expect(rich.locator('b')).toHaveText('members')

    await worker.evaluate(() => chrome.storage.local.set({ blocked: ['127.0.0.1'] }))
    await textarea.fill('Teh dog arrived.')
    await delay(950)
    assert.equal(await underline(), undefined)
    await page.goto(`http://localhost:${port}`)
    await textarea.fill('Teh dog arrived.')
    await expect.poll(async () => Boolean(await underline()), { timeout: 10_000 }).toBe(true)

    const popup = await context.newPage()
    await popup.goto(new URL('/popup.html', worker.url()).href)
    await expect(popup.getByText('Ready to check', { exact: true })).toBeVisible()
    await popup.getByRole('switch', { name: 'Enable Avid' }).click()
    await popup.close()
    await page.bringToFront()
    await textarea.fill('Teh next dog arrived.')
    await delay(950)
    assert.equal(await underline(), undefined)
    assert.deepEqual(external, [])

    fixtureManaged = true
    await worker.evaluate(port => chrome.storage.local.set({ enabled: true, blocked: [], apiPort: String(port) }), port)
    const onboarding = await context.newPage()
    await onboarding.goto(new URL('/popup.html', worker.url()).href)
    await expect(onboarding.getByText('Pair Avid', { exact: true })).toBeVisible()
    await onboarding.getByRole('button', { name: 'Enter pairing code' }).click()
    await onboarding.getByLabel('Pairing code').fill('123456')
    await onboarding.getByRole('button', { name: 'Pair extension' }).click()
    await expect(onboarding.getByText('Paired with Avid.')).toBeVisible()
    await expect(onboarding.getByLabel('Sample text')).toBeVisible()
    await onboarding.getByRole('button', { name: 'Check sample' }).click()
    await expect(onboarding.getByText(/Try “The”/)).toBeVisible()
    await onboarding.locator('main').screenshot({ path: join(screenshots, 'extension-popup-paired.png'), animations: 'disabled' })
    await onboarding.emulateMedia({ colorScheme: 'dark' })
    await onboarding.locator('main').screenshot({ path: join(screenshots, 'extension-popup-paired-dark.png'), animations: 'disabled' })
    await onboarding.close()
    await page.bringToFront()
    const buttonText = label => () => locate((_attrs, node) => node.nodeName === 'BUTTON' &&
      node.children?.some(child => child.nodeValue === label))
    const review = () => locate(attrs => attrs['aria-expanded'] === 'false' && attrs.class === 'launcher')
    const draft = '😀 Teh memebers arrive'
    const untouched = await rich.locator('b').textContent()
    await textarea.fill(draft)
    await click(review)
    await click(buttonText('Accept all · 4 fixes'))
    await expect(textarea).toHaveValue('😀 The members arrived.')
    await expect(rich.locator('b')).toHaveText(untouched)
    await click(buttonText('Undo'))
    await expect(textarea).toHaveValue(draft)
    await expect.poll(async () => Boolean(await buttonText('Accept all · 4 fixes')())).toBe(true)
    await dragAndClickAway('Avid field review')
    await page.screenshot({ path: join(screenshots, 'extension-field-review.png'), animations: 'disabled' })
    await page.keyboard.press('Escape')
    await textarea.fill('Writing helps.')
    await textarea.selectText()
    await click(() => locate(attrs => attrs['aria-label'] === 'Rewrite selection'))
    await dragAndClickAway('Avid rewrite')
    await click(buttonText('Make formal'))
    await expect.poll(async () => (await locate(attrs => attrs['aria-label'] === 'Streaming preview'))?.children?.[0]?.nodeValue).toBe('Clear ')
    await expect.poll(async () => Boolean(await locate(attrs => attrs['aria-label'] === 'Copy version 1'))).toBe(true)
    await click(buttonText('Compare 3 versions'))
    await expect.poll(async () => Boolean(await locate(attrs => attrs['aria-label'] === 'Copy version 2'))).toBe(true)
    await expect.poll(async () => (await locate(attrs => attrs.role === 'status' && attrs.class === 'message'))?.children?.[0]?.nodeValue)
      .toBe('Some versions could not finish.')
    await expect.poll(async () => Boolean(await locate(attrs => attrs['aria-label'] === 'Replace with version 1'))).toBe(true)
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://localhost:${port}` })
    await click(() => locate(attrs => attrs['aria-label'] === 'Copy version 1'))
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Clear writing helps.')
    await expect(textarea).toHaveValue('Writing helps.')
    await click(buttonText('Version 2'))
    await expect.poll(async () => computedValue(await locate(attrs => attrs.class === 'result'), 'opacity')).toBe('1')
    await page.screenshot({ path: join(screenshots, 'extension-rewrite-compare.png'), animations: 'disabled' })
    await click(() => locate(attrs => attrs['aria-label'] === 'Replace with version 2'))
    await expect(textarea).toHaveValue('Better writing helps.')

    // Serve a compose fixture at the real hostname without contacting Google or sending email.
    const composeCheckStart = checked.length
    await page.route('https://mail.google.com/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
      '<body style="margin:60px"><div contenteditable="true" aria-label="Message body" style="padding:8px;border:1px solid;width:420px;margin-left:auto">😀 <b>Teh</b> <i>memebers</i> arrive. we wait. She <span id="aux">do</span><span id="neg">n\'t</span> wait.<div class="gmail_quote">Quoted reply must stay unchanged.</div></div><footer aria-label="Compose toolbar" style="position:fixed;bottom:0;inset-inline:0;padding:20px">Send</footer></body>',
    }))
    await page.goto('https://mail.google.com/avid-local-compose-test')
    const compose = page.getByLabel('Message body')
    await compose.focus()
    await expect.poll(async () => Boolean(await review())).toBe(true)
    await page.keyboard.press('Alt+Shift+A')
    const fiveFixes = buttonText('Accept all · 5 fixes')
    await expect.poll(async () => Boolean(await fiveFixes())).toBe(true)
    await expect.poll(async () => Boolean(await locate((attrs, node) => attrs.class === 'subtle' &&
      node.children?.some(child => child.nodeValue === '1 suggestion needs individual review.')))).toBe(true)
    const panelBox = await locate(attrs => attrs['aria-label'] === 'Avid field review')
    const toneBox = await locate(attrs => attrs.class === 'tone')
    assert(panelBox && toneBox)
    const panel = await modelBorder(panelBox)
    const tone = await modelBorder(toneBox)
    assert(tone[0] > panel[0] && tone[2] < panel[2] && tone[1] > panel[1] && tone[5] < panel[5])
    assert(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.hasAttribute('data-avid-review'), [tone[0] + 3, tone[1] + 3]))
    const marks = await locateAll(attrs => !!attrs['aria-label']?.includes('suggestion:'))
    const boxes = await Promise.all(marks.map(modelBorder))
    const covered = boxes.find(box => box[0] > panel[0] && box[2] < panel[2] && box[1] > panel[1] && box[5] < panel[5])
    assert(covered && await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.hasAttribute('data-avid-review'),
      [(covered[0] + covered[2]) / 2, (covered[1] + covered[5]) / 2]))
    await page.screenshot({ path: join(screenshots, 'extension-review-layering.png'), animations: 'disabled' })
    await click(fiveFixes)
    await expect(compose.locator('b')).toHaveText('The')
    await expect(compose.locator('i')).toHaveText('members')
    await expect(compose).toContainText("arrived. We wait. She doesn't wait.")
    await expect(compose.locator('.gmail_quote')).toHaveText('Quoted reply must stay unchanged.')
    const composeChecks = checked.slice(composeCheckStart)
    assert(composeChecks.some(text => text.startsWith('😀 Teh memebers arrive.')), JSON.stringify(composeChecks))
    assert(composeChecks.every(text => !text.includes('Quoted reply must stay unchanged.')))
    const undo = await buttonText('Undo')()
    assert(undo)
    const { model: { border: [, undoTop, , , , undoBottom] } } = await cdp.send('DOM.getBoxModel', { nodeId: undo.nodeId })
    const toolbar = await page.getByLabel('Compose toolbar').boundingBox()
    const body = await compose.boundingBox()
    assert(toolbar && body && undoBottom < toolbar.y && Math.abs(undoTop - body.y) < 70)
    await expect.poll(async () => computedValue(await locate(attrs => attrs.class === 'notice'), 'opacity')).toBe('1')
    await page.screenshot({ path: join(screenshots, 'extension-compose-undo.png'), animations: 'disabled' })
    await click(buttonText('Undo'))
    await expect(compose.locator('b')).toHaveText('Teh')
    await expect(compose.locator('i')).toHaveText('memebers')
    await expect(compose).toContainText("arrive. we wait. She don't wait.")
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.keyboard.press('Escape')
    await page.keyboard.press('Alt+Shift+A')
    await expect.poll(async () => computedValue(await locate(attrs => attrs['aria-label'] === 'Avid field review'), 'animation-name')).toBe('none')
    await page.route('https://docs.google.com/**', route => route.fulfill({ contentType: 'text/html',
      body: '<textarea aria-label="Unsupported editor"></textarea>' }))
    await page.goto('https://docs.google.com/document/d/avid-test/edit')
    await page.getByLabel('Unsupported editor').fill(draft)
    assert.equal(await page.locator('[data-avid-review], [data-avid-overlay], [data-avid-rewrite]').count(), 0)
    console.log('Extension: corrections, pairing and sample, Accept all and Undo, draggable panels, streaming rewrite comparison, Gmail-style formatting and quoted replies, and reduced motion passed.')
  } finally {
    await context?.close()
    await new Promise(resolve => fixture.close(resolve))
    if (dirname(await realpath(profile)) === temp) await rm(profile, { recursive: true, force: true })
  }
}

async function word() {
  const wordRequire = createRequire(new URL('../word-addin/package.json', import.meta.url))
  const certRequire = createRequire(wordRequire.resolve('office-addin-dev-certs'))
  const { createCA, createCert } = certRequire('mkcert')
  const issuer = await createCA({ organization: 'Avid test', countryCode: 'IN', state: 'Test', locality: 'Test', validity: 1 })
  const cert = await createCert({ domains: ['localhost'], validity: 1, ca: { key: issuer.key, cert: issuer.cert } })
  const { serve } = await import('../word-addin/server.mjs')
  const servers = await serve({ key: cert.key, cert: cert.cert, ca: issuer.cert })
  const origin = 'https://localhost:3010'
  const path = '/?_host_Info=Word%24Win32%2416.0%24en-US'
  let browser
  try {
    // Verify the chain and localhost hostname independently of Chromium's test context.
    await new Promise((resolve, reject) => {
      httpsGet(origin + path, { ca: issuer.cert }, response => {
        response.resume()
        if (response.statusCode === 200 && response.socket.authorized) resolve()
        else reject(new Error(`Word TLS check returned ${response.statusCode}`))
      }).on('error', reject)
    })
    browser = await chromium.launch({ channel: 'chromium', headless: true })
    const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 410, height: 820 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('https://appsforoffice.microsoft.com/lib/1/hosted/office.js', route => route.fulfill({
      contentType: 'text/javascript', body: `window.Office = { HostType:{Word:'Word'}, context:{requirements:{isSetSupported:()=>true}}, onReady:fn=>fn({host:'Word'}) };`,
    }))
    await page.goto(origin + path)
    await expect(page.getByText('Ready to check your writing.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Check document' })).toBeEnabled()
    await expect(page.getByRole('button', { name: 'Rewrite selection' })).toBeEnabled()
    assert.equal((await page.request.get(origin + '/support')).status(), 200)
    assert.equal((await page.request.post(origin + '/api/check', {
      headers: { Origin: 'https://untrusted.invalid' }, data: { text: 'synthetic probe' },
    })).status(), 403)
    assert.deepEqual(errors, [])
    await page.screenshot({ path: join(screenshots, 'word-pane.png'), animations: 'disabled' })
    console.log('Word: trusted local HTTPS, Office startup URL, support page, live API health and task-pane readiness passed in headless Chromium with an Office host stub.')
  } finally {
    await browser?.close()
    for (const server of servers) server?.close()
  }
}

const cases = { web, extension, word }
const names = process.argv.slice(2)
let failures = 0
for (const name of names.length ? names : Object.keys(cases)) {
  try {
    await cases[name]()
  } catch (error) {
    failures++
    console.error(`${name} failed:`, error)
  }
}
if (failures) process.exitCode = 1
