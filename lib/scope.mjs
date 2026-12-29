// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { ReadWriteFs } from 'just-bash'

export const fileLimit = 4 * 1024 * 1024
const fail = (why, code = 'EACCES') => {
  throw Object.assign(new Error(why), { code })
}
const canonical = p => fs.realpathSync.native(p)
const same = (a, b) => path.relative(a, b) === ''
function inside(parent, child) {
  const rel = path.relative(parent, child)
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
}
const identity = stat => `${stat.dev}-${stat.ino}`

/** Paths only enter here via the OS directory picker, never from model output. */
export function pickRoot(folder, protectedPaths = []) {
  const dir = canonical(folder)
  if (same(dir, path.parse(dir).root)) fail('Choose a folder below the drive root.')
  const stat = fs.lstatSync(dir, { bigint: true })
  if (!stat.isDirectory() || stat.isSymbolicLink()) fail('Select a regular folder.')
  for (const p of protectedPaths) {
    if (!p) continue
    const reserved = fs.existsSync(p) ? canonical(p) : path.resolve(p)
    if (inside(dir, reserved) || inside(reserved, dir))
      fail('Pick a folder separate from Orion’s application and private data.')
  }
  return { dir, name: path.basename(dir), identity: identity(stat) }
}

export function validateRoots(roots) {
  if (!Array.isArray(roots) || !roots.length || roots.length > 64) fail('Choose 1 to 64 project folders.')
  for (const [i, r] of roots.entries()) {
    if (roots.slice(0, i).some(other => inside(other.dir, r.dir) || inside(r.dir, other.dir)))
      fail('One folder already includes the other. Choose separate folders.')
    checkRoot(r)
  }
}

function checkRoot(r) {
  const stat = fs.lstatSync(r.dir, { bigint: true })
  if (
    stat.isSymbolicLink() ||
    !stat.isDirectory() ||
    identity(stat) !== r.identity ||
    !same(canonical(r.dir), r.dir)
  )
    fail('The selected folder has moved or changed. Re-select it in project settings.')
}

