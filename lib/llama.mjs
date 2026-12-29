// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
import { randomBytes, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

export function inspectGGUF(file) {
  const resolved = fs.realpathSync.native(file)
  if (path.extname(resolved).toLowerCase() !== '.gguf' || !fs.statSync(resolved).isFile())
    throw Error('Select a GGUF model file.')
  const header = Buffer.alloc(4)
  const fd = fs.openSync(resolved, 'r')
  try {
    fs.readSync(fd, header, 0, 4, 0)
  } finally {
    fs.closeSync(fd)
  }
  if (header.toString('ascii') !== 'GGUF') throw Error('This file does not have a GGUF header.')
  return {
    id: randomUUID(),
    name: path.basename(resolved).replace(/\.gguf$/i, ''),
    file: resolved,
    bytes: fs.statSync(resolved).size,
  }
}

async function freePort() {
  const server = net.createServer()
  return new Promise((resolve, reject) => {
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      server.close(() => resolve(port))
    })
  })
}

export class Llama {
  constructor(directory, notify = () => {}) {
    this.directory = directory
    this.notify = notify
    this.executable = path.join(directory, process.platform === 'win32' ? 'llama-server.exe' : 'llama-server')
  }
  get status() {
    return {
      available: fs.existsSync(this.executable),
      state: this.current?.state || 'idle',
      id: this.current?.id || null,
    }
  }
  async use(model, context, signal) {
    if (!this.status.available) throw Error('Bundled llama.cpp was not found. Reinstall Orion Harness.')
    if (this.current?.id === model.id && this.current.context === context) {
      await this.current.ready
      if (!this.current) throw Error('Model closed.')
      return this.current.config
    }
    this.stop()
    inspectGGUF(model.file)
    const entry = { id: model.id, state: 'loading', context }
    this.current = entry
    this.notify(this.status)
    entry.ready = this.#launch(entry, model, signal)
    try {
      await entry.ready
      if (this.current !== entry) throw Error('Model selection changed.')
      entry.state = 'ready'
      this.notify(this.status)
      return entry.config
    } catch (err) {
      if (this.current === entry) this.stop()
      throw err
    }
  }
  async #launch(entry, model, signal) {
    const port = await freePort()
    signal?.throwIfAborted()
    if (this.current !== entry) throw Error('Model load cancelled.')
    const key = randomBytes(32).toString('hex')
    const url = `http://127.0.0.1:${port}`
    entry.config = { url: url + '/v1', key, model: 'orion-gguf', protocol: 'chat', id: 'llama' }
    const env = { LLAMA_API_KEY: key }
    for (const name of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'LANG', 'TMPDIR', 'HOME', 'USERPROFILE'])
      if (process.env[name]) env[name] = process.env[name]
    if (process.platform === 'linux') env.LD_LIBRARY_PATH = this.directory
    if (process.platform === 'darwin') env.DYLD_LIBRARY_PATH = this.directory
    const child = spawn(
      this.executable,
      [
        '--model',
        model.file,
        '--alias',
        'orion-gguf',
        '--host',
        '127.0.0.1',
        '--port',
        String(port),
        '--parallel',
        '1',
        '--ctx-size',
        String(entry.context),
        '--offline',
        '--no-webui',
        '--no-slots',
        '--no-warmup',
        '--no-models-autoload',
        '--no-mmproj',
        '--jinja',
      ],
      { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'], cwd: this.directory, env },
    )
    entry.child = child
    let logs = '',
      problem = ''
    const capture = chunk => {
      logs = (logs + chunk.toString('utf8')).slice(-3000)
    }
    child.stdout.on('data', capture)
    child.stderr.on('data', capture)
    child.once('error', e => {
      problem = e.message
    })
    child.once('exit', code => {
      problem = 'llama.cpp stopped (' + code + '). ' + logs.replaceAll(key, '[redacted]').slice(-700)
      if (this.current === entry && entry.state === 'ready') {
        this.current = undefined
        this.notify(this.status)
      }
    })
    const deadline = Date.now() + 240000
    while (Date.now() < deadline) {
      signal?.throwIfAborted()
      if (problem) throw Error(problem)
      if (this.current !== entry) throw Error('Model load cancelled.')
      try {
        const res = await fetch(url + '/health', {
          redirect: 'error',
          signal: AbortSignal.timeout(1800),
          headers: { authorization: 'Bearer ' + key },
        })
        const health = await res.json()
        if (res.ok && health.status === 'ok') return
      } catch {}
      await sleep(200, undefined, { signal })
    }
    throw Error('Model load exceeded four minutes. Try a smaller quantization or context.')
  }
  stop() {
    const old = this.current
    this.current = undefined
    if (old?.child) {
      const c = old.child
      c.kill()
      setTimeout(() => {
        if (c.exitCode === null && c.signalCode === null) c.kill('SIGKILL')
      }, 2000).unref()
    }
    if (old) this.notify(this.status)
  }
}
