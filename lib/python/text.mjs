// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
// Pure text and container helpers. File operations here use Orion handles only.
import { builtin, wrap, moduleOf, str, items, number, invalid, limit } from './values.mjs'

function dialect(kw) {
  const sep = kw.delimiter ?? ',',
    quote = kw.quotechar ?? '"'
  if (
    typeof sep !== 'string' ||
    sep.length !== 1 ||
    typeof quote !== 'string' ||
    quote.length !== 1 ||
    quote === sep
  )
    invalid('expected a single delimiter and quote character')
  return { sep, quote }
}
function reader([source], kw) {
  const { sep, quote } = dialect(kw)
  const text = source?.readText
    ? source.readText()
    : items(source)
        .map(x => str(x))
        .join('\n')
  limit(text.length, 4194304)
  let row = [],
    field = '',
    quoted = false
  const rows = []
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === quote && text[i + 1] === quote) {
        field += quote
        i++
      } else if (c === quote) quoted = false
      else field += c
    } else if (c === quote && !field) quoted = true
    else if (c === sep) {
      row.push(field)
      field = ''
      limit(row.length)
    } else if (c === '\n' || c === '\r') {
      if (field || row.length) row.push(field)
      rows.push(row)
      row = []
      field = ''
      limit(rows.length)
      if (c === '\r' && text[i + 1] === '\n') i++
    } else field += c
  }
  if (quoted) invalid('unterminated CSV string')
  if (field || row.length) rows.push([...row, field])
  return rows
}
function writer([file, names], kw) {
  const { sep, quote } = dialect(kw)
  const columns = names || kw.fieldnames
  const row = cells =>
    items(cells)
      .map(value => {
        const s = value === null ? '' : str(value)
        return s.includes(sep) || s.includes(quote) || /[\r\n]/.test(s)
          ? quote + s.replaceAll(quote, quote + quote) + quote
          : s
      })
      .join(sep) + (kw.lineterminator ?? '\r\n')
  const write = values => {
    if (!file?.writeText) invalid('expected a writable file')
    let out = ''
    for (const v of values) {
      out += row(columns ? columns.map(key => v.get(key) ?? '') : v)
      limit(out.length, 4194304)
    }
    return file.writeText(out)
  }
  return moduleOf('writer', {
    writeheader: () => file.writeText(row(columns)),
    writerow: v => write([v]),
    writerows: values => write(items(values)),
  })
}

function compile(pattern, flags = 0) {
  if (typeof pattern !== 'string' || pattern.length > 2048)
    invalid('regular expression must have at most 2048 characters')
  const mode = (flags & 2 ? 'i' : '') + (flags & 8 ? 'm' : '') + (flags & 16 ? 's' : '')
  const regex = (all = false) => {
    try {
      return new RegExp(pattern, mode + (all ? 'g' : ''))
    } catch {
      invalid('invalid or unsupported regular expression')
    }
  }
  const input = s => {
    if (typeof s !== 'string') invalid('expected a string')
    limit(s.length, 1048576)
    return s
  }
  const match = (s, atStart, entire) => {
    const m = regex().exec(input(s))
    if (!m || (atStart && m.index !== 0) || (entire && m[0].length !== s.length)) return null
    return moduleOf('Match', {
      group: (i = 0) => m[i] ?? null,
      groups: () => m.slice(1).map(v => v ?? null),
      start: () => m.index,
      end: () => m.index + m[0].length,
      span: () => [m.index, m.index + m[0].length],
      string: s,
    })
  }
  return moduleOf('Pattern', {
    pattern,
    search: s => match(s),
    match: s => match(s, true),
    fullmatch: s => match(s, true, true),
    findall: s => {
      const result = []
      for (const m of input(s).matchAll(regex(true))) {
        limit(result.length + 1)
        result.push(m.length < 2 ? m[0] : m.length === 2 ? (m[1] ?? '') : m.slice(1).map(v => v ?? ''))
      }
      return result
    },
    split: s => input(s).split(regex(), 100000),
    sub: (replacement, s, count = 0) => {
      if (typeof replacement !== 'string') invalid('supply a string replacement')
      let changes = 0,
        bytes = 0
      return input(s).replace(regex(true), (...captures) => {
        if (count && changes >= count) return captures[0]
        changes++
        const part = replacement.replace(/\\([0-9])/g, (_, n) => String(captures[Number(n)] ?? ''))
        limit((bytes += part.length), 4194304)
        return part
      })
    },
  })
}

export function textModules(mod, rt) {
  mod('csv', {
    reader: builtin('reader', reader),
    DictReader: builtin('DictReader', ([source, names], kw) => {
      const rows = reader([source], kw),
        headers = names || kw.fieldnames || rows.shift() || []
      limit(rows.length * headers.length, 500000)
      return rows.filter(r => r.length).map(r => new Map(headers.map((k, i) => [k, r[i] ?? null])))
    }),
    writer: builtin('writer', writer),
    DictWriter: builtin('DictWriter', writer),
  })
  const re = {
    I: 2,
    IGNORECASE: 2,
    M: 8,
    MULTILINE: 8,
    S: 16,
    DOTALL: 16,
    escape: s => str(s).replace(/[.*+?^{\}()|[\]\\$]/g, '\\$&'),
    compile: builtin('compile', ([p, f], kw) => compile(p, f ?? kw.flags ?? 0)),
  }
  for (const op of ['match', 'search', 'fullmatch', 'findall', 'sub', 'split']) {
    re[op] = builtin(op, ([pattern, ...args], kw) => {
      const flags = kw.flags ?? args[op === 'sub' ? 3 : op === 'split' ? 2 : 1] ?? 0
      if (op === 'sub' && kw.count !== undefined) args[2] = kw.count
      return rt.invoke(compile(pattern, flags).attrs.get(op), args)
    })
  }
  mod('re', re)
  mod('collections', {
    Counter: (data = []) => {
      const m = new Map()
      for (const k of items(data)) m.set(k, (m.get(k) || 0) + 1)
      m.attrs = new Map([
        [
          'most_common',
          wrap('most_common', (n = m.size) => [...m].sort((a, b) => b[1] - a[1]).slice(0, number(n))),
        ],
        ['total', wrap('total', () => [...m.values()].reduce((a, b) => a + b, 0))],
      ])
      return m
    },
  })
}