const reserved = /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[0-9¹²³]|LPT[0-9¹²³])(?:\s*\..*)?$/iu
export function cleanPath(input, allowRoot = false) {
  if (
    typeof input !== 'string' ||
    input.length > 4096 ||
    /[\\:\0-\x1f\x7f]/.test(input) ||
    input.startsWith('/')
  )
    fail('Use a relative path inside the selected folder with forward slashes.')
  const parts = input.split('/').filter(p => p && p !== '.')
  if (!parts.length && !allowRoot) fail('This operation requires a file path.')
  for (const part of parts) {
    if (
      part === '..' ||
      part.length > 255 ||
      /[. ]$/.test(part) ||
      reserved.test(part) ||
      /[<>"|?*]/.test(part)
    )
      fail('Invalid or unsafe path component.')
  }
  return parts.join('/')
}

const readOps = new Set([
  'readFile',
  'readFileBuffer',
  'readFileBytes',
  'exists',
  'stat',
  'lstat',
  'realpath',
  'readdir',
  'readdirWithFileTypes',
])
const mutations = new Set([
  'writeFile',
  'appendFile',
  'createExclusive',
  'mkdir',
  'rm',
  'cp',
  'mv',
  'chmod',
  'utimes',
])
export const digest = data => createHash('sha256').update(data).digest('hex')

/**
 * Sole disk broker for both tools and the isolated terminal. Mounts are numeric
 * capabilities. A worker never receives a native path or the user's environment.
 * Refuse links, special files, new mount points and changed root identities.
 * ReadWriteFs adds canonical containment checks and atomic write replacement.
 */
class Folder {
  constructor(root) {
    this.root = root
    checkRoot(root)
    this.fs = new ReadWriteFs({
      root: root.dir,
      allowSymlinks: false,
      maxFileReadSize: fileLimit,
      maxCopySize: fileLimit,
    })
  }
  inspect(relative, mutating) {
    checkRoot(this.root)
    if (!relative && mutating) fail('Project roots cannot be changed.')
    let full = this.root.dir
    let stat
    for (const part of relative.split('/').filter(Boolean)) {
      full = path.join(full, part)
      if (!inside(this.root.dir, full)) fail('Outside the project.')
      stat = fs.lstatSync(full, { bigint: true, throwIfNoEntry: false })
      if (!stat) break
      if (
        stat.isSymbolicLink() ||
        (!stat.isDirectory() && !stat.isFile()) ||
        (stat.isFile() && stat.nlink !== 1n) ||
        !this.root.identity.startsWith(String(stat.dev) + '-')
      )
        fail('Links, mount points and special files are blocked.')
      const actual = canonical(full)
      if (!inside(this.root.dir, actual) || !same(actual, full)) fail('Path redirection is blocked.')
    }
    return stat
  }
  async request(method, values) {
    if (!readOps.has(method) && !mutations.has(method)) fail('This filesystem operation is blocked.')
    if (!Array.isArray(values) || typeof values[0] !== 'string') fail('Invalid filesystem request.')
    const args = values.slice()
    const virtual = name => cleanPath(name.replace(/^\/(?!\/)/, ''), true)
    const rel = virtual(args[0])
    const src = this.inspect(rel, mutations.has(method))
    args[0] = '/' + rel
    if (method === 'mv' || method === 'cp') {
      const dst = virtual(args[1])
      const target = this.inspect(dst, true)
      if (src?.isDirectory() || target?.isDirectory()) fail('Copy and move individual files only.')
      args[1] = '/' + dst
    }
    if (method === 'rm' && src?.isDirectory()) {
      // Never delegate recursive tree deletion or permit mutation of a mount.
      if (fs.readdirSync(path.join(this.root.dir, rel)).length)
        fail('Only empty folders can be removed.', 'ENOTEMPTY')
      args[1] = { recursive: false }
    }
    if (method === 'chmod' || method === 'utimes') {
      if (!src?.isFile()) fail('Only regular files can be modified.')
      if (method === 'chmod') args[1] = Number(args[1]) & 0o777
    }
    if (method === 'createExclusive')
      args[1] = { mode: Number(args[1]?.mode) & 0o777, directory: Boolean(args[1]?.directory) }
    if (method === 'writeFile' || method === 'appendFile') {
      if (typeof args[1] !== 'string' && !(args[1] instanceof Uint8Array)) fail('Expected file content.')
      if (Buffer.byteLength(args[1]) + (method === 'appendFile' && src ? Number(src.size) : 0) > fileLimit)
        fail('This file exceeds the 4 MiB write limit.', 'EFBIG')
    }
    if (method === 'realpath') {
      if (rel && !src) fail('File not found.', 'ENOENT')
      return '/' + rel
    }
    const result = await this.fs[method](...args)
    // Windows does not expose POSIX directory search bits to Emscripten.
    if (process.platform === 'win32' && ['stat', 'lstat'].includes(method) && result.isDirectory)
      return { ...result, mode: result.mode | 0o111 }
    return result
  }
}

export class Project {
  #folders
  #queue = Promise.resolve()
  constructor(roots) {
    validateRoots(roots)
    this.roots = roots
    this.#folders = roots.map(root => new Folder(root))
  }
  #folder(number) {
    if (!Number.isSafeInteger(number) || number < 1 || number > this.#folders.length)
      fail('Unknown project folder.')
    return this.#folders[number - 1]
  }
  #serialize(fn) {
    const result = this.#queue.then(fn)
    this.#queue = result.catch(() => {})
    return result
  }
  request(number, method, args, signal) {
    return this.#serialize(async () => {
      signal?.throwIfAborted()
      const f = this.#folder(number)
      try {
        return await f.request(method, args)
      } catch (e) {
        if (method === 'exists') return false
        throw Object.assign(new Error(e.message.replaceAll(f.root.dir, '/work/' + number)), { code: e.code })
      }
    })
  }
  async list(folder = 1, subdir = '.') {
    const items = await this.request(folder, 'readdirWithFileTypes', [cleanPath(subdir, true)])
    return items
      .sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name))
      .map(item => ({
        name: item.name,
        directory: item.isDirectory,
        blocked: item.isSymbolicLink || !(item.isFile || item.isDirectory),
      }))
  }
  async read(folder, filename) {
    const data = await this.request(folder, 'readFileBuffer', [cleanPath(filename)])
    return decode(data)
  }
  change(folder, filename, action, args, signal) {
    const rel = cleanPath(filename)
    return this.#serialize(async () => {
      signal?.throwIfAborted()
      const f = this.#folder(folder)
      const io = (method, ...more) => f.request(method, [rel, ...more])
      if (action === 'make_directory') {
        await io('mkdir', { recursive: true })
        return 'Created folder ' + rel
      }
      const exists = await io('exists')
      if (exists && !(await io('stat')).isFile) fail('Expected a regular file.')
      if (action === 'delete_file') {
        if (!exists) fail('File does not exist.')
        await io('rm')
        return 'Deleted ' + rel
      }
      if (!exists && !['create_file', 'write_file', 'append_file'].includes(action))
        fail('Read an existing file before editing it.')
      if (exists && action === 'create_file') fail('File already exists. Use an edit operation.')
      if (typeof args.content !== 'string') fail('Content must be text.')
      if (Buffer.byteLength(args.content) > fileLimit) fail('Content exceeds 4 MiB.')
      const before = exists ? decode(await io('readFileBuffer')) : { text: '', hash: null }
      if (args.hash !== undefined && args.hash !== before.hash)
        fail('The file changed on disk. Read it again before saving.')
      let text = args.content
      switch (action) {
        case 'append_file':
          text = before.text + text
          break
        case 'edit_lines':
          text = editLines(before.text, args.start, args.end, text)
          break
        case 'replace_text': {
          if (typeof args.find !== 'string' || !args.find.length) fail('Supply non-empty text to replace.')
          const pos = before.text.indexOf(args.find)
          if (pos < 0 || before.text.indexOf(args.find, pos + 1) !== -1)
            fail('Expected exactly one match. Include more context or edit a line range.')
          text = before.text.slice(0, pos) + text + before.text.slice(pos + args.find.length)
          break
        }
        case 'create_file':
        case 'write_file':
          break
        default:
          fail('Unknown edit.')
      }
      if (Buffer.byteLength(text) > fileLimit) fail('Result exceeds 4 MiB.')
      signal?.throwIfAborted()
      if (!exists && rel.includes('/'))
        await f.request('mkdir', [path.posix.dirname(rel), { recursive: true }])
      if (!exists) await io('createExclusive', { mode: 0o644 })
      try {
        await io('writeFile', text)
      } catch (err) {
        if (!exists) await io('rm').catch(() => {})
        throw err
      }
      return { path: rel, bytes: Buffer.byteLength(text), hash: digest(text) }
    })
  }
}

function decode(data) {
  if (data.includes(0)) fail('Binary files cannot be opened as text.')
  try {
    return {
      text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data),
      hash: digest(data),
    }
  } catch {
    fail('Expected a UTF-8 text file.')
  }
}

export function editLines(text, start, end, replacement) {
  const ranges = Array.from(text.matchAll(/[^\n]*\n|[^\n]+$/g))
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 1 ||
    end < start ||
    end > ranges.length
  )
    fail('Select an existing inclusive range of 1-based lines.')
  const first = ranges[start - 1]
  const last = ranges[end - 1]
  const newline =
    first[0].endsWith('\r\n') || (!first[0].includes('\n') && text.includes('\r\n')) ? '\r\n' : '\n'
  let insert = replacement.replace(/\r?\n/g, newline)
  if (insert && !insert.endsWith('\n') && last[0].endsWith('\n')) insert += newline
  return text.slice(0, first.index) + insert + text.slice(last.index + last[0].length)
}
