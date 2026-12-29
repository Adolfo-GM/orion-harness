// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
export class PyError extends Error {
  constructor(type, message) {
    super(String(message))
    this.type = type
  }
}
export function error(type, message) {
  throw new PyError(type, message)
}
export const bad = message => error('TypeError', message)
export const invalid = message => error('ValueError', message)
export const builtin = (name, fn) => ({ tag: 'func', name, fn })
export const obj = (name, members = {}) => ({ tag: 'object', name, attrs: new Map(Object.entries(members)) })
export const wrap = (name, fn) => builtin(name, args => fn(...args))
export function moduleOf(name, items) {
  const m = obj(name)
  for (const [k, v] of Object.entries(items)) m.attrs.set(k, typeof v === 'function' ? wrap(k, v) : v)
  return m
}
export const isBytes = v => v instanceof Uint8Array
export function truth(value) {
  if (Array.isArray(value) || isBytes(value)) return value.length !== 0
  if (value instanceof Set || value instanceof Map) return value.size !== 0
  return !!value
}
export function limit(n, cap = 100000) {
  if (!Number.isSafeInteger(n) || n < 0 || n > cap) error('MemoryError', 'value exceeds runtime limits')
  return n
}
export function items(value) {
  if (value instanceof Map) return [...value.keys()]
  if (value instanceof Set) return [...value]
  if (Array.isArray(value) || typeof value === 'string' || isBytes(value)) {
    limit(value.length, 1000000)
    return [...value]
  }
  if (value?.lines) return value.lines()
  return bad('object is not iterable')
}
export function str(value, repr = false, depth = 0) {
  if (depth > 10) return '...'
  const show = v => str(v, true, depth + 1)
  if (value === null || value === undefined) return 'None'
  if (typeof value === 'string')
    return repr
      ? "'" + value.replaceAll('\\', '\\\\').replaceAll("'", "\\'").replaceAll('\n', '\\n') + "'"
      : value
  if (typeof value === 'boolean') return value ? 'True' : 'False'
  if (typeof value === 'number') return String(value)
  if (isBytes(value)) return 'b' + show(Buffer.from(value).toString())
  if (value instanceof PyError) return value.message
  if (value?.path !== undefined) return value.path
  if (typeof value?.display === 'string') return value.display
  if (value instanceof Set || Array.isArray(value) || value instanceof Map) {
    const parts = []
    let size = 0
    for (const item of value) {
      const part = value instanceof Map ? show(item[0]) + ': ' + show(item[1]) : show(item)
      if ((size += part.length) > 1048576) error('MemoryError', 'representation too large')
      parts.push(part)
    }
    return Array.isArray(value) ? '[' + parts.join(', ') + ']' : '{' + parts.join(', ') + '}'
  }
  return '<' + (value?.name || 'object') + '>'
}
export function fromJson(v) {
  if (Array.isArray(v)) return v.map(fromJson)
  if (v !== null && typeof v === 'object') return new Map(Object.entries(v).map(([k, x]) => [k, fromJson(x)]))
  return v
}
export function toJson(v, depth = 0) {
  if (depth > 32) invalid('JSON nesting too deep')
  if (v instanceof Map) return Object.fromEntries([...v].map(([k, x]) => [str(k), toJson(x, depth + 1)]))
  if (Array.isArray(v) || v instanceof Set) return [...v].map(x => toJson(x, depth + 1))
  if (v !== null && typeof v === 'object') bad('object is not JSON serializable')
  return v
}
export const number = v =>
  typeof v === 'number' || typeof v === 'boolean' ? Number(v) : bad('expected number')
