const stale = 'The reviewed text changed. Run the check again before applying an edit.'
const unavailable = 'Word could not locate this exact range. You can apply the suggestion manually.'

export async function readScope(selectionOnly) {
  return Word.run(async context => {
    const range = selectionOnly ? context.document.getSelection() : context.document.body.getRange('Content')
    range.load('text')
    range.track()
    await context.sync()
    return { range, text: range.text, selectionOnly }
  })
}

export function releaseScope(scope) {
  if (!scope) return Promise.resolve()
  return Word.run(scope.range, async context => {
    scope.range.untrack()
    await context.sync()
  })
}

export function wordOffsets(text) {
  const offsets = [0]
  for (const char of text) offsets.push(offsets.at(-1) + char.length)
  return offsets
}

export function issueBounds(offsets, issue) {
  if (!Number.isInteger(issue.start) || !Number.isInteger(issue.end) ||
      issue.start < 0 || issue.start > issue.end || issue.end >= offsets.length) return null
  return { start: offsets[issue.start], end: offsets[issue.end] }
}

async function searchExact(context, range, text, start, end) {
  if (start === end) {
    if (start === 0) return range.getRange('Start')
    if (start === text.length) return range.getRange('End')
    const before = Array.from(text.slice(0, start)).at(-1)
    const after = Array.from(text.slice(start))[0]
    if (!/\s/u.test(after)) return (await searchExact(context, range, text, start, start + after.length)).getRange('Start')
    if (!/\s/u.test(before)) return (await searchExact(context, range, text, start - before.length, start)).getRange('End')
    throw new Error(unavailable)
  }
  if (start === 0 && end === text.length) return range
  const exact = text.slice(start, end)
  if (exact.length > 255 || /[\r\n]/u.test(exact) || exact.includes('\u0007')) throw new Error(unavailable)
  const matches = range.search(exact.replaceAll('^', '^^'), {
    matchCase: true, matchWildcards: false, matchWholeWord: false,
    ignorePunct: false, ignoreSpace: false,
  })
  matches.load('items/text')
  await context.sync()
  const candidates = matches.items.filter(item => item.text === exact)
  const scopeStart = range.getRange('Start')
  // Word returns results in document order. Match the prefix to disambiguate repeated text.
  for (let low = 0, high = candidates.length - 1; low <= high;) {
    const middle = Math.floor((low + high) / 2)
    const candidate = candidates[middle]
    const prefix = scopeStart.expandTo(candidate.getRange('Start'))
    prefix.load('text')
    await context.sync()
    if (prefix.text.length < start) low = middle + 1
    else if (prefix.text.length > start) high = middle - 1
    else if (prefix.text === text.slice(0, start)) return candidate
    else break
  }
  throw new Error(unavailable)
}

export function changedSpan(original, replacement) {
  const before = Array.from(original)
  const after = Array.from(replacement)
  let first = 0
  let last = 0
  const shorter = Math.min(before.length, after.length)
  while (first < shorter && before[first] === after[first]) first++
  while (last < shorter - first && before.at(-1 - last) === after.at(-1 - last)) last++
  const start = before.slice(0, first).join('').length
  const end = original.length - before.slice(before.length - last).join('').length
  return { start, end, text: after.slice(first, after.length - last).join('') }
}

export async function useRange(scope, bounds, replacement) {
  return Word.run(scope.range, async context => {
    const { range, text } = scope
    range.load('text')
    await context.sync()
    if (range.text !== text) throw new Error(stale)
    const target = await searchExact(context, range, text, bounds.start, bounds.end)
    if (replacement === undefined) {
      target.select('Select')
    } else {
      const original = text.slice(bounds.start, bounds.end)
      if (original === replacement) return
      const change = changedSpan(original, replacement)
      const fragment = await searchExact(context, target, original, change.start, change.end)
      range.load('text')
      fragment.load('text')
      await context.sync()
      if (range.text !== text || fragment.text !== original.slice(change.start, change.end)) throw new Error(stale)
      // Write only the changed span. Word retains the surrounding run and paragraph formatting.
      if (change.text) fragment.insertText(change.text, 'Replace')
      else fragment.delete()
    }
    await context.sync()
  })
}

export function applyRewrite(scope, replacement) {
  return Word.run(scope.range, async context => {
    scope.range.load('text')
    await context.sync()
    if (scope.range.text !== scope.text) throw new Error(stale)
    const original = scope.text.trim()
    if (original === replacement) return
    const start = scope.text.indexOf(original)
    scope.range.insertText(scope.text.slice(0, start) + replacement + scope.text.slice(start + original.length), 'Replace')
    await context.sync()
  })
}

export function updateScope(scope) {
  return Word.run(scope.range, async context => {
    scope.range.load('text')
    await context.sync()
    scope.text = scope.range.text
  })
}
