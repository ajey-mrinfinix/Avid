const { spawnSync } = require('node:child_process')
const { dirname } = require('node:path')

const electronDist = dirname(require('electron'))
const builder = require.resolve('electron-builder/out/cli/cli.js')
const sign = process.env.WIN_CSC_LINK || process.env.CSC_LINK
const options = ['--win', 'nsis', '--x64', '--publish', 'never', `--config.electronDist=${electronDist}`]
if (process.env.VITE_AVID_INTRO_SOUNDTRACK === '/audio/three-note-bloom.wav') options.push('--config.directories.output=dist-local')
if (!sign) options.push('--config.win.signExecutable=false')
const result = spawnSync(process.execPath, [builder, ...options], { stdio: 'inherit', windowsHide: true })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
