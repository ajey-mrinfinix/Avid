import { defineConfig } from 'vite'
import { readFile } from 'node:fs/promises'

export default defineConfig({
  plugins: process.env.VITE_AVID_INTRO_SOUNDTRACK === '/audio/three-note-bloom.wav' ? [{
    name: 'avid-local-intro-audio',
    apply: 'build',
    async generateBundle() {
      const source = await readFile(new URL('./intro-local/three-note-bloom.wav', import.meta.url))
      this.emitFile({ type: 'asset', fileName: 'audio/three-note-bloom.wav', source })
    },
  }] : [],
  build: { rollupOptions: { input: { index: 'index.html', splash: 'splash.html' } } },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
})
