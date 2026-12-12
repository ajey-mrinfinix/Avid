import { execFile, spawn } from 'node:child_process'
import { access, mkdir, readFile, readdir, rename, stat, statfs, writeFile } from 'node:fs/promises'
import { arch, homedir, release, totalmem } from 'node:os'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import extract from 'extract-zip'
import { download, matches, type Asset, type Transfer } from './download'
import { availablePort, stopTree } from './services'
import type { Profile } from './settings'

const runFile = promisify(execFile)
const GiB = 1024 ** 3
export const model = 'qwen2.5:7b-instruct-q4_K_M'
const python: Asset = { url: 'https://www.python.org/ftp/python/3.11.9/python-3.11.9-embeddable-amd64.zip', file: 'python-3119.zip', bytes: 11243893,
  sha256: '33b448f95fecb7c6f802157dbd5e6b40a2ad9bfc8b95ca634a06ba4073ad1ac0' }
const pip: Asset = { url: 'https://files.pythonhosted.org/packages/de/f0/c81e05b613866b76d2d1066490adf1a3dbc4ee9d9c839961c3fc8a6997af/pip-26.0.1-py3-none-any.whl', file: 'pip-26.0.1-py3-none-any.whl',
  sha256: 'bdb1b08f4274833d62c1aa29e20907365a2ceb950410df15fc9521bad440122b' }
const java: Asset = { url: 'https://github.com/adoptium/temurin17-binaries/releases/download/jdk-17.0.21.1%2B2/OpenJDK17U-jre_x64_windows_hotspot_17.0.21.1_2.zip', file: 'temurin17.zip',
  sha256: '739d8f2fd286dc2736d55cc8c9260980baefd275ad48cda242335bb0f08e0795' }
const language: Asset = { url: 'https://languagetool.org/download/LanguageTool-6.6.zip', file: 'LanguageTool-6.6.zip', bytes: 251998221,
  sha256: '53600506b399bb5ffe1e4c8dec794fd378212f14aaf38ccef9b6f89314d11631' }
const ollama: Asset = { url: 'https://github.com/ollama/ollama/releases/download/v0.40.19/ollama-windows-amd64.zip', file: 'ollama-0.40.19.zip', bytes: 1718318809,
  sha256: '0114b9f103d783b96f14390cf7f11d0fa360040b3ee9941f370fdee503cca308' }
const torch = {
  cu128: {
    url: 'https://download-r2.pytorch.org/whl/cu128/torch-2.10.0%2Bcu128-cp311-cp311-win_amd64.whl',
    file: 'torch-2.10.0+cu128-cp311-cp311-win_amd64.whl', bytes: 2867372330,
    sha256: '3523fda6e2cfab2b04ae09b1424681358e508bb3faa11ceb67004113d5e7acad',
  },
  cpu: {
    url: 'https://download-r2.pytorch.org/whl/cpu/torch-2.10.0%2Bcpu-cp311-cp311-win_amd64.whl',
    file: 'torch-2.10.0+cpu-cp311-cp311-win_amd64.whl', bytes: 113636478,
    sha256: '17a09465bab2aab8f0f273410297133d8d8fb6dd84dccbd252ca4a4f3a111847',
  },
} satisfies Record<string, Asset>

const validatePackages = `
import importlib.metadata as metadata, sys
from pathlib import Path
from pip._vendor.packaging.requirements import Requirement

def ready(line):
    req = Requirement(line)
    return (req.marker and not req.marker.evaluate()) or req.specifier.contains(metadata.version(req.name))

lines = [line.strip() for arg in sys.argv[1:] for line in
         (Path(arg[1:]).read_text(encoding='utf-8').splitlines() if arg.startswith('@') else [arg])]
assert all(ready(line) for line in lines if line and not line.startswith('#'))
`

export type System = { windows: string; x64: boolean; gpu: string | null; vram: number; vramUsed: number; ram: number; disk: number; runtimeDisk: number }
export type SetupRow = { id: string; label: string; detail: string; state: 'waiting' | 'active' | 'ready' | 'error'; transfer?: Transfer; progress?: number }
export type Toolchain = { python: string; java: string; tool: string; ollama: string; backend: string; modelDir: string; ollamaModels?: string }
export type SetupOptions = { root: string; resources: string; modelDir: string; profile: Profile }
export const exists = (path: string) => access(path).then(() => true, () => false)

