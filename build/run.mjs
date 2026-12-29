// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { run, runtime, meta, cache, llamaWindowsFiles } from './runtime.mjs'
const require = createRequire(import.meta.url)
const target = process.platform + '-' + process.arch,
  win = process.platform === 'win32'
const { electron, llama, cfg } = await runtime(target)
const location = path.join(cache, 'dev-' + target + '-' + meta.electron + '-' + cfg.tag)
const app = path.join(location, 'electron')
const engine = path.join(location, 'llama')
const exe = path.join(
  app,
  win ? 'electron.exe' : process.platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : 'electron',
)
const marker = path.join(location, '.ready')
if (
  !fs.existsSync(marker) ||
  !fs.existsSync(exe) ||
  !fs.existsSync(path.join(engine, win ? 'llama-server.exe' : 'llama-server'))
) {
  fs.mkdirSync(app, { recursive: true })
  fs.mkdirSync(engine, { recursive: true })
  if (win) {
    const seven = require('7zip-bin').path7za
    run(seven, ['x', '-y', '-bso0', '-o' + app, electron])
    run(seven, ['x', '-y', '-bso0', '-o' + engine, llama, ...llamaWindowsFiles])
    if (process.env.ORION_CRT)
      for (const file of ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'])
        fs.copyFileSync(path.join(process.env.ORION_CRT, file), path.join(engine, file))
  } else {
    run('unzip', ['-oq', electron, '-d', app])
    run('tar', ['-xzf', llama, '-C', engine, '--strip-components=1'])
  }
  fs.writeFileSync(marker, target)
}
run(process.execPath, ['build/bundle.mjs'])
if (!process.argv.includes('--prepare-only')) {
  const env = { ...process.env, ORION_LLAMA_DIR: engine }
  delete env.ELECTRON_RUN_AS_NODE
  run(exe, [process.cwd(), ...process.argv.slice(2)], { env, windowsHide: false })
}
