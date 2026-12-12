import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

export type ServiceId = 'language' | 'backend' | 'ollama'
export type ServiceStatus = { state: 'stopped' | 'starting' | 'ready' | 'retrying' | 'error'; retries: number; detail?: string; latency?: number; reused?: boolean }
export type ServiceSpec = { id: ServiceId; command?: string; args: string[]; cwd: string; env?: NodeJS.ProcessEnv;
  probe: () => Promise<boolean>; prepare?: (signal: AbortSignal) => Promise<boolean>; reused?: boolean }

export async function availablePort(): Promise<number> {
  const socket = createServer()
  await new Promise<void>((resolve, reject) => {
    socket.once('error', reject)
    socket.listen(0, '127.0.0.1', resolve)
  })
  const address = socket.address()
  if (!address || typeof address === 'string') throw new Error('Could not allocate a loopback port.')
  await new Promise<void>((resolve, reject) => socket.close(error => error ? reject(error) : resolve()))
  return address.port
}

export class ServiceLog {
  constructor(readonly root: string, readonly byteLimit = 5 * 1024 * 1024) {}
  write(id: ServiceId, message: string): void {
    try {
      mkdirSync(this.root, { recursive: true })
      const base = join(this.root, `${id}.log`)
      if (existsSync(base) && statSync(base).size >= this.byteLimit) {
        if (existsSync(`${base}.2`)) unlinkSync(`${base}.2`)
        if (existsSync(`${base}.1`)) renameSync(`${base}.1`, `${base}.2`)
        renameSync(base, `${base}.1`)
      }
      appendFileSync(base, `${new Date().toISOString()} ${message}\n`)
    } catch { /* A locked log file must not prevent process cleanup. */ }
  }
  tail(id: ServiceId): string {
    try { return readFileSync(join(this.root, `${id}.log`), 'utf8').split('\n').slice(-100).join('\n') }
    catch { return '' }
  }
}

export function stopTree(child: ChildProcess): Promise<void> {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
  if (process.platform !== 'win32') {
    child.kill()
    return Promise.resolve()
  }
  return new Promise(resolve => {
    execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 8000 }, error => {
      if (error && child.exitCode === null) child.kill()
      resolve()
    })
  })
}

export class ManagedService {
  status: ServiceStatus = { state: 'stopped', retries: 0 }
  lastCheckMs?: number
  private child?: ChildProcess
  private epoch = 0
  private timer?: NodeJS.Timeout
  private preparation?: AbortController
  constructor(readonly spec: ServiceSpec, private log: ServiceLog, private onChange: () => void,
    private readonly limits = { poll: 2500, start: 45000, retry: 750 }) {}

  private publish(state: ServiceStatus['state'], detail?: string, latency?: number): void {
    this.status = { state, detail, latency, retries: this.status.retries, reused: this.spec.reused }
    this.onChange()
  }

  async start(): Promise<void> {
    if (['starting', 'ready', 'retrying'].includes(this.status.state)) return
    this.status.retries = 0
    await this.launch(++this.epoch)
  }

  private async launch(epoch: number): Promise<void> {
    if (epoch !== this.epoch) return
    this.publish('starting')
    let exited = false
    if (!this.spec.reused && this.spec.command) {
      const child = spawn(this.spec.command, this.spec.args, { cwd: this.spec.cwd,
        env: { ...process.env, ...this.spec.env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      this.child = child
      child.on('error', error => { exited = true; this.log.write(this.spec.id, `Process error: ${error.name} ${(error as NodeJS.ErrnoException).code ?? ''}`) })
      child.on('exit', code => { exited = true; this.log.write(this.spec.id, `Process exited with code ${code ?? 'signal'}`) })
      // Capture only application-owned metadata. Engine stderr can include submitted text.
      child.stdout?.on('data', () => {})
      child.stderr?.on('data', (chunk: Buffer) => {
        for (const line of chunk.toString().split('\n')) {
          const metrics = /\{"event": "check_complete", "elapsed_ms": ([\d.]+), "character_count": (\d+), "issue_count": (\d+)\}/.exec(line)
          if (metrics) {
            this.lastCheckMs = Number(metrics[1])
            this.log.write(this.spec.id, `Check ${metrics[1]} ms, ${metrics[2]} characters, ${metrics[3]} issues`)
          }
          const warmStyle = /^INFO:\s+(Style warm-up completed in \d+ ms)\r?$/.exec(line)
          if (warmStyle) this.log.write(this.spec.id, warmStyle[1])
        }
      })
    }
    const deadline = Date.now() + this.limits.start
    do {
      const started = performance.now()
      const ready = await this.spec.probe().catch(() => false)
      const latency = Math.round(performance.now() - started)
      if (epoch !== this.epoch) return
      if (ready && !exited) {
        if (this.spec.prepare) {
          const preparation = new AbortController()
          this.preparation = preparation
          const timeout = AbortSignal.timeout(Math.max(1, deadline - Date.now()))
          const prepared = await this.spec.prepare(AbortSignal.any([timeout, preparation.signal])).catch(() => false)
          if (this.preparation === preparation) this.preparation = undefined
          if (epoch !== this.epoch) return
          if (exited || !prepared) {
            await this.retry(epoch, exited ? 'The process exited during warm-up.' : 'The service did not finish warming up.')
            return
          }
        }
        this.log.write(this.spec.id, this.spec.reused ? 'Using existing loopback service' : 'Service ready')
        this.publish('ready', undefined, latency)
        this.monitor(epoch)
        return
      }
      if (exited) break
      await wait(Math.min(this.limits.poll, 500))
    } while (epoch === this.epoch && Date.now() < deadline)
    await this.retry(epoch, exited ? 'The process exited.' : 'The service did not answer its health check.')
  }

  private monitor(epoch: number, failures = 0): void {
    this.timer = setTimeout(async () => {
      const started = performance.now()
      const ready = await this.spec.probe().catch(() => false)
      if (epoch !== this.epoch) return
      if (!ready && failures >= 2) { await this.retry(epoch, 'Health checks failed.'); return }
      if (ready) this.publish('ready', undefined, Math.round(performance.now() - started))
      this.monitor(epoch, ready ? 0 : failures + 1)
    }, this.limits.poll)
    this.timer.unref()
  }

  private async retry(epoch: number, detail: string): Promise<void> {
    if (epoch !== this.epoch) return
    const child = this.child
    if (child) await stopTree(child)
    if (epoch !== this.epoch) return
    this.child = undefined
    this.log.write(this.spec.id, detail)
    if (this.spec.reused || this.status.retries >= 3) { this.publish('error', detail); return }
    this.status.retries++
    this.publish('retrying', detail)
    await wait(this.limits.retry * this.status.retries)
    await this.launch(epoch)
  }

  async stop(): Promise<void> {
    ++this.epoch
    clearTimeout(this.timer)
    this.preparation?.abort()
    const child = this.child
    this.child = undefined
    if (child) await stopTree(child)
    this.publish('stopped')
  }

  async restart(): Promise<void> {
    await this.stop()
    await this.start()
  }
}
