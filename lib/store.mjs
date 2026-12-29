// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { catalog, providers, normalizeURL, validModel } from '../shared/catalog.mjs'

export const defaults = { mode: 'ask', online: false, provider: '', model: '', effort: 'default' }
export function newChat(projectId, settings = {}) {
  return {
    id: randomUUID(),
    projectId,
    title: 'New chat',
    messages: [],
    time: Date.now(),
    ...defaults,
    ...settings,
  }
}
export class Store {
  constructor(dir, vault) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    this.file = path.join(dir, 'orion-state.json')
    this.vault = vault
    this.secure = false
    this.ephemeral = new Map()
    this.data = {
      version: 1,
      projects: [],
      chats: [],
      current: null,
      preferences: { ...defaults, context: 8192 },
      gguf: [],
      accounts: {},
      brave: null,
    }
    if (fs.existsSync(this.file)) {
      const state = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      if (state.version !== 1) throw Error('This version cannot read the saved Orion data.')
      this.data = state
      for (const chat of this.data.chats) {
        for (const m of chat.messages) if (['running', 'pending'].includes(m.status)) m.status = 'stopped'
      }
    }
  }
  save() {
    const pending = this.file + '.tmp-' + randomUUID()
    fs.writeFileSync(pending, JSON.stringify(this.data), {
      encoding: 'utf8',
      mode: 0o600,
      flag: 'wx',
      flush: true,
    })
    fs.renameSync(pending, this.file)
  }
  async init() {
    try {
      this.secure =
        (await this.vault.isAsyncEncryptionAvailable()) &&
        (process.platform !== 'linux' ||
          !['basic_text', 'unknown'].includes(this.vault.getSelectedStorageBackend()))
    } catch {
      this.secure = false
    }
  }
  async #key(id, encrypted) {
    if (this.ephemeral.has(id)) return this.ephemeral.get(id)
    if (!encrypted) return ''
    try {
      return (await this.vault.decryptStringAsync(Buffer.from(encrypted, 'base64'))).result
    } catch {
      throw Error('Cannot unlock the saved API key. Enter it again in Settings.')
    }
  }
  async #encrypt(id, value) {
    if (typeof value !== 'string' || value.length > 8192 || /[\r\n\0]/.test(value))
      throw Error('Invalid API key.')
    this.ephemeral.delete(id)
    const key = value.trim()
    if (!key) return null
    if (!this.secure) {
      this.ephemeral.set(id, key)
      return null
    }
    return (await this.vault.encryptStringAsync(key)).toString('base64')
  }
  async setSearch(key) {
    this.data.brave = await this.#encrypt('brave', key)
    this.save()
  }
  get searchKey() {
    return this.#key('brave', this.data.brave)
  }
  account(id) {
    if (!Object.hasOwn(providers, id)) throw Error('Unknown provider.')
    const base = providers[id],
      stored = this.data.accounts[id] || {}
    const hasKey = !!stored.secret || this.ephemeral.has(id)
    const ready =
      id === 'llama'
        ? !!this.data.gguf.length
        : base.local
          ? !!stored.enabled
          : !!(hasKey && (base.url || stored.url))
    return {
      id,
      url: stored.url || base.url,
      hasKey,
      ready,
      protocol: stored.protocol || base.protocol,
      local: base.local,
      tools: stored.tools || (['llama', 'local', 'lmstudio', 'ollama'].includes(id) ? 'prompt' : 'native'),
      stream: stored.stream !== false,
      reasoning: stored.reasoning || 'auto',
      models:
        id === 'llama'
          ? this.data.gguf
          : [...new Set([...(stored.manual || []), ...(stored.discovered || []), ...base.models])],
      manual: stored.manual || [],
      discovered: stored.discovered?.length || 0,
    }
  }
  async setAccount(id, edit) {
    const base = this.account(id)
    if (id === 'llama' && edit.url) throw Error('The built-in endpoint is managed by Orion.')
    const before = this.data.accounts[id] || {}
    const url = id === 'llama' ? '' : normalizeURL(edit.url || providers[id].url, base.local)
    if (
      !['chat', 'anthropic', 'responses'].includes(edit.protocol) ||
      !['native', 'prompt', 'chat'].includes(edit.tools) ||
      !['auto', 'standard', 'extended', 'off'].includes(edit.reasoning)
    )
      throw Error('Invalid connection settings.')
    const manual = Array.isArray(edit.manual) ? edit.manual.filter(validModel).slice(0, 1000) : []
    const changed = url !== base.url
    if (changed && base.hasKey && !edit.key && !edit.clearKey)
      throw Error('Re-enter or remove the key when changing endpoints.')
    const secret = edit.key || edit.clearKey ? await this.#encrypt(id, edit.key || '') : before.secret
    this.data.accounts[id] = {
      url,
      secret,
      protocol: id === 'llama' ? 'chat' : edit.protocol,
      tools: edit.tools,
      manual,
      discovered: changed ? [] : before.discovered || [],
      stream: edit.stream !== false,
      enabled: !!edit.enabled,
      reasoning: edit.reasoning,
    }
    this.save()
    return this.account(id)
  }
  discover(id, models) {
    this.data.accounts[id] = { ...this.data.accounts[id], discovered: models, enabled: true }
    this.save()
  }
  async config(id, online, testing = false) {
    const cfg = this.account(id)
    if (!online && !cfg.local) throw Error('Switch the sandbox to Online before connecting a cloud provider.')
    if (!cfg.ready && !(testing && cfg.local)) throw Error('Connect this provider in Settings first.')
    const key = await this.#key(id, this.data.accounts[id]?.secret)
    return { ...cfg, key }
  }
  snapshot() {
    const { accounts, brave, ...publicState } = this.data
    return {
      ...publicState,
      accounts: Object.fromEntries(catalog.map(p => [p.id, this.account(p.id)])),
      hasBrave: !!brave || this.ephemeral.has('brave'),
      secure: this.secure,
    }
  }
}
