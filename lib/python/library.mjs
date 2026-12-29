// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
import { posix as path } from 'node:path'
import { textModules } from './text.mjs'
import {
  PyError,
  error,
  bad,
  invalid,
  builtin,
  wrap,
  moduleOf,
  obj,
  truth,
  items,
  str,
  toJson,
  fromJson,
  limit,
  number,
  binary,
  isBytes,
} from './values.mjs'

function jsonDump([data], kw) {
  return JSON.stringify(toJson(data), null, kw.indent ?? undefined)
}
function parseJson(s) {
  try {
    return fromJson(JSON.parse(s))
  } catch {
    invalid('invalid JSON')
  }
}
function range(...args) {
  let [start, stop, step = 1] = args
  if (args.length === 1) {
    stop = start
    start = 0
  }
  if (![start, stop, step].every(Number.isSafeInteger) || !step)
    invalid('range requires integer bounds and a nonzero step')
  return Array.from(
    { length: limit(Math.max(0, Math.ceil((stop - start) / step))) },
    (_, i) => start + i * step,
  )
}
function fileError(e) {
  if (e instanceof PyError) throw e
  const type = {
    ENOENT: 'FileNotFoundError',
    EACCES: 'PermissionError',
    EEXIST: 'FileExistsError',
    EISDIR: 'IsADirectoryError',
  }[e.code]
  error(type || 'OSError', e.message)
}
function builtinVars(rt, stdin) {
  let lines = stdin.split('\n')
  const native = {
    str: x => (x === undefined ? '' : str(x)),
    repr: x => str(x, true),
    int: (x = 0, b = 10) => {
      const n =
        typeof x === 'boolean' ? Number(x) : typeof x === 'number' ? Math.trunc(x) : parseInt(str(x), b)
      return Number.isFinite(n) ? n : invalid('invalid integer')
    },
    float: (x = 0) => (Number.isFinite(Number(x)) ? Number(x) : invalid('invalid float')),
    bool: truth,
    bytes: x =>
      typeof x === 'number'
        ? Buffer.alloc(limit(x, 4194304))
        : Buffer.from(typeof x === 'string' ? x : items(x)),
    len: x => {
      if (typeof x === 'string' || Array.isArray(x) || isBytes(x)) return x.length
      if (x instanceof Map || x instanceof Set) return x.size
      bad('object has no length')
    },
    list: (x = []) => items(x),
    tuple: (x = []) => items(x),
    set: (x = []) => new Set(items(x)),
    range,
    enumerate: (x, start = 0) => items(x).map((v, i) => [i + number(start), v]),
    zip: (...args) => {
      const arrays = args.map(items)
      return args.length ? range(Math.min(...arrays.map(a => a.length))).map(i => arrays.map(a => a[i])) : []
    },
    reversed: x => items(x).reverse(),
    all: x => items(x).every(truth),
    any: x => items(x).some(truth),
    sum: (x, start = 0) => items(x).reduce((a, b) => binary(a, '+', b), start),
    abs: x => Math.abs(number(x)),
    round: (x, d = 0) => Number(number(x).toFixed(Math.min(20, Math.max(0, number(d))))),
    min: (...args) =>
      (args.length === 1 ? items(args[0]) : args).reduce((a, b) => (binary(a, '<', b) ? a : b)),
    max: (...args) =>
      (args.length === 1 ? items(args[0]) : args).reduce((a, b) => (binary(a, '>', b) ? a : b)),
    pow: (a, b) => number(a) ** number(b),
    divmod: (a, b) => [binary(a, '//', b), binary(a, '%', b)],
    hex: x => '0x' + number(x).toString(16),
    bin: x => '0b' + number(x).toString(2),
    chr: n => String.fromCodePoint(number(n)),
    ord: c => str(c).codePointAt(0),
    map: async (fn, seq) => {
      const a = []
      for (const item of items(seq)) a.push(await rt.invoke(fn, [item]))
      return a
    },
    filter: async (fn, seq) => {
      const a = []
      for (const item of items(seq)) if (truth(fn ? await rt.invoke(fn, [item]) : item)) a.push(item)
      return a
    },
    type: x => obj('type', { __name__: typeName(x) }),
    isinstance: (x, cls) => (Array.isArray(cls) ? cls : [cls]).some(c => c?.name === typeName(x)),
    input: (prompt = '') => {
      rt.write(str(prompt))
      if (!lines.length) error('EOFError', 'no more input')
      return lines.shift()
    },
  }
  function typeName(x) {
    return x === null
      ? 'NoneType'
      : typeof x === 'string'
        ? 'str'
        : typeof x === 'number'
          ? Number.isInteger(x)
            ? 'int'
            : 'float'
          : typeof x === 'boolean'
            ? 'bool'
            : Array.isArray(x)
              ? 'list'
              : x instanceof Map
                ? 'dict'
                : x instanceof Set
                  ? 'set'
                  : isBytes(x)
                    ? 'bytes'
                    : x?.name || 'object'
  }
  const builtins = Object.fromEntries(Object.entries(native).map(([k, fn]) => [k, wrap(k, fn)]))
  builtins.print = builtin('print', async (a, kw) => {
    const out = a.map(x => str(x)).join(str(kw.sep ?? ' ')) + str(kw.end ?? '\n')
    if (kw.file?.writeText) await kw.file.writeText(out)
    else rt.write(out)
  })
  builtins.dict = builtin(
    'dict',
    ([data], kw) =>
      new Map([...(data instanceof Map ? data : data ? items(data) : []), ...Object.entries(kw)]),
  )
  builtins.sorted = builtin('sorted', async ([seq], kw) => {
    const pairs = []
    for (const value of items(seq)) pairs.push([kw.key ? await rt.invoke(kw.key, [value]) : value, value])
    pairs.sort(([a], [b]) => (a === b ? 0 : binary(a, '<', b) ? -1 : 1))
    if (kw.reverse) pairs.reverse()
    return pairs.map(p => p[1])
  })
  for (const name of [
    'Exception',
    'ValueError',
    'TypeError',
    'OSError',
    'FileNotFoundError',
    'FileExistsError',
    'PermissionError',
    'RuntimeError',
    'IndexError',
    'KeyError',
    'AttributeError',
    'NameError',
    'ImportError',
    'AssertionError',
    'ZeroDivisionError',
    'IsADirectoryError',
    'EOFError',
  ])
    builtins[name] = wrap(name, (msg = '') => new PyError(name, str(msg)))
  return builtins
}

