// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { runtime, meta, cache, get, run, llamaWindowsFiles } from './runtime.mjs'
const require = createRequire(import.meta.url)
const root = process.cwd()
const target = process.argv[2] || process.platform + '-' + process.arch
const { electron, llama } = await runtime(target)
const out = path.resolve(process.env.ORION_OUT || 'dist')
fs.mkdirSync(out, { recursive: true })
const tmp = fs.mkdtempSync(path.join(cache, target + '-stage-'))
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const win = target.startsWith('win32')
if (!process.env.ORION_REUSE_UI) run(process.execPath, ['build/bundle.mjs'])
run(process.execPath, ['build/stage.mjs', path.join(tmp, 'app')])
if (win) {
  if (process.platform !== 'win32')
    throw Error('Windows packaging requires Windows and the Microsoft Visual C++ redistributable files.')
  const nsis = await get('nsis.7z', meta.nsis.url, meta.nsis.sha256)
  const nsisDir = path.join(tmp, 'nsis')
  const seven = require('7zip-bin').path7za
  run(seven, ['x', '-y', '-bso0', '-o' + nsisDir, nsis])
  const payload = path.join(tmp, 'windows')
  const resources = path.join(payload, 'resources')
  const server = path.join(resources, 'llama')
  run(seven, ['x', '-y', '-bso0', '-o' + payload, electron, '-x!resources\\default_app.asar'])
  run(seven, ['x', '-y', '-bso0', '-o' + server, llama, ...llamaWindowsFiles])
  let crt = process.env.ORION_CRT
  if (!crt) {
    for (const key of ['ProgramFiles(x86)', 'ProgramFiles']) {
      if (!process.env[key]) continue
      const matches = fs.globSync('Microsoft Visual Studio/*/*/VC/Redist/MSVC/*/x64/Microsoft.VC*.CRT', {
        cwd: process.env[key],
      })
      if (matches.length) {
        crt = path.join(process.env[key], matches.sort().at(-1))
        break
      }
    }
  }
  if (!crt) throw Error('Set ORION_CRT to your x64 Microsoft.VC*.CRT redistributable directory.')
  for (const dll of ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'])
    fs.copyFileSync(path.join(crt, dll), path.join(server, dll))
  fs.cpSync(path.join(tmp, 'app'), path.join(resources, 'app'), { recursive: true })
  run(process.execPath, [
    'build/brand.mjs',
    path.join(payload, 'electron.exe'),
    path.join(payload, 'Orion Harness.exe'),
  ])
  fs.unlinkSync(path.join(payload, 'electron.exe'))
  const bitmap = path.join(tmp, 'wizard.bmp')
  run(process.execPath, ['build/wizard.mjs', bitmap])
  const del = [],
    dirs = []
  let size = 0
  for (const name of fs.readdirSync(payload, { recursive: true })) {
    const item = fs.lstatSync(path.join(payload, name))
    if (item.isDirectory()) dirs.push(name)
    else {
      del.push('Delete "$INSTDIR\\' + name.replaceAll('$', '$$$$') + '"')
      size += item.size
    }
  }
  const remove = path.join(tmp, 'remove.nsh')
  fs.writeFileSync(
    remove,
    del.concat(dirs.sort((a, b) => b.length - a.length).map(d => 'RMDir "$INSTDIR\\' + d + '"')).join('\r\n'),
  )
  const installer = path.join(out, 'Orion-Harness-1.0.0-Windows-x64-Setup.exe')
  run(path.join(nsisDir, 'Bin', 'makensis.exe'), [
    '/V3',
    '/INPUTCHARSET',
    'UTF8',
    '/DSOURCE=' + root,
    '/DPAYLOAD=' + payload,
    '/DWIZARD=' + bitmap,
    '/DOUTPUT=' + installer,
    '/DREMOVE_LIST=' + remove,
    '/DSIZE=' + Math.ceil(size / 1024),
    path.join(root, 'build', 'windows.nsi'),
  ])
  console.log('Installed bytes:', size, 'Installer bytes:', fs.statSync(installer).size)
} else {
  run(python, ['build/unix.py', target, electron, llama, tmp, out])
}
console.log('Build stage:', tmp)
if (
  !process.env.ORION_KEEP_STAGE &&
  path.dirname(tmp) === cache &&
  path.basename(tmp).startsWith(target + '-stage-')
)
  fs.rmSync(tmp, { recursive: true, force: true })
