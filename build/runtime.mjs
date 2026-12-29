// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
// The desktop app never calls this file. Both the developer launcher and
// the installer builder verify the same pinned release binaries before use.
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
export const meta = require('./runtimes.json')
export const cache = path.resolve(process.env.ORION_CACHE || 'build-out/cache')
fs.mkdirSync(cache, { recursive: true })

export function run(file, args, options = {}) {
  const r = spawnSync(file, args, { windowsHide: true, stdio: 'inherit', shell: false, ...options })
  if (r.error) throw r.error
  if (r.status !== 0) throw Error(file + ' failed (' + r.status + ')')
}
async function verify(file, hash) {
  const sha = createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) sha.update(chunk)
  if (sha.digest('hex') !== hash)
    throw Error('Checksum mismatch for ' + file + '. Remove this cached download and try again.')
}
export async function get(name, url, hash, override) {
  const filename = override ? path.resolve(override) : path.join(cache, name)
  if (!fs.existsSync(filename)) {
    if (override) throw Error('File not found: ' + filename)
    console.log('Fetching ' + url)
    const temp = filename + '.' + randomUUID() + '.download'
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15 * 60 * 1000) })
      if (!res.ok) throw Error('Could not download ' + url + ' (HTTP ' + res.status + ')')
      await pipeline(res.body, fs.createWriteStream(temp, { flags: 'wx' }))
      await verify(temp, hash)
      fs.renameSync(temp, filename)
    } finally {
      if (fs.existsSync(temp)) fs.unlinkSync(temp)
    }
  } else await verify(filename, hash)
  return filename
}
export async function runtime(target) {
  const cfg = meta.targets[target]
  if (!cfg) throw Error('Supported targets: ' + Object.keys(meta.targets).join(', '))
  const name = 'electron-v' + meta.electron + '-' + target + '.zip'
  const electron = await get(
    name,
    'https://github.com/electron/electron/releases/download/v' + meta.electron + '/' + name,
    cfg.electron,
    process.env.ORION_ELECTRON_ZIP,
  )
  const llama = await get(
    target.startsWith('win32') ? 'llama-win.zip' : 'llama-' + cfg.file,
    'https://github.com/ggml-org/llama.cpp/releases/download/' +
      cfg.tag +
      '/llama-' +
      cfg.tag +
      '-bin-' +
      cfg.file,
    cfg.sha256,
    process.env.ORION_LLAMA_ARCHIVE,
  )
  return { electron, llama, cfg }
}
export const llamaWindowsFiles = [
  'llama-server.exe',
  'llama-server-impl.dll',
  'ggml*.dll',
  'llama.dll',
  'mtmd.dll',
  'llama-common.dll',
  'libomp.dll',
  'LICENSE*',
  '-x!ggml-rpc.dll',
]