const room = async (path: string) => { await mkdir(path, { recursive: true }); const disk = await statfs(path); return disk.bavail * disk.bsize }
export async function systemInfo(root: string, modelDir: string): Promise<System> {
  let gpu: string | null = null
  let vram = 0
  let vramUsed = 0
  try {
    const { stdout } = await runFile('nvidia-smi.exe', ['--query-gpu=name,memory.total,memory.used', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 4000 })
    const first = stdout.split(/\r?\n/)[0]
    const match = /^(.*),\s*(\d+),\s*(\d+)\s*$/.exec(first)
    if (match) { gpu = match[1].trim(); vram = Number(match[2]); vramUsed = Number(match[3]) }
  } catch { /* A CPU configuration is supported. */ }
  return { windows: release(), x64: process.platform === 'win32' && arch() === 'x64', gpu, vram, vramUsed, ram: totalmem(),
    disk: await room(modelDir), runtimeDisk: await room(root) }
}

async function firstExecutable(paths: string[]): Promise<string | undefined> {
  for (const path of paths.filter(Boolean)) if (await exists(path)) return path
}

async function javaExecutable(root: string): Promise<string | undefined> {
  const runtime = join(root, 'runtime', 'java')
  const children = await readdir(runtime).catch(() => [])
  const installed = await firstExecutable([
    ...children.map(folder => join(runtime, folder, 'bin', 'java.exe')),
    process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'java.exe') : '',
    ...(process.env.PATH ?? '').split(delimiter).filter(Boolean).map(folder => join(folder, 'java.exe')),
  ])
  if (installed) {
    try {
      const { stdout } = await runFile(installed, ['--version'], { windowsHide: true, timeout: 4000 })
      if (Number(/(?:openjdk|java) (\d+)/.exec(stdout)?.[1]) >= 17) return installed
    } catch { /* Install a portable JRE if the discovered Java does not work. */ }
  }
}

async function ollamaExecutable(root: string): Promise<string | undefined> {
  return firstExecutable([join(root, 'runtime', 'ollama', 'ollama.exe'),
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe') : '',
    ...(process.env.PATH ?? '').split(delimiter).filter(Boolean).map(folder => join(folder, 'ollama.exe'))])
}

export async function toolchain(options: SetupOptions): Promise<Toolchain> {
  const { root, resources, modelDir } = options
  return { python: join(root, 'runtime', 'python', 'python.exe'), java: await javaExecutable(root) ?? '',
    tool: join(root, 'runtime', 'LanguageTool-6.6'), ollama: await ollamaExecutable(root) ?? '',
    backend: join(resources, 'backend'), modelDir,
    ollamaModels: options.profile === 'full' ? await ollamaModelDirectory(modelDir) : undefined }
}

export async function ollamaModelDirectory(modelDir: string, external = process.env.OLLAMA_MODELS || join(homedir(), '.ollama', 'models')): Promise<string> {
  const managed = join(modelDir, 'ollama')
  type BlobRef = { digest: string; size: number }
  const [name, tag] = model.split(':')
  const complete = async (folder: string) => {
    try {
      const manifest = JSON.parse(await readFile(join(folder, 'manifests', 'registry.ollama.ai', 'library', name, tag), 'utf8')) as
        { config: BlobRef; layers: BlobRef[] }
      if (!manifest.layers.length) return false
      const available = await Promise.all([manifest.config, ...manifest.layers].map(async blob => {
        if (!/^sha256:[a-f0-9]{64}$/.test(blob.digest) || !Number.isSafeInteger(blob.size) || blob.size <= 0) return false
        const file = await stat(join(folder, 'blobs', blob.digest.replace(':', '-')))
        return file.isFile() && file.size === blob.size
      }))
      return available.every(Boolean)
    } catch { return false }
  }
  if (await complete(managed)) return managed
  const installed = resolve(external)
  return await complete(installed) ? installed : managed
}

