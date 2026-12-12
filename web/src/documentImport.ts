export const documentTypes = '.txt,.docx,.pdf'
type DocumentImport = { format: 'text' | 'html'; content: string }

const allowed = new Set('p div h1 h2 h3 h4 h5 h6 ul ol li a blockquote pre code strong b em i u s strike del span font sub sup br hr table thead tbody tfoot tr th td'.split(' '))
const discarded = new Set(['script', 'style', 'noscript', 'template', 'iframe', 'object', 'embed', 'svg', 'math', 'video', 'audio'])
const alignment = new Set(['left', 'center', 'right', 'justify'])
const blocks = 'p,div,h1,h2,h3,h4,h5,h6,ul,ol,li,blockquote,pre,table,hr'

function safeStyle(source: HTMLElement, target: HTMLElement) {
  const { style } = source
  if (alignment.has(style.textAlign)) target.style.textAlign = style.textAlign
  for (const property of ['color', 'backgroundColor'] as const) {
    const value = style[property] || (property === 'color' && source.localName === 'font' ? source.getAttribute('color') : null)
    if (value && !/[^\w\s#.,%()/+-]|(?:var|url)\(/i.test(value) && CSS.supports('color', value)) target.style[property] = value
  }
  const family = style.fontFamily || (source.localName === 'font' ? source.getAttribute('face') ?? '' : '')
  if (/^['"\w ,.-]{1,100}$/.test(family)) target.style.fontFamily = family
  if (/^(?:\d{1,2}(?:\.\d+)?)(?:px|pt)$/.test(style.fontSize)) target.style.fontSize = style.fontSize
  if (/^(bold|[6-9]00)$/.test(style.fontWeight)) target.style.fontWeight = 'bold'
  if (/^(italic|oblique)$/.test(style.fontStyle)) target.style.fontStyle = 'italic'
  const decoration = style.textDecorationLine.split(' ').filter(value => ['underline', 'line-through'].includes(value))
  if (decoration.length) target.style.textDecoration = decoration.join(' ')
}

export function sanitizeDocumentHtml(html: string): string {
  // Templates keep imported elements inert. Build a fresh tree containing only editor markup.
  const source = document.createElement('template')
  source.innerHTML = html
  const output = document.createElement('template')
  function append(node: Node, parent: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      parent.appendChild(document.createTextNode(node.textContent ?? ''))
      return
    }
    if (!(node instanceof HTMLElement) || discarded.has(node.localName)) return
    const tag = node.localName === 'font' ? 'span' : node.localName
    if (!allowed.has(tag)) {
      for (const child of node.childNodes) append(child, parent)
      return
    }
    const clean = document.createElement(tag === 'div' && !node.querySelector(blocks) ? 'p' : tag)
    safeStyle(node, clean)
    if (tag === 'a') {
      const url = node.getAttribute('href')?.trim() ?? ''
      if (/^(https?:\/\/|mailto:|#)/i.test(url) && ![...url].some(char => char <= ' ')) clean.setAttribute('href', url)
    }
    if (tag === 'ol') {
      const start = node.getAttribute('start')
      if (start && /^\d{1,6}$/.test(start)) clean.setAttribute('start', start)
    }
    if (tag === 'td' || tag === 'th') {
      for (const name of ['colspan', 'rowspan']) {
        const count = node.getAttribute(name)
        if (count && /^[1-9]\d?$/.test(count)) clean.setAttribute(name, count)
      }
    }
    for (const child of node.childNodes) append(child, clean)
    parent.appendChild(clean)
  }
  for (const child of source.content.childNodes) append(child, output.content)
  return output.innerHTML
}

type PdfItem = { str: string; transform: number[]; width: number; height: number; hasEOL: boolean }

function pdfLines(items: PdfItem[]) {
  const lines: string[] = []
  let line = ''
  let baseline: number | undefined
  let right = 0
  const pushLine = () => {
    if (line.trim()) lines.push(line.trimEnd())
    line = ''
    baseline = undefined
  }
  for (const item of items) {
    const x = item.transform[4]
    const y = item.transform[5]
    const gap = baseline === undefined ? 0 : Math.abs(baseline - y)
    if (gap > Math.max(1, item.height * .6)) {
      pushLine()
      if (gap > Math.max(2, item.height * 1.6)) lines.push('')
    }
    if (line && item.str && x - right > Math.max(1, item.height * .18) &&
      !/\s$/.test(line) && !/^\s/.test(item.str)) line += ' '
    line += item.str
    baseline = y
    right = x + item.width
    if (item.hasEOL) pushLine()
  }
  pushLine()
  return lines.join('\n')
}

async function importPdf(file: File) {
  const [{ getDocument, GlobalWorkerOptions }, { default: workerSrc }] = await Promise.all([
    import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  GlobalWorkerOptions.workerSrc = workerSrc
  const task = getDocument({
    data: await file.arrayBuffer(), useWasm: false, useWorkerFetch: false,
  })
  try {
    const pdf = await task.promise
    const pages: string[] = []
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index)
      const content = await page.getTextContent()
      pages.push(pdfLines(content.items.filter(item => 'str' in item)))
      page.cleanup()
    }
    const text = pages.join('\n\n').trim()
    if (!text) throw new Error('This PDF has no selectable text. Export it with OCR or upload a text-based PDF.')
    return text
  } finally {
    await task.destroy()
  }
}

export async function readDraftFile(file: File): Promise<DocumentImport> {
  if (/\.txt$/i.test(file.name)) return { format: 'text', content: await file.text() }
  if (/\.pdf$/i.test(file.name)) return { format: 'text', content: await importPdf(file) }
  if (/\.docx$/i.test(file.name)) {
    const mammoth = await import('mammoth')
    const result = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() }, {
      includeEmbeddedStyleMap: false, externalFileAccess: false, ignoreEmptyParagraphs: false, styleMap: ['u => u'],
      convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
    })
    return { format: 'html', content: sanitizeDocumentHtml(result.value) }
  }
  throw new Error(/\.doc$/i.test(file.name) ? 'Save this Word file as .docx, then upload it.' : 'Choose a TXT, DOCX, or PDF file.')
}