export function library(rt, opts) {
  const { fs, service } = opts
  let cwd = opts.cwd
  const builtins = builtinVars(rt, opts.stdin)
  const modules = new Map()
  const mod = (name, content) => {
    const m = moduleOf(name, content)
    modules.set(name, m)
    return m
  }
  const resolve = p => {
    const raw = str(p),
      abs = path.resolve(cwd, raw)
    if (
      !/^\/work\/[1-9]\d*(?:\/|$)/.test(abs) ||
      /[\\:\0]/.test(raw) ||
      !opts.mounts.some(m => abs === m || abs.startsWith(m + '/'))
    )
      error('PermissionError', 'path is outside the project')
    return abs
  }
  async function io(method, p, ...args) {
    try {
      return await fs[method](resolve(p), ...args)
    } catch (e) {
      fileError(e)
    }
  }
  const open = builtin('open', async ([p, mode], kw) => {
    mode = str(mode || kw.mode || 'r')
    if (!/^[rwax][bt+]{0,2}$/.test(mode)) invalid('unsupported file mode')
    const file = resolve(p),
      exists = await io('exists', file),
      bytes = mode.includes('b')
    if (mode.startsWith('x') && exists) error('FileExistsError', 'file exists')
    if (mode.startsWith('r') && !exists) error('FileNotFoundError', file)
    const read = mode.includes('r') || mode.includes('+'),
      write = /[wax+]/.test(mode)
    if (!exists || /^[wx]/.test(mode)) await io('writeFile', file, '')
    let value = bytes ? Buffer.from(await io('readFileBuffer', file)) : await io('readFile', file)
    let pos = mode.startsWith('a') ? value.length : 0,
      closed = false
    const check = () => {
      if (closed) invalid('file is closed')
    }
    const close = () => {
      closed = true
      handle.attrs.set('closed', true)
    }
    const readText = (n = -1) => {
      check()
      if (!read) error('OSError', 'not readable')
      const result = value.slice(pos, n < 0 ? undefined : pos + limit(n, 4194304))
      pos += result.length
      return result
    }
    const lines = () => str(readText()).match(/[^\n]*\n|[^\n]+$/g) || []
    const writeText = async text => {
      check()
      if (!write) error('OSError', 'not writable')
      if (bytes ? !isBytes(text) : typeof text !== 'string') bad('wrong data type for file mode')
      if (mode.startsWith('a')) pos = value.length
      limit(pos + text.length, 4194304)
      const parts = [value.slice(0, pos), text, value.slice(pos + text.length)]
      value = bytes ? Buffer.concat(parts) : parts.join('')
      pos += text.length
      await io('writeFile', file, value)
      return text.length
    }
    const handle = moduleOf('file', {
      read: readText,
      readlines: lines,
      readline: () => {
        const end = value.indexOf('\n', pos)
        return readText(end === -1 ? -1 : end - pos + 1)
      },
      write: writeText,
      writelines: async lines => {
        for (const s of items(lines)) await writeText(s)
      },
      tell: () => pos,
      flush: check,
      seek: n => {
        check()
        pos = limit(n, value.length)
        return pos
      },
      close,
      closed: false,
      name: file,
      mode,
    })
    Object.assign(handle, { closeFile: close, readText, writeText, lines })
    return handle
  })
  builtins.open = open
  const isKind = async (p, kind) => (await io('exists', p)) && (await io('stat', p))[kind]
  const pathMod = mod('os.path', {
    join: (...parts) => path.join(...parts.map(x => str(x))),
    dirname: p => path.dirname(str(p)),
    basename: p => path.basename(str(p)),
    exists: p => io('exists', p),
    isdir: p => isKind(p, 'isDirectory'),
    isfile: p => isKind(p, 'isFile'),
    abspath: resolve,
    realpath: resolve,
    relpath: (p, base = '.') => path.relative(resolve(base), resolve(p)) || '.',
    splitext: p => {
      const s = str(p),
        ext = path.extname(s)
      return [s.slice(0, s.length - ext.length), ext]
    },
    getsize: async p => (await io('stat', p)).size,
  })
  const move = async (a, b) => io('mv', a, resolve(b))
  const remove = async p => io('rm', p)
  const mkdir = builtin('mkdir', ([p], kw) => io('mkdir', p, { recursive: !!(kw.parents || kw.exist_ok) }))
  mod('os', {
    path: pathMod,
    sep: '/',
    name: 'posix',
    environ: new Map(),
    getenv: (_, fallback = null) => fallback,
    getcwd: () => cwd,
    walk: p => walk(str(p)),
    chdir: async p => {
      if (!(await isKind(p, 'isDirectory'))) error('FileNotFoundError', str(p))
      cwd = resolve(p)
    },
    listdir: (p = '.') => io('readdir', p),
    mkdir,
    makedirs: p => io('mkdir', p, { recursive: true }),
    rmdir: remove,
    remove,
    unlink: remove,
    rename: move,
    replace: move,
    cpu_count: async () => Number(await service('system', { name: 'nproc' })),
  })
  mod('shutil', {
    copy: async (a, b) => {
      await io('cp', a, resolve(b))
      return str(b)
    },
    copyfile: (a, b) => io('cp', a, resolve(b)),
    move,
  })
  function pathObj(...parts) {
    const p = path.join(...parts.map(x => str(x))) || '.'
    const suffix = path.extname(p)
    const child = other => pathObj(p, other)
    const v = moduleOf('Path', {
      name: path.basename(p),
      suffix,
      stem: path.basename(p, suffix),
      parts: path.isAbsolute(p) ? ['/', ...p.split('/').filter(Boolean)] : p.split('/'),
      joinpath: (...more) => pathObj(p, ...more),
      is_absolute: () => path.isAbsolute(p),
      with_name: n => pathObj(path.dirname(p), str(n)),
      relative_to: base => {
        const rel = path.relative(resolve(base), resolve(p))
        if (rel === '..' || rel.startsWith('../')) invalid('not a subpath of ' + str(base))
        return pathObj(rel || '.')
      },
      as_posix: () => p,
      exists: () => io('exists', p),
      is_file: () => isKind(p, 'isFile'),
      is_dir: () => isKind(p, 'isDirectory'),
      resolve: () => pathObj(resolve(p)),
      absolute: () => pathObj(resolve(p)),
      with_suffix: ext => pathObj(p.slice(0, p.length - suffix.length) + str(ext)),
      open: builtin('open', (args, kw) => open.fn([p, ...args], kw)),
      read_text: () => io('readFile', p),
      read_bytes: () => io('readFileBuffer', p),
      write_text: async text => {
        const value = str(text)
        await io('writeFile', p, value)
        return value.length
      },
      write_bytes: async data => {
        if (!isBytes(data)) bad('expected bytes')
        await io('writeFile', p, data)
        return data.length
      },
      unlink: builtin('unlink', async (_, kw) => {
        if (kw.missing_ok && !(await io('exists', p))) return
        await remove(p)
      }),
      mkdir: builtin('mkdir', (args, kw) => mkdir.fn([p], kw)),
      rmdir: () => remove(p),
      touch: async () => {
        if (!(await io('exists', p))) await io('writeFile', p, '')
      },
      rename: async q => {
        await move(p, q)
        return pathObj(q)
      },
      iterdir: async () => (await io('readdir', p)).map(child),
      glob: async pat => (await glob(path.join(p, str(pat)))).map(x => pathObj(x)),
      rglob: async pat => (await glob(path.join(p, '**', str(pat)))).map(x => pathObj(x)),
      stat: async () => {
        const s = await io('stat', p)
        return obj('stat_result', {
          st_size: s.size,
          st_mode: s.mode,
          st_mtime: new Date(s.mtime).getTime() / 1000,
        })
      },
    })
    v.path = p
    v.child = child
    v.pathParent = () => pathObj(path.dirname(p))
    return v
  }
  // Directory discovery goes through the same broker as open(). Never
  // descend through links, even if a script asks os.walk to follow them.
  async function walk(root) {
    const queue = [root],
      rows = []
    let count = 0
    while (queue.length) {
      rt.tick()
      const dir = queue.pop()
      const names = await io('readdirWithFileTypes', dir)
      const dirs = [],
        files = []
      for (const entry of names) {
        if (++count > 16000) error('OSError', 'Directory traversal limit reached.')
        if (entry.isSymbolicLink) continue
        if (entry.isDirectory) dirs.push(entry.name)
        else if (entry.isFile) files.push(entry.name)
      }
      rows.push([dir, dirs, files])
      for (const child of dirs.slice().reverse()) queue.push(path.join(dir, child))
    }
    return rows
  }
  async function glob(pattern) {
    const raw = str(pattern).replace(/^\.\//, '')
    const deep = raw.startsWith('**/') || raw.includes('/**/')
    const base = path.dirname(deep ? raw.replace(/(^|\/)\*\*\//, '$1') : raw)
    const text = path.basename(raw)
    if (/[*?]/.test(base)) invalid('Use a single filename pattern or **/pattern.')
    const rows = deep ? await walk(base) : [[base, [], await io('readdir', base)]]
    const result = []
    for (const [dir, folders, files] of rows)
      for (const name of [...folders, ...files]) {
        rt.tick()
        if (path.matchesGlob(name, text) || (name.startsWith('.') && text === '*'))
          result.push(path.join(dir, name))
      }
    return result
  }
  mod('glob', { glob })
  mod('fnmatch', { fnmatch: (s, pattern) => path.matchesGlob(str(s), str(pattern)) })
  textModules(mod, rt)
  const pathFactory = wrap('Path', pathObj)
  pathFactory.attrs = new Map([
    ['cwd', wrap('cwd', () => pathObj(cwd))],
    ['home', wrap('home', () => pathObj('/work/1'))],
  ])
  mod('pathlib', { Path: pathFactory })
  mod('json', {
    loads: parseJson,
    dumps: builtin('dumps', jsonDump),
    load: f => parseJson(f.readText()),
    dump: builtin('dump', async ([data, f], kw) => {
      await f.writeText(jsonDump([data], kw))
    }),
  })
  mod('sys', {
    argv: opts.argv,
    version: 'Orion Python 1.0 (portable subset)',
    platform: 'orion',
    path: [cwd],
    stdout: moduleOf('stdout', { write: s => rt.write(str(s)) }),
  })
  mod('__future__', {})
  mod('platform', {
    system: () => service('system', { name: 'uname', flags: '' }),
    machine: () => service('system', { name: 'arch' }),
    platform: () => service('system', { name: 'uname', flags: '-a' }),
    python_version: () => 'Orion 1.0',
  })
  const math = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI }
  for (const name of [
    'ceil',
    'floor',
    'trunc',
    'sqrt',
    'sin',
    'cos',
    'tan',
    'asin',
    'acos',
    'atan',
    'log',
    'log10',
    'log2',
    'exp',
    'pow',
    'hypot',
  ])
    math[name] = (...a) => Math[name](...a.map(number))
  math.factorial = n => range(1, limit(n, 170) + 1).reduce((a, b) => a * b, 1)
  mod('math', math)
  mod('statistics', { mean: a => items(a).reduce((a, b) => number(a) + number(b), 0) / items(a).length })
  mod('random', {
    random: () => Math.random(),
    randint: (a, b) => Math.floor(Math.random() * (number(b) - number(a) + 1)) + a,
    choice: a => items(a)[Math.floor(Math.random() * a.length)],
  })
  const now = () => new Date()
  mod('time', {
    time: () => Date.now() / 1000,
    ctime: () => now().toString(),
    sleep: async s => {
      await new Promise(r => setTimeout(r, limit(Math.round(number(s) * 1000), 30000)))
    },
  })
  const dateValue = (only = false) => {
    const date = now(),
      pad = n => String(n).padStart(2, '0')
    const tokens = {
      '%Y': date.getFullYear(),
      '%m': pad(date.getMonth() + 1),
      '%d': pad(date.getDate()),
      '%H': pad(date.getHours()),
      '%M': pad(date.getMinutes()),
      '%S': pad(date.getSeconds()),
    }
    const format = s => str(s).replace(/%[YmdHMS]/g, t => tokens[t])
    const iso = format(only ? '%Y-%m-%d' : '%Y-%m-%dT%H:%M:%S')
    return {
      ...moduleOf('datetime', {
        isoformat: () => iso,
        strftime: format,
        year: date.getFullYear(),
        month: date.getMonth() + 1,
        day: date.getDate(),
      }),
      display: iso,
    }
  }
  mod('datetime', {
    datetime: moduleOf('datetime', { now: () => dateValue(), today: () => dateValue() }),
    date: moduleOf('date', { today: () => dateValue(true) }),
  })
  function request(method) {
    return builtin(method, async ([url], kw) => {
      const headers = kw.headers ? toJson(kw.headers) : {}
      let body
      if (kw.json !== undefined) {
        body = JSON.stringify(toJson(kw.json))
        headers['content-type'] = 'application/json'
      } else if (kw.data !== undefined) body = str(kw.data)
      const result = await service('http', { url: str(url), method, headers, body })
      const text = Buffer.from(result.body).toString()
      const r = moduleOf('response', {
        status_code: result.status,
        status: result.status,
        ok: result.status < 400,
        text,
        content: result.body,
        headers: fromJson(result.headers),
        json: () => parseJson(text),
        read: () => result.body,
        close: () => {},
      })
      r.closeFile = () => {}
      return r
    })
  }
  mod('requests', {
    get: request('GET'),
    post: request('POST'),
    put: request('PUT'),
    patch: request('PATCH'),
    delete: request('DELETE'),
    head: request('HEAD'),
  })
  mod('urllib', { request: mod('urllib.request', { urlopen: request('GET') }) })
  const load = async name => {
    const id = name.replaceAll('.', '/')
    const roots = new Set([path.dirname(opts.file), cwd])
    for (const r of [cwd, path.dirname(opts.file)]) {
      let p = r
      while (p.startsWith('/work/')) {
        roots.add(p + '/.orion/python')
        p = path.dirname(p)
      }
    }
    for (const dir of roots)
      for (const suffix of ['.py', '/__init__.py']) {
        const p = path.resolve(cwd, dir, id + suffix)
        if (await io('exists', p)) return { path: p, source: await io('readFile', p) }
      }
    error(
      'ImportError',
      name + ' is not available. Only project modules and Orion’s built-ins can be imported.',
    )
  }
  return { builtins, modules, load }
}