export function command(executable: string, args: string[], cwd: string, signal: AbortSignal, env?: NodeJS.ProcessEnv,
  progress?: (line: string) => void, timeout = 20 * 60_000): Promise<void> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd, env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let errorText = ''
    const abort = () => { clearTimeout(deadline); void stopTree(child) }
    const deadline = setTimeout(() => {
      void stopTree(child)
      reject(new Error(`${basename(executable)} did not finish in time. Retry setup to continue.`))
    }, timeout)
    signal.addEventListener('abort', abort, { once: true })
    child.stdout?.on('data', (chunk: Buffer) => {
      const line = chunk.toString().split(/[\r\n]+/).filter(Boolean).at(-1)?.replace(/\x1b\[[0-9;]*m/g, '').trim()
      if (line && /^(Collecting |Downloading |Installing collected packages|Processing |Using cached )/.test(line)) progress?.(line.slice(0, 190))
    })
    child.stderr?.on('data', (chunk: Buffer) => { errorText = (errorText + chunk.toString()).slice(-1600) })
    child.once('error', error => { clearTimeout(deadline); signal.removeEventListener('abort', abort); reject(error) })
    child.once('close', code => {
      clearTimeout(deadline)
      signal.removeEventListener('abort', abort)
      if (signal.aborted) reject(signal.reason)
      else if (code !== 0) reject(new Error(`${basename(executable)} exited with code ${code}. ${errorText.trim()}`))
      else resolve()
    })
  })
}

export async function adoptWheelPartial(packages: string, temp: string, wheel: Asset): Promise<boolean> {
  const target = join(packages, wheel.file)
  const partial = target + '.part'
  if (await exists(target) || await exists(partial)) return false
  const children = await readdir(temp, { withFileTypes: true }).catch(() => [])
  const candidates = await Promise.all(children.filter(child => child.isDirectory() && child.name.startsWith('pip-unpack-'))
    .map(async child => {
      const file = join(temp, child.name, wheel.file)
      return { file, details: await stat(file).catch(() => undefined) }
    }))
  const best = candidates.filter(({ details }) => details?.isFile() && details.size > 1024 ** 2 &&
    details.size <= (wheel.bytes ?? Infinity) && Date.now() - details.mtimeMs > 5000)
    .sort((a, b) => b.details!.size - a.details!.size)[0]
  if (!best) return false
  await mkdir(packages, { recursive: true })
  await rename(best.file, partial)
  return true
}

export function ollamaEnvironment(modelDir: string, port: number, models = join(modelDir, 'ollama')): NodeJS.ProcessEnv {
  return { OLLAMA_HOST: `127.0.0.1:${port}`, OLLAMA_MODELS: models, OLLAMA_NO_CLOUD: '1', OLLAMA_NOPRUNE: '1',
    OLLAMA_MAX_LOADED_MODELS: '1', OLLAMA_NUM_PARALLEL: '1', OLLAMA_FLASH_ATTENTION: '1', OLLAMA_KV_CACHE_TYPE: 'q8_0' }
}

