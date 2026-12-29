// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
import { Worker } from 'node:worker_threads'
import { parseCommand } from './language.mjs'
import { webRequest } from './web.mjs'
import os from 'node:os'
import { PreviewServers } from './preview.mjs'
import { install } from './packages.mjs'

function info({ name, flags }) {
  const cpus = os.cpus()
  const memory =
    Math.round(os.totalmem() / 1048576) + ' MiB total, ' + Math.round(os.freemem() / 1048576) + ' MiB free'
  const time = new Date().toLocaleString() + ' ' + Intl.DateTimeFormat().resolvedOptions().timeZone
  const system = os.type() + ' ' + os.release() + ' ' + os.arch()
  switch (name) {
    case 'uname':
      return flags.includes('a')
        ? system
        : flags.includes('m')
          ? os.arch()
          : flags.includes('r')
            ? os.release()
            : os.type()
    case 'arch':
      return os.arch()
    case 'now':
      return time
    case 'nproc':
      return cpus.length
    case 'uptime':
      return Math.floor(os.uptime()) + ' seconds'
    case 'free':
      return memory
    default:
      return [system, cpus[0]?.model, cpus.length + ' logical processors', memory, time].join('\n')
  }
}

export function checkCommand(command, single = false) {
  parseCommand(command, single)
}

export class Terminal {
  constructor(project, notify = () => {}, online = false) {
    this.online = online
    this.project = project
    this.notify = notify
    this.cwd = '/work/1'
    this.log = []
    this.servers = new PreviewServers(project, () => this.notify(this.state))
  }
  setOnline(online) {
    if (this.online === online) return
    this.online = online
    this.close()
    this.servers = new PreviewServers(this.project, () => this.notify(this.state))
    this.cwd = '/work/1'
    this.notify(this.state)
  }
  async service(name, args, signal) {
    signal?.throwIfAborted()
    if (name === 'system') return info(args)
    if (name === 'server_stop') return this.servers.stop(args.port)
    if (name === 'server_list') return this.servers.list()
    if (!this.online) throw Error('Offline sandbox. Networking and servers are disabled.')
    if (name === 'install')
      return install(this.project, args.folder, args.path, args.kind, args.specs, signal)
    if (name === 'server_start') return this.servers.start(args, signal)
    if (name === 'http') return webRequest(args, signal, this.servers.list())
    throw Error('Unknown terminal service.')
  }
  get state() {
    return { cwd: this.cwd, running: !!this.job, log: this.log, servers: this.servers.list() }
  }
  #start() {
    const w = new Worker(new URL('./shell-worker.mjs', import.meta.url), {
      workerData: {
        folders: this.project.roots.length,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
      env: {},
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32, stackSizeMb: 6 },
    })
    w.on('message', async data => {
      const job = this.job
      if (w !== this.worker || !job) return
      if (data.type === 'done') {
        this.#finish(data)
        return
      }
      if (data.type !== 'fs' && data.type !== 'service') return
      const answer = { type: 'fs', id: data.id }
      try {
        const signal = job.abort.signal
        if (data.type === 'fs')
          answer.result = await this.project.request(data.folder, data.method, data.args, signal)
        else answer.result = await this.service(data.name, data.args, signal)
      } catch (e) {
        answer.error = e.message
        answer.code = e.code
      }
      // Ignore replies from interrupted commands and replaced terminals.
      if (this.worker === w && this.job === job) w.postMessage(answer)
    })
    const crash = error => {
      if (this.worker !== w) return
      this.worker = null
      this.#finish({ exit: 1, out: '', err: error.message, cwd: '/work/1' })
    }
    w.on('error', crash)
    w.on('exit', () => crash(Error('Terminal process closed.')))
    this.worker = w
  }
  #finish(data) {
    if (!this.job) return
    const { resolve, timeout, entry, abort } = this.job
    this.job = null
    clearTimeout(timeout)
    abort.abort()
    this.cwd = data.cwd
    Object.assign(entry, { exit: data.exit, out: data.out, err: data.err })
    this.trim()
    this.notify(this.state)
    resolve(entry)
  }
  trim() {
    let bytes = 0
    for (let i = this.log.length - 1; i >= 0; i--) {
      bytes += JSON.stringify(this.log[i]).length
      if (i < this.log.length - 1 && (bytes > 400000 || this.log.length - i > 100)) {
        this.log.splice(0, i + 1)
        break
      }
    }
  }
  run({ command, folder, stdin = '', background = false }, signal) {
    checkCommand(command)
    signal?.throwIfAborted()
    if (
      folder !== undefined &&
      (!Number.isSafeInteger(folder) || folder < 1 || folder > this.project.roots.length)
    )
      throw Error('Unknown terminal folder.')
    if (typeof stdin !== 'string' || stdin.length > 65536) throw Error('Invalid terminal input.')
    if (this.job) throw Error('The terminal is busy. Read it or stop the active command.')
    if (!this.worker) this.#start()
    if (folder) this.cwd = '/work/' + folder
    const entry = { command, cwd: this.cwd, exit: null, out: '', err: '', time: Date.now() }
    this.log.push(entry)
    const stop = () => this.stop()
    signal?.addEventListener('abort', stop, { once: true })
    const done = new Promise(resolve => {
      this.job = {
        entry,
        resolve,
        abort: new AbortController(),
        timeout: setTimeout(() => this.stop('Command timed out.'), 95000),
      }
    }).finally(() => signal?.removeEventListener('abort', stop))
    this.notify(this.state)
    this.worker.postMessage({ type: 'run', command, folder, stdin })
    return background ? Promise.resolve({ running: true, command, cwd: this.cwd }) : done
  }
  stop(reason = 'Interrupted') {
    if (!this.job) return false
    const w = this.worker
    this.worker = null
    this.#finish({ exit: 130, out: '', err: reason, cwd: '/work/1' })
    w?.terminate()
    return true
  }
  close() {
    this.servers.close()
    this.stop()
    const w = this.worker
    this.worker = null
    w?.terminate()
  }
}
