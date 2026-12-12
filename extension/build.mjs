import { cp, mkdir } from 'node:fs/promises'
import { build } from 'esbuild'

const port = Number(process.env.AVID_API_PORT ?? 8000)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('AVID_API_PORT must be a valid local port.')

await mkdir('dist', { recursive: true })
await Promise.all([
  cp('static', 'dist', { recursive: true }),
  build({
    entryPoints: ['src/background.ts', 'src/content.ts', 'src/popup.ts'],
    bundle: true, outdir: 'dist', platform: 'browser', format: 'iife', target: 'chrome120',
    define: { AVID_API_ENDPOINT: JSON.stringify(`http://localhost:${port}`) },
  }),
])