export async function hasOllama(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/show`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }),
      redirect: 'error', signal: AbortSignal.timeout(1500) })
    if (!response.ok) return false
    const data = await response.json() as { model_info?: unknown; remote_host?: string; remote_model?: string }
    return Boolean(data.model_info && !data.remote_host && !data.remote_model)
  } catch { return false }
}

export async function setup(options: SetupOptions, signal: AbortSignal, publish: (row: SetupRow) => void): Promise<Toolchain> {
  const { root, resources, profile, modelDir } = options
  const system = await systemInfo(root, modelDir)
  if (!system.x64 || Number(system.windows.split('.')[0]) < 10) throw new Error('Avid needs Windows 10 or 11 x64.')
  const runtime = join(root, 'runtime')
  const pythonDir = join(runtime, 'python')
  const packageDir = join(runtime, 'downloads')
  const temp = join(runtime, 'temp')
  await mkdir(temp, { recursive: true })
  const tool = await toolchain(options)
  const pinned = JSON.parse(await readFile(join(resources, 'desktop-assets.json'), 'utf8').catch(() =>
    readFile(join(resources, 'desktop', 'assets.json'), 'utf8'))) as { spacy: Asset; models: Asset[] }
  const rows = [
    ['python', 'Python and backend', 'FastAPI runtime, proofreading dependencies and SymSpell dictionary'],
    ['language', 'Java and LanguageTool', 'Portable Java 17 and the local grammar engine'],
    ['spacy', 'English language model', 'spaCy styles and sentence analysis'],
    ...(profile !== 'light' ? [
      ['torch', 'PyTorch runtime', 'Checks whether the required machine-learning runtime is installed'],
      ['model-libraries', 'Grammar and tone libraries', 'Transformers and SentencePiece'],
      ['grammar-model', 'Grammar model', 'T5 grammar correction'],
      ['tone-model', 'Tone model', 'DistilBERT tone classification'],
    ] : []),
    ...(profile === 'full' ? [['ollama', 'Ollama and Qwen', 'Local AI rewrites']] : []),
  ] as const
  const definitions = new Map(rows.map(([id, label, detail]) => [id, { id, label, detail }]))
  for (const item of definitions.values()) publish({ ...item, state: 'waiting' })
  const phase = (item: SetupRow, detail: string, transfer?: Transfer) => publish({ ...item, detail, transfer })
  const get = async (asset: Asset, item: SetupRow, folder = packageDir,
    aggregate?: (transfer: Transfer) => Transfer) => {
    const path = join(folder, asset.file)
    const label = basename(asset.file)
    phase(item, `Checking local ${label}…`)
    if (await matches(path, asset, signal)) return { path, reused: true }
    const partial = await stat(path + '.part').then(file => file.size, () => 0)
    const expected = asset.bytes ?? 0
    if (expected && await room(dirname(path)) < Math.max(0, expected - partial)) {
      throw new Error(`Not enough free space to finish ${label}. Free space or choose a different drive for models.`)
    }
    let detail = `Downloading ${label}`
    let latest: Transfer | undefined
    await download(asset, path, signal, transfer => {
      latest = aggregate?.(transfer) ?? transfer
      phase(item, detail, latest)
    }, fetch, status => {
      detail = status.replace(asset.file, label)
      phase(item, detail, latest)
    }, true)
    return { path, reused: false }
  }
  async function step(id: string, action: (item: SetupRow) => Promise<string | void>) {
    signal.throwIfAborted()
    const item: SetupRow = { ...definitions.get(id)!, state: 'active' }
    publish(item)
    try {
      const detail = await action(item)
      signal.throwIfAborted()
      publish({ ...item, state: 'ready', detail: detail ?? item.detail })
    }
    catch (error) { publish({ ...item, state: 'error', detail: error instanceof Error ? error.message : String(error) }); throw error }
  }
  const pythonProbe = async (code: string, args: string[] = []) => {
    if (!await exists(tool.python)) return false
    try {
      await command(tool.python, ['-I', '-c', code, ...args], tool.backend, signal, undefined, undefined, 90_000)
      return true
    } catch { signal.throwIfAborted(); return false }
  }
  const installed = (...requirements: string[]) => pythonProbe(validatePackages, requirements)
  const requirement = (file: string) => '@' + join(tool.backend, file)
  const install = async (item: SetupRow, detail: string, args: string[]) => {
    phase(item, detail)
    await command(tool.python,
      ['-u', '-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '--only-binary=:all:',
        '--progress-bar', 'off', '--timeout', '30', '--retries', '2', ...args], tool.backend, signal,
      { PIP_CONFIG_FILE: 'NUL', PIP_INDEX_URL: 'https://pypi.org/simple', PIP_EXTRA_INDEX_URL: '',
        PIP_CACHE_DIR: join(runtime, 'wheels'), TMP: temp, TEMP: temp },
      line => phase(item, `${detail} · ${line}`))
  }
  await step('python', async item => {
    phase(item, 'Checking the local Python runtime and proofreading libraries…')
    const currentPython = await pythonProbe('import sys; assert sys.version_info[:3] == (3, 11, 9)')
    if (!currentPython) {
      const archive = await get(python, item)
      phase(item, 'Extracting Python 3.11.9…')
      await mkdir(pythonDir, { recursive: true })
      await extract(archive.path, { dir: pythonDir })
      await writeFile(join(pythonDir, 'python311._pth'), 'python311.zip\n.\nLib\\site-packages\nimport site\n')
    }
    if (!await pythonProbe('import pip._vendor.packaging.requirements')) {
      const site = join(pythonDir, 'Lib', 'site-packages')
      await mkdir(site, { recursive: true })
      await extract((await get(pip, item)).path, { dir: site })
    }
    if (await installed(requirement('requirements.txt'), requirement('requirements-style.txt'))) {
      return 'Python 3.11.9 and compatible proofreading libraries verified. Reused.'
    }
    await install(item, 'Installing missing proofreading libraries', ['-r', 'requirements.txt', '-r', 'requirements-style.txt'])
    if (!await installed(requirement('requirements.txt'), requirement('requirements-style.txt'))) throw new Error('The proofreading libraries did not pass their version check.')
    return 'Python and proofreading libraries verified.'
  })
  await step('language', async item => {
    phase(item, 'Checking Java and LanguageTool 6.6…')
    if (!tool.java) {
      const folder = join(runtime, 'java')
      await mkdir(folder, { recursive: true })
      await extract((await get(java, item)).path, { dir: folder })
      tool.java = await javaExecutable(root) ?? ''
    }
    if (!tool.java) throw new Error('The Java runtime could not be opened.')
    const commandLine = join(tool.tool, 'languagetool-commandline.jar')
    const server = join(tool.tool, 'languagetool-server.jar')
    const versionReady = async () => await exists(server) && /LanguageTool version 6\.6\s/i.test(
      await runFile(tool.java, ['-jar', commandLine, '--version'], { windowsHide: true, timeout: 12_000, signal })
        .then(result => result.stdout, () => ''))
    if (await versionReady()) return 'Java and LanguageTool 6.6 verified. Reused.'
    const archive = await get(language, item)
    phase(item, 'Extracting LanguageTool 6.6…')
    await extract(archive.path, { dir: runtime })
    if (!await versionReady()) throw new Error('LanguageTool 6.6 could not be verified after extraction.')
    return 'LanguageTool 6.6 verified.'
  })
  await step('spacy', async item => {
    phase(item, 'Checking spaCy English model 3.8.0…')
    if (await installed('en-core-web-sm==3.8.0')) return 'spaCy English model 3.8.0 verified. Reused.'
    await install(item, 'Installing the spaCy English model', [(await get(pinned.spacy, item)).path])
    if (!await installed('en-core-web-sm==3.8.0')) throw new Error('The installed spaCy model failed its version check.')
  })
  if (profile !== 'light') {
    await step('torch', async item => {
      phase(item, 'Checking the installed PyTorch version and runtime…')
      const current = await installed('torch==2.10.0')
      if (current && await pythonProbe('import torch; assert torch.ones(1).item() == 1')) return 'PyTorch 2.10.0 verified. Reused.'
      const cuda = Boolean(system.gpu && system.vram >= 3500)
      const wheel = cuda ? torch.cu128 : torch.cpu
      const adopted = await adoptWheelPartial(packageDir, temp, wheel)
      if (adopted) phase(item, 'Found an interrupted PyTorch download. Resuming…')
      const previous = await stat(join(packageDir, wheel.file + '.part')).then(file => file.size, () => 0)
      const cached = await stat(join(packageDir, wheel.file)).then(file => file.size === wheel.bytes, () => false)
      if (await room(packageDir) < (cuda ? 3 : .35) * GiB + (cached ? 0 : Math.max(0, wheel.bytes - previous))) {
        throw new Error('Not enough free space on the Avid runtime drive to download and unpack PyTorch.')
      }
      const archive = await get(wheel, item)
      await install(item, `Installing ${cuda ? 'CUDA' : 'CPU'} PyTorch from the verified wheel`,
        [...(current ? ['--force-reinstall'] : []), archive.path])
      phase(item, 'Starting PyTorch and checking GPU support…')
      if (cuda && !await pythonProbe('import torch; assert torch.cuda.is_available()')) {
        const fallback = await get(torch.cpu, item)
        await install(item, 'Installing CPU PyTorch because CUDA could not start', ['--force-reinstall', '--no-deps', fallback.path])
        if (!await pythonProbe('import torch; assert torch.ones(1).item() == 1')) throw new Error('The CPU PyTorch runtime failed its self-test.')
        return 'PyTorch 2.10.0 verified. Using CPU because CUDA did not start.'
      }
      if (!cuda && !await pythonProbe('import torch; assert torch.ones(1).item() == 1')) throw new Error('The PyTorch runtime failed its self-test.')
      return `${cuda ? 'CUDA' : 'CPU'} PyTorch 2.10.0 verified.`
    })
    await step('model-libraries', async item => {
      phase(item, 'Checking Transformers and SentencePiece…')
      if (await installed(requirement('requirements-gec.txt'))) return 'Compatible grammar and tone libraries verified. Reused.'
      await install(item, 'Installing missing grammar and tone libraries', ['-r', 'requirements-gec.txt'])
      if (!await installed(requirement('requirements-gec.txt'))) throw new Error('The model libraries did not pass their version check.')
    })
    for (const [id, folder] of [['grammar-model', 't5-base-grammar-correction'], ['tone-model', 'distilbert-emotion']] as const) {
      await step(id, async item => {
        const assets = pinned.models.filter(asset => asset.file.startsWith(folder + '/'))
        if (!assets.length) throw new Error('The model manifest is incomplete.')
        let reused = true
        let finished = 0
        const total = assets.reduce((count, asset) => count + (asset.bytes ?? 0), 0)
        for (const asset of assets) {
          const result = await get(asset, item, modelDir, value => {
            const received = finished + value.received
            return { ...value, received, total, eta: value.speed ? Math.max(0, total - received) / value.speed : null }
          })
          reused &&= result.reused
          finished += asset.bytes ?? 0
        }
        return reused ? 'All files match the bundled checksums. Reused.' : 'Model files downloaded and verified.'
      })
    }
  }
  if (profile === 'full') await step('ollama', async item => {
    phase(item, 'Checking for a local Ollama server and the Qwen 7B model…')
    if (await hasOllama(11434)) return 'Qwen 7B verified in the running Ollama server. Reused.'
    if (!tool.ollama) {
      const folder = join(runtime, 'ollama')
      await mkdir(folder, { recursive: true })
      await extract((await get(ollama, item)).path, { dir: folder })
      tool.ollama = await ollamaExecutable(root) ?? ''
    }
    if (!tool.ollama) throw new Error('The Ollama runtime could not be opened.')
    const port = await availablePort()
    const env = ollamaEnvironment(modelDir, port, tool.ollamaModels)
    const child = spawn(tool.ollama, ['serve'], { cwd: root, env: { ...process.env, ...env }, windowsHide: true, stdio: 'ignore' })
    let failed = false
    child.on('error', () => { failed = true })
    try {
      for (let attempt = 0; attempt < 100; attempt++) {
        signal.throwIfAborted()
        if (failed || child.exitCode !== null) throw new Error('Ollama exited while preparing the model.')
        if (await fetch(`http://127.0.0.1:${port}/api/tags`, { redirect: 'error', signal: AbortSignal.timeout(500) })
          .then(response => response.ok, () => false)) break
        await new Promise(resolve => setTimeout(resolve, 300))
      }
      if (await hasOllama(port)) return 'Local Qwen 7B model verified. Reused.'
      if (tool.ollamaModels !== join(modelDir, 'ollama')) {
        throw new Error('Ollama could not open the existing Qwen model. Start Ollama to verify it, or repair the existing model.')
      }
      phase(item, 'Asking Ollama to download and verify Qwen 7B…')
      const response = await fetch(`http://127.0.0.1:${port}/api/pull`, { method: 'POST', signal, redirect: 'error',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, stream: true }) })
      if (!response.ok || !response.body) throw new Error('The Ollama download could not start.')
      let partial = ''
      let started = Date.now()
      let previous = 0
      let activeDigest: string | undefined
      for await (const chunk of response.body.pipeThrough(new TextDecoderStream()) as unknown as AsyncIterable<string>) {
        const lines = (partial + chunk).split('\n')
        partial = lines.pop() ?? ''
        for (const line of lines.filter(Boolean)) {
          const data = JSON.parse(line) as { digest?: string; status?: string; error?: string; completed?: number; total?: number }
          if (data.error) throw new Error(data.error)
          if (activeDigest !== data.digest) { activeDigest = data.digest; previous = data.completed ?? 0; started = Date.now() }
          if (data.total && data.completed !== undefined) {
            const speed = Math.max(0, data.completed - previous) / Math.max(0.1, (Date.now() - started) / 1000)
            publish({ ...item, detail: data.status ?? item.detail, transfer: { received: data.completed, total: data.total,
              speed, eta: speed ? (data.total - data.completed) / speed : null } })
          }
        }
      }
      if (!await hasOllama(port)) throw new Error('Ollama did not finish verifying the downloaded model.')
      return 'Qwen 7B downloaded and verified.'
    } finally { await stopTree(child) }
  })
  return tool
}

export async function chooseModelDirectory(picked: string): Promise<string> {
  const containsModels = await Promise.all(['t5-base-grammar-correction', 'distilbert-emotion', 'ollama']
    .map(folder => exists(join(picked, folder))))
  const selected = basename(picked).toLowerCase() === 'avidmodels' || containsModels.some(Boolean)
    ? resolve(picked) : resolve(picked, 'AvidModels')
  await mkdir(selected, { recursive: true })
  return selected
}
