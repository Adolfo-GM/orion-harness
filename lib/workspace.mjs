// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
import { randomUUID } from 'node:crypto'
import { Store, newChat, defaults } from './store.mjs'
import { pickRoot, Project, validateRoots } from './scope.mjs'
import { Terminal } from './terminal.mjs'
import { Llama, inspectGGUF } from './llama.mjs'
import { discover } from './providers.mjs'
import { runAgent } from './agent.mjs'
import { modes, levels, validModel } from '../shared/catalog.mjs'

const title = (v, fallback) =>
  typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, 96) : fallback
function must(v, msg = 'Item not found.') {
  if (!v) throw Error(msg)
  return v
}
const lookup = (list, id) => must(list.find(x => x.id === id))
export class Workspace {
  constructor(host) {
    this.host = host
    this.store = new Store(host.data, host.vault)
    this.db = this.store.data
    this.engine = new Llama(host.llama, info => this.emit({ type: 'engine', info }))
    this.runs = new Map()
    this.projects = new Map()
    this.terminals = new Map()
    this.folders = new Map()
    this.approvals = new Map()
    this.loading = new Map()
    this.draft = { ...defaults }
    const { provider, model } = this.db.preferences
    if (provider && this.store.account(provider).local) Object.assign(this.draft, { provider, model })
  }
  emit(message) {
    this.host.emit(message)
  }
  snapshot() {
    return {
      ...this.store.snapshot(),
      draft: this.draft,
      engine: this.engine.status,
      platform: process.platform,
      version: this.host.version,
      runs: Object.fromEntries(
        [...this.runs].map(([id, r]) => [id, { status: r.status, partial: r.partial }]),
      ),
      pending: [...this.approvals.values()].map(a => ({ chatId: a.chatId, record: a.record })),
      terminals: Object.fromEntries([...this.terminals].map(([id, t]) => [id, t.state])),
    }
  }
  commit() {
    this.store.save()
    return this.snapshot()
  }
  project(id) {
    if (!this.projects.has(id)) this.projects.set(id, new Project(lookup(this.db.projects, id).roots))
    return this.projects.get(id)
  }
  terminal(chat) {
    if (!this.terminals.has(chat.id)) {
      const term = new Terminal(
        this.project(chat.projectId),
        state => this.emit({ type: 'terminal', chatId: chat.id, state }),
        chat.online,
      )
      this.terminals.set(chat.id, term)
    }
    return this.terminals.get(chat.id)
  }
  async pickFolders() {
    const paths = await this.host.pickFolders()
    return paths.map(p => {
      const root = { ...pickRoot(p, this.host.protectedPaths), token: randomUUID() }
      this.folders.set(root.token, root)
      return root
    })
  }
  ensureIdle(id) {
    if (this.runs.has(id) || this.terminals.get(id)?.job)
      throw Error('Wait for the current run or stop it first.')
  }
  drop(chat) {
    this.ensureIdle(chat.id)
    this.terminals.get(chat.id)?.close()
    this.terminals.delete(chat.id)
  }
  saveProject({ id, name, tokens }) {
    const current = id ? lookup(this.db.projects, id) : null
    const roots = tokens.map(t =>
      must(this.folders.get(t) || current?.roots.find(r => r.token === t), 'Pick this folder again.'),
    )
    validateRoots(roots)
    const label = title(name, roots[0].name)
    if (current) {
      const chats = this.db.chats.filter(c => c.projectId === id)
      for (const c of chats) this.ensureIdle(c.id)
      if (current.roots.map(r => r.token).join() !== tokens.join()) {
        for (const c of chats) this.drop(c)
        this.projects.delete(id)
      }
      Object.assign(current, { roots, name: label })
    } else {
      const p = { id: randomUUID(), name: label, roots }
      this.db.projects.unshift(p)
      this.createChat(p.id, this.draft)
      this.draft = { ...defaults }
    }
    for (const t of tokens) this.folders.delete(t)
  }
  createChat(projectId, settings) {
    lookup(this.db.projects, projectId)
    const prev = this.db.chats.find(c => c.projectId === projectId)
    const c = newChat(
      projectId,
      settings ??
        (prev
          ? { model: prev.model, provider: prev.provider, effort: prev.effort, online: prev.online }
          : this.draft),
    )
    this.db.chats.unshift(c)
    this.db.current = c.id
    return c
  }
  changeSettings(chat, change) {
    const next = {}
    if (Object.hasOwn(change, 'online')) {
      next.online = change.online === true
      if (!next.online) {
        if (chat.id) {
          this.cancel(chat.id)
          for (const controller of this.loading.values()) controller.abort()
        }
        if (
          chat.provider &&
          (!this.store.account(chat.provider).local || /(?:[-:]cloud|:remote)$/i.test(chat.model))
        )
          Object.assign(next, { provider: '', model: '', effort: 'default' })
      }
      this.terminals.get(chat.id)?.setOnline(next.online)
    }
    if (change.mode !== undefined) {
      if (!Object.hasOwn(modes, change.mode)) throw Error('Invalid approval mode.')
      next.mode = change.mode
    }
    if (change.provider !== undefined) {
      const cfg = this.store.account(change.provider)
      if (!cfg.ready || (!cfg.local && !(next.online ?? chat.online)))
        throw Error('Connect a provider and choose an available sandbox.')
      if (!validModel(change.model)) throw Error('Enter a model ID.')
      if (!(next.online ?? chat.online) && /(?:[-:]cloud|:remote)$/i.test(change.model))
        throw Error('This model needs Online mode.')
      Object.assign(next, { provider: change.provider, model: change.model, effort: 'default' })
      Object.assign(this.db.preferences, { provider: change.provider, model: change.model })
    }
    if (change.effort !== undefined) {
      const cfg = this.store.account(next.provider || chat.provider)
      const name =
        cfg.id === 'llama' ? lookup(this.db.gguf, next.model || chat.model).name : next.model || chat.model
      const available = levels(cfg.id, name, cfg.reasoning)
      if (change.effort !== 'default' && !available.includes(change.effort))
        throw Error('Unsupported effort.')
      next.effort = change.effort
    }
    Object.assign(chat, next)
  }
  ask(chatId, record, signal) {
    return new Promise((resolve, reject) => {
      const cancel = () => {
        this.approvals.delete(record.id)
        reject(Error('Approval cancelled.'))
      }
      signal.throwIfAborted()
      signal.addEventListener('abort', cancel, { once: true })
      this.approvals.set(record.id, {
        chatId,
        record,
        finish: allow => {
          signal.removeEventListener('abort', cancel)
          this.approvals.delete(record.id)
          resolve({ allow, reason: allow ? 'Approved by you.' : 'Declined by you.' })
        },
      })
      this.emit({ type: 'approval', chatId, record })
    })
  }
  cancel(chatId) {
    const run = this.runs.get(chatId)
    run?.controller.abort()
    if (run) this.terminals.get(chatId)?.stop()
  }
  async run(chat, run, task, cfg) {
    const id = chat.id
    const signal = run.controller.signal
    const emit = event => {
      if (event.type === 'message') {
        const m = event.message
        const index = chat.messages.findIndex(x => x.id === m.id)
        if (index < 0) chat.messages.push(m)
        else chat.messages[index] = m
        if (run.partial?.id === m.id) run.partial = null
        this.store.save()
      }
      if (event.type === 'status') run.status = event.value
      if (event.type === 'delta') {
        if (run.partial?.id !== event.id) run.partial = { id: event.id, text: '' }
        run.partial.text += event.text
      }
      this.emit({ ...event, chatId: id })
    }
    try {
      const project = this.project(chat.projectId)
      if (cfg.id === 'llama') {
        emit({ type: 'status', value: 'Loading GGUF' })
        const model = lookup(this.db.gguf, chat.model)
        const connection = await this.engine.use(model, this.db.preferences.context, signal)
        Object.assign(cfg, connection, { modelName: model.name, context: this.db.preferences.context })
      }
      signal.throwIfAborted()
      await runAgent({
        task,
        cfg,
        signal,
        mode: chat.mode,
        online: chat.online,
        messages: chat.messages,
        terminal: this.terminal(chat),
        project,
        emit,
        ask: (record, s) => this.ask(id, record, s),
        get searchKey() {
          return cfg.searchKey || ''
        },
      })
    } catch (e) {
      if (run.partial?.text)
        emit({ type: 'message', message: { ...run.partial, role: 'assistant', time: Date.now() } })
      const text = signal.aborted ? 'Run stopped.' : String(e.message || e).slice(0, 1500)
      emit({
        type: 'message',
        message: { role: signal.aborted ? 'note' : 'error', text, id: randomUUID(), time: Date.now() },
      })
    } finally {
      this.runs.delete(id)
      this.emit({ type: 'end', chatId: id })
    }
  }
  async send(chat, text) {
    this.ensureIdle(chat.id)
    if (typeof text !== 'string' || !text.trim() || text.length > 100000)
      throw Error('Enter 1 to 100,000 characters.')
    const cfg = await this.store.config(chat.provider, chat.online)
    if (!validModel(chat.model)) throw Error('Choose a model.')
    if (!chat.online && /(?:[-:]cloud|:remote)$/i.test(chat.model))
      throw Error('Cloud inference requires Online mode.')
    if (chat.provider === 'llama' && [...this.runs.values()].some(r => r.llama))
      throw Error('The bundled model is busy in another chat.')
    cfg.model = chat.model
    cfg.effort = chat.effort
    if (chat.online) cfg.searchKey = await this.store.searchKey
    this.ensureIdle(chat.id)
    if (
      !this.db.chats.includes(chat) ||
      chat.provider !== cfg.id ||
      chat.model !== cfg.model ||
      (!chat.online && !cfg.local)
    )
      throw Error('Chat changed. Send the message again.')
    const now = Date.now()
    if (!chat.messages.length && chat.title === 'New chat') chat.title = title(text, 'New chat').slice(0, 48)
    chat.time = now
    const task = text.trim()
    const message = { id: randomUUID(), time: now, role: 'user', text: task }
    chat.messages.push(message)
    this.store.save()
    const run = { controller: new AbortController(), status: 'Starting', llama: chat.provider === 'llama' }
    this.runs.set(chat.id, run)
    this.emit({ type: 'start', chatId: chat.id, message, title: chat.title })
    void this.run(chat, run, task, cfg)
    return true
  }
  async dispatch(op, args = {}) {
    const id = args.chatId,
      chat = id ? lookup(this.db.chats, id) : null
    switch (op) {
      case 'snapshot':
        return this.snapshot()
      case 'folders.pick':
        return this.pickFolders()
      case 'project.save':
        this.saveProject(args)
        break
      case 'project.remove': {
        lookup(this.db.projects, args.id)
        const list = this.db.chats.filter(c => c.projectId === args.id)
        for (const c of list) this.ensureIdle(c.id)
        for (const c of list) this.drop(c)
        this.db.projects = this.db.projects.filter(p => p.id !== args.id)
        this.db.chats = this.db.chats.filter(c => c.projectId !== args.id)
        if (list.some(c => c.id === this.db.current)) this.db.current = this.db.chats[0]?.id ?? null
        this.projects.delete(args.id)
        break
      }
      case 'chat.create':
        this.createChat(args.projectId)
        break
      case 'chat.select':
        this.db.current = must(chat).id
        break
      case 'chat.rename':
        chat.title = title(args.title, chat.title)
        break
      case 'chat.remove': {
        this.drop(chat)
        this.db.chats = this.db.chats.filter(c => c.id !== id)
        if (this.db.current === id)
          this.db.current = this.db.chats.find(c => c.projectId === chat.projectId)?.id ?? null
        if (!this.db.chats.some(c => c.projectId === chat.projectId)) this.createChat(chat.projectId)
        break
      }
      case 'chat.configure':
        if (this.runs.has(id) && args.change.online !== false)
          throw Error('Stop this run before changing its settings.')
        this.changeSettings(chat || this.draft, args.change)
        break
      case 'chat.send':
        return this.send(must(chat), args.text)
      case 'chat.stop':
        this.cancel(id)
        return true
      case 'approval': {
        const p = must(this.approvals.get(args.id), 'Approval has expired.')
        if (p.chatId !== id) throw Error('This action belongs to a different chat.')
        p.finish(args.allow === true)
        return true
      }
      case 'terminal.run': {
        this.ensureIdle(chat.id)
        return this.terminal(chat).run({ command: args.command, folder: args.folder, stdin: args.stdin })
      }
      case 'terminal.stop':
        return this.terminal(chat).stop()
      case 'terminal.clear': {
        const t = this.terminal(chat)
        t.log = t.log.filter(l => l.exit === null)
        t.notify(t.state)
        return true
      }
      case 'server.open': {
        const info = must(this.terminal(chat).servers.active.get(args.port)).info
        return this.host.openLink(info.url)
      }
      case 'server.stop':
        return this.terminal(chat).servers.stop(args.port)
      case 'link.open': {
        const url = new URL(args.url)
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
          throw Error('Expected a web URL.')
        if (!chat?.online) throw Error('External links are disabled in Offline mode.')
        if (await this.host.confirmLink(url.href)) return this.host.openLink(url.href)
        return false
      }
      case 'files.list':
        return this.project(chat.projectId).list(args.folder, args.path)
      case 'files.read':
        return this.project(chat.projectId).read(args.folder, args.path)
      case 'files.write':
        return this.project(chat.projectId).change(
          args.folder,
          args.path,
          args.create ? 'create_file' : 'write_file',
          { content: args.content, hash: args.hash },
        )
      case 'provider.save':
        await this.store.setAccount(args.id, args.edit)
        break
      case 'provider.refresh': {
        const online = (chat || this.draft).online
        const cfg = await this.store.config(args.id, online, true)
        if (cfg.id === 'llama') throw Error('Choose a GGUF file on disk.')
        const controller = new AbortController()
        this.loading.get(cfg.id)?.abort()
        this.loading.set(cfg.id, controller)
        try {
          const models = await discover(cfg, controller.signal)
          controller.signal.throwIfAborted()
          if (this.store.account(cfg.id).url !== cfg.url) throw Error('Connection changed. Try again.')
          this.store.discover(cfg.id, models)
        } finally {
          if (this.loading.get(cfg.id) === controller) this.loading.delete(cfg.id)
        }
        break
      }
      case 'search.key':
        await this.store.setSearch(args.key)
        break
      case 'gguf.pick': {
        const files = await this.host.pickModels()
        const models = files.map(inspectGGUF)
        for (const item of models) if (!this.db.gguf.some(m => m.file === item.file)) this.db.gguf.push(item)
        if (models.length) {
          const model = this.db.gguf.find(m => m.file === models[0].file)
          if (!this.runs.has(id))
            this.changeSettings(chat || this.draft, { provider: 'llama', model: model.id })
        }
        break
      }
      case 'gguf.context':
        if (![2048, 4096, 8192, 16384, 32768, 65536, 131072].includes(args.size))
          throw Error('Invalid context size.')
        this.db.preferences.context = args.size
        break
      case 'gguf.remove':
        if ([...this.runs.values()].some(r => r.llama)) throw Error('Stop the local model first.')
        if (this.engine.status.id === args.id) this.engine.stop()
        this.db.gguf = this.db.gguf.filter(m => m.id !== args.id)
        for (const c of [...this.db.chats, this.db.preferences, this.draft])
          if (c.provider === 'llama' && c.model === args.id)
            Object.assign(c, { provider: '', model: '', effort: 'default' })
        break
      case 'gguf.unload':
        if ([...this.runs.values()].some(r => r.llama)) throw Error('Stop the local run first.')
        this.engine.stop()
        break
      default:
        throw Error('Unknown action.')
    }
    return this.commit()
  }
  shutdown() {
    for (const r of this.runs.values()) r.controller.abort()
    for (const c of this.loading.values()) c.abort()
    for (const t of this.terminals.values()) t.close()
    this.engine.stop()
  }
}
