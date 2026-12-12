import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyRewrite, changedSpan, issueBounds, readScope, releaseScope, useRange, wordOffsets } from '../public/word-ranges.mjs'

function wordFixture(original, selectionStart = 0, selectionEnd = original.length) {
  let text = original
  let selected = [selectionStart, selectionEnd]
  let formatting = Array.from({ length: original.length }, (_, i) => i % 2 ? 'italic' : 'bold')
  class Range {
    constructor(start, end) { this.start = start; this.end = end }
    get text() { return text.slice(this.start, this.end) }
    getRange(location) {
      const offset = location === 'Start' ? this.start : this.end
      return new Range(offset, offset)
    }
    expandTo(other) { return new Range(Math.min(this.start, other.start), Math.max(this.end, other.end)) }
    search(value) {
      const items = []
      const exact = value.replaceAll('^^', '^')
      for (let i = this.text.indexOf(exact); i >= 0; i = this.text.indexOf(exact, i + exact.length)) {
        items.push(new Range(this.start + i, this.start + i + exact.length))
      }
      return { items, load() {} }
    }
    select() { selected = [this.start, this.end] }
    load() {}
    track() {}
    untrack() {}
    insertText(value, location) {
      assert.equal(location, 'Replace')
      const surroundingStyle = formatting[this.start] ?? formatting.at(-1)
      formatting.splice(this.start, this.end - this.start, ...Array(value.length).fill(surroundingStyle))
      text = text.slice(0, this.start) + value + text.slice(this.end)
    }
    delete() { this.insertText('', 'Replace') }
  }
  const context = {
    document: {
      body: { getRange: () => new Range(0, text.length) },
      getSelection: () => new Range(...selected),
    },
    async sync() {},
  }
  globalThis.Word = { run: async (...args) => args.at(-1)(context) }
  return {
    text: () => text,
    selected: () => selected,
    formatting: () => [...formatting],
    edit: (start, end, value) => new Range(start, end).insertText(value, 'Replace'),
  }
}

test('selects and fixes the intended duplicate after an emoji while preserving unchanged formatting', async () => {
  const original = '😀 Teh dog.\rTeh dog.'
  const word = wordFixture(original)
  const source = await readScope(false)
  const start = original.lastIndexOf('Teh')
  const offset = Array.from(original.slice(0, start)).length
  const bounds = issueBounds(wordOffsets(source.text), { start: offset, end: offset + 3 })
  const styles = word.formatting()
  await useRange(source, bounds)
  assert.deepEqual(word.selected(), [start, start + 3])
  await useRange(source, bounds, 'The')
  assert.equal(word.text(), '😀 Teh dog.\rThe dog.')
  assert.deepEqual(word.formatting().slice(0, start + 1), styles.slice(0, start + 1))
  assert.deepEqual(word.formatting().slice(start + 3), styles.slice(start + 3))
  await releaseScope(source)
})

test('supports Unicode edits and insertion or deletion inside a formatted word', async () => {
  assert.deepEqual(changedSpan('x😀z', 'x🙂z'), { start: 1, end: 3, text: '🙂' })
  const word = wordFixture('before alod after')
  const start = 'before '.length
  const first = await readScope(false)
  await useRange(first, { start, end: start + 4 }, 'aload')
  assert.equal(word.text(), 'before aload after')
  const second = await readScope(false)
  await useRange(second, { start, end: start + 5 }, 'load')
  assert.equal(word.text(), 'before load after')
})

test('rewrites the captured selection only and refuses an edit to stale text', async () => {
  const text = 'Before.  A note.  After.'
  const word = wordFixture(text, 8, 18)
  const source = await readScope(true)
  await applyRewrite(source, 'A clearer note.')
  assert.equal(word.text(), 'Before.  A clearer note.  After.')
  const fresh = await readScope(false)
  word.edit(0, 1, 'b')
  await assert.rejects(useRange(fresh, { start: 0, end: 6 }, 'Change'), /reviewed text changed/i)
  assert.equal(word.text(), 'before.  A clearer note.  After.')
})