export function index(v, n) {
  if (!Number.isInteger(n)) bad('expected integer index')
  if (n < 0) n += v.length
  if (n < 0 || n >= v.length) error('IndexError', 'index out of range')
  return n
}
export function get(v, k) {
  if (v instanceof Map) {
    if (!v.has(k)) error('KeyError', str(k))
    return v.get(k)
  }
  if (Array.isArray(v) || typeof v === 'string' || isBytes(v)) return v[index(v, k)]
  return bad('value cannot be indexed')
}
export function equal(a, b, depth = 0) {
  if (a === b) return true
  if (depth > 20) return false
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => equal(v, b[i], depth + 1))
  if (a instanceof Map && b instanceof Map)
    return a.size === b.size && [...a].every(([k, v]) => b.has(k) && equal(b.get(k), v, depth + 1))
  if (a?.path && b?.path) return a.path === b.path
  return false
}
export function binary(a, op, b) {
  if (op === 'is') return a === b
  if (op === 'is not') return a !== b
  if (op === '==') return equal(a, b)
  if (op === '!=') return !equal(a, b)
  if (op === 'in' || op === 'not in') {
    const match =
      b instanceof Set || b instanceof Map
        ? b.has(a)
        : typeof b === 'string'
          ? b.includes(str(a))
          : items(b).some(x => equal(x, a))
    return op === 'in' ? match : !match
  }
  if (op === '<' || op === '>' || op === '<=' || op === '>=') {
    if (typeof a !== 'string' || typeof b !== 'string') {
      a = number(a)
      b = number(b)
    }
    return op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b
  }
  if (op === '/' && a?.child) return a.child(str(b))
  if (op === '+' && typeof a === 'string' && typeof b === 'string') {
    limit(a.length + b.length, 4194304)
    return a + b
  }
  if (op === '+' && Array.isArray(a) && Array.isArray(b)) {
    limit(a.length + b.length)
    return [...a, ...b]
  }
  if (op === '*' && (typeof b === 'string' || Array.isArray(b)) && Number.isInteger(a))
    return binary(b, op, a)
  if (op === '*' && (typeof a === 'string' || Array.isArray(a)) && Number.isInteger(b)) {
    b = Math.max(0, b)
    limit(a.length * b, typeof a === 'string' ? 4194304 : 100000)
    return typeof a === 'string'
      ? a.repeat(b)
      : Array.from({ length: a.length * b }, (_, i) => a[i % a.length])
  }
  if (op === '|' && a instanceof Map && b instanceof Map) return new Map([...a, ...b])
  a = number(a)
  b = number(b)
  if (['/', '//', '%'].includes(op) && b === 0) error('ZeroDivisionError', 'division by zero')
  switch (op) {
    case '+':
      return a + b
    case '-':
      return a - b
    case '*':
      return a * b
    case '**':
      return a ** b
    case '/':
      return a / b
    case '//':
      return Math.floor(a / b)
    case '%':
      return ((a % b) + b) % b
    case '&':
      return a & b
    case '|':
      return a | b
    case '^':
      return a ^ b
    case '<<':
      return a << b
    case '>>':
      return a >> b
    default:
      return bad('unsupported operator ' + op)
  }
}
export function attribute(v, name) {
  if (name === 'parent' && typeof v?.pathParent === 'function') return v.pathParent()
  if (v?.attrs instanceof Map && v.attrs.has(name)) return v.attrs.get(name)
  if (v?.methods instanceof Map && v.methods.has(name)) {
    const method = v.methods.get(name)
    if (method?.tag === 'func') return builtin(name, (args, kw) => method.fn([v, ...args], kw))
    return method
  }
  let functions
  if (Array.isArray(v))
    functions = {
      append: x => {
        limit(v.length + 1)
        v.push(x)
      },
      extend: x => {
        const data = items(x)
        limit(v.length + data.length)
        for (const i of data) v.push(i)
      },
      insert: (i, x) => {
        limit(v.length + 1)
        v.splice(number(i), 0, x)
      },
      pop: (i = -1) => v.splice(index(v, i), 1)[0],
      index: x => {
        const i = v.findIndex(z => equal(z, x))
        if (i < 0) invalid('value not found')
        return i
      },
      count: x => v.filter(y => equal(x, y)).length,
      clear: () => {
        v.length = 0
      },
      copy: () => v.slice(),
      remove: x => {
        const i = v.findIndex(z => equal(z, x))
        if (i < 0) invalid('value not found')
        v.splice(i, 1)
      },
      sort: () => {
        v.sort((a, b) => (binary(a, '<', b) ? -1 : equal(a, b) ? 0 : 1))
      },
      reverse: () => {
        v.reverse()
      },
    }
  else if (v instanceof Map)
    functions = {
      keys: () => [...v.keys()],
      values: () => [...v.values()],
      entries: () => [...v],
      items: () => [...v],
      clear: () => v.clear(),
      get: (k, d = null) => (v.has(k) ? v.get(k) : d),
      copy: () => new Map(v),
      update: x => {
        for (const [k, item] of x instanceof Map ? x : items(x)) v.set(k, item)
      },
      pop: (k, d) => {
        const x = v.has(k) ? v.get(k) : d
        v.delete(k)
        return x
      },
      setdefault: (k, d = null) => {
        if (!v.has(k)) v.set(k, d)
        return v.get(k)
      },
    }
  else if (v instanceof Set)
    functions = {
      add: k => {
        v.add(k)
      },
      remove: k => {
        if (!v.delete(k)) error('KeyError', str(k))
      },
      discard: k => {
        v.delete(k)
      },
      clear: () => v.clear(),
      copy: () => new Set(v),
    }
  else if (isBytes(v))
    functions = { decode: () => Buffer.from(v).toString(), hex: () => Buffer.from(v).toString('hex') }
  else if (typeof v === 'string') {
    function strip(chars, left = true, right = true) {
      if (chars === undefined || chars === null)
        return left && right ? v.trim() : left ? v.trimStart() : v.trimEnd()
      const s = new Set(items(chars))
      let a = 0,
        b = v.length
      if (left) while (s.has(v[a])) a++
      if (right) while (s.has(v[b - 1])) b--
      return v.slice(a, b)
    }
    functions = {
      strip: c => strip(c),
      lstrip: c => strip(c, true, false),
      rstrip: c => strip(c, false, true),
      lower: () => v.toLowerCase(),
      upper: () => v.toUpperCase(),
      casefold: () => v.toLowerCase(),
      capitalize: () => v.slice(0, 1).toUpperCase() + v.slice(1).toLowerCase(),
      title: () => v.replace(/\b\w/g, c => c.toUpperCase()),
      startswith: s => (Array.isArray(s) ? s : [s]).some(x => v.startsWith(str(x))),
      endswith: s => (Array.isArray(s) ? s : [s]).some(x => v.endsWith(str(x))),
      find: (s, n = 0) => v.indexOf(str(s), n),
      rfind: s => v.lastIndexOf(str(s)),
      removeprefix: s => (v.startsWith(str(s)) ? v.slice(str(s).length) : v),
      removesuffix: s => (v.endsWith(str(s)) && s ? v.slice(0, -str(s).length) : v),
      split: (sep = null, max = -1) => {
        const parts = sep === null ? (v.trim() ? v.trim().split(/\s+/) : []) : v.split(str(sep))
        if (max >= 0 && max < parts.length - 1) parts.push(parts.splice(max).join(sep ?? ' '))
        return parts
      },
      splitlines: (keep = false) =>
        v.match(/[^\n]*\n|[^\n]+$/g)?.map(s => (keep ? s : s.replace(/\r?\n$/, ''))) || [],
      join: seq => {
        const arr = items(seq).map(x => str(x))
        limit(
          arr.reduce((n, x) => n + x.length + v.length, 0),
          4194304,
        )
        return arr.join(v)
      },
      replace: (a, b, count = -1) => {
        a = str(a)
        b = str(b)
        let n = 0
        return v.replaceAll(a, () => {
          if (count >= 0 && n >= count) return a
          limit(++n * b.length, 4194304)
          return b
        })
      },
      count: s => v.split(str(s)).length - 1,
      isdigit: () => /^[0-9]+$/.test(v),
      isalpha: () => /^[a-z]+$/i.test(v),
      isalnum: () => /^[a-z0-9]+$/i.test(v),
      isspace: () => /^\s+$/.test(v),
      encode: () => Buffer.from(v),
      zfill: n => v.padStart(limit(n), '0'),
      format: (...args) => {
        let i = 0
        return v.replace(/\{(\d*)\}/g, (_, n) => str(args[n === '' ? i++ : Number(n)]))
      },
    }
  }
  if (functions && Object.hasOwn(functions, name)) return wrap(name, functions[name])
  error('AttributeError', 'no attribute ' + name)
}
