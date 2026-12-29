// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
// A small, independent Python grammar. No eval, host Python, transpiler or native modules.
const syntax = (line, text) => {
  throw Error('SyntaxError on line ' + line + ': ' + text)
}
const symbol = (value, line, type = 'symbol') => ({ type, value, line })
function lex(source) {
  if (Buffer.byteLength(source) > 524288) throw Error('Python source is limited to 512 KiB.')
  source = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') + '\n'
  let i = 0,
    line = 1,
    bol = true,
    depth = 0
  const tokens = [],
    indents = [0]
  const put = (v, type) => {
    tokens.push(symbol(v, line, type))
    if (tokens.length > 90000) syntax(line, 'too many tokens')
  }
  while (i < source.length) {
    if (bol) {
      bol = false
      let width = 0
      while (' \t'.includes(source[i])) width += source[i++] === '\t' ? 8 - (width % 8) : 1
      if (!depth && source[i] !== '#' && source[i] !== '\n') {
        if (width > indents.at(-1)) {
          indents.push(width)
          put('INDENT', 'layout')
        } else {
          while (width < indents.at(-1)) {
            indents.pop()
            put('DEDENT', 'layout')
          }
          if (width !== indents.at(-1)) syntax(line, 'inconsistent indentation')
        }
      }
    }
    const ch = source[i]
    if (ch === '\n') {
      if (depth === 0 && tokens.length && tokens.at(-1).type !== 'layout') put('NL', 'layout')
      bol = true
      line++
      i++
      continue
    }
    if (ch === '\\' && source[i + 1] === '\n') {
      i += 2
      line++
      continue
    }
    if (ch === '#') {
      while (i < source.length && source[i] !== '\n') i++
      continue
    }
    if (/\s/.test(ch)) {
      i++
      continue
    }
    const prefix = source.slice(i, i + 3).match(/^([frbu]{0,2})["']/i)?.[1]
    if (prefix !== undefined) {
      i += prefix.length
      const q = source[i],
        marker = source.startsWith(q.repeat(3), i) ? q.repeat(3) : q
      i += marker.length
      let value = ''
      while (i < source.length && !source.startsWith(marker, i)) {
        let c = source[i++]
        if (c === '\n') {
          if (marker.length === 1) syntax(line, 'unfinished string')
          line++
        }
        if (c === '\\' && !/r/i.test(prefix)) {
          const esc = source[i++]
          if (esc === 'x' || esc === 'u') {
            const len = esc === 'u' ? 4 : 2,
              digits = source.slice(i, i + len)
            if (digits.length !== len || !/^[a-f0-9]+$/i.test(digits)) syntax(line, 'invalid escape')
            c = String.fromCharCode(parseInt(digits, 16))
            i += len
          } else if (esc === '\n') {
            line++
            continue
          } else
            c =
              {
                n: '\n',
                r: '\r',
                t: '\t',
                b: '\b',
                f: '\f',
                v: '\v',
                0: '\0',
                '\\': '\\',
                "'": "'",
                '"': '"',
              }[esc] ?? '\\' + esc
        }
        value += c
      }
      if (i >= source.length) syntax(line, 'unfinished string')
      i += marker.length
      put(value, /f/i.test(prefix) ? 'format' : /b/i.test(prefix) ? 'bytes' : 'string')
      continue
    }
    if (/[A-Za-z_]/.test(ch)) {
      const start = i++
      while (i < source.length && /[A-Za-z_0-9]/.test(source[i])) i++
      put(source.slice(start, i), 'id')
      continue
    }
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(source[i + 1]))) {
      const m = source
        .slice(i)
        .match(
          /^(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*\.?[\d_]*|\.[\d_]+)(?:[eE][-+]?[\d_]+)?)/,
        )
      const value = Number(m[0].replaceAll('_', ''))
      if (!Number.isFinite(value)) syntax(line, 'invalid number')
      put(value, 'number')
      i += m[0].length
      continue
    }
    const op =
      [
        '**=',
        '//=',
        '==',
        '!=',
        '<=',
        '>=',
        '+=',
        '-=',
        '*=',
        '/=',
        '%=',
        '**',
        '//',
        '<<',
        '>>',
        '->',
        '|=',
        '&=',
      ].find(s => source.startsWith(s, i)) || ch
    if ('([{'.includes(op)) depth++
    if (')]}'.includes(op)) depth--
    if (depth < 0 || depth > 80) syntax(line, 'invalid bracket depth')
    put(op)
    i += op.length
  }
  if (depth !== 0) syntax(line, 'unclosed brackets')
  while (indents.length > 1) {
    indents.pop()
    put('DEDENT', 'layout')
  }
  put('EOF', 'layout')
  return tokens
}
const precedence = new Map(
  Object.entries({
    or: 1,
    and: 2,
    '==': 3,
    '!=': 3,
    '<': 3,
    '<=': 3,
    '>': 3,
    '>=': 3,
    in: 3,
    is: 3,
    'not in': 3,
    'is not': 3,
    '|': 4,
    '^': 5,
    '&': 6,
    '<<': 7,
    '>>': 7,
    '+': 8,
    '-': 8,
    '*': 9,
    '/': 9,
    '//': 9,
    '%': 9,
    '**': 11,
  }),
)

export class Parser {
  constructor(source) {
    this.tokens = lex(source)
    this.at = 0
  }
  get token() {
    return this.tokens[this.at]
  }
  peek(n = 0) {
    const t = this.tokens[this.at + n]
    return t && ['id', 'symbol', 'layout'].includes(t.type) ? t.value : undefined
  }
  error(msg) {
    syntax(this.token?.line ?? 1, msg)
  }
  take(v) {
    if (this.peek() === v) {
      this.at++
      return true
    }
    return false
  }
  need(v) {
    if (!this.take(v)) this.error('expected ' + v)
  }
  id() {
    if (this.token?.type !== 'id') this.error('expected a name')
    return this.tokens[this.at++].value
  }
  dotted() {
    let name = this.id()
    while (this.take('.')) name += '.' + this.id()
    return name
  }
  parse() {
    const result = this.block()
    this.need('EOF')
    return result
  }
  block() {
    const body = []
    while (!['EOF', 'DEDENT'].includes(this.peek())) {
      if (!this.take('NL')) body.push(...this.statement())
    }
    return body
  }
  suite() {
    this.need(':')
    if (!this.take('NL')) return this.simpleLine()
    this.need('INDENT')
    const result = this.block()
    this.need('DEDENT')
    return result
  }
  statement() {
    const line = this.token.line
    if (this.take('if')) {
      const arms = [[this.expr(), this.suite()]]
      while (this.take('elif')) arms.push([this.expr(), this.suite()])
      return [{ kind: 'if', arms, other: this.take('else') ? this.suite() : [], line }]
    }
    if (this.take('while')) {
      const test = this.expr(),
        body = this.suite()
      return [{ kind: 'while', test, body, other: this.take('else') ? this.suite() : [], line }]
    }
    if (this.take('for')) {
      const target = this.targets()
      this.need('in')
      const iterable = this.tuple(),
        body = this.suite()
      return [{ kind: 'for', target, iterable, body, other: this.take('else') ? this.suite() : [], line }]
    }
    if (this.take('def')) {
      const name = this.id()
      this.need('(')
      const params = this.parameters(')')
      this.need(')')
      if (this.take('->')) this.expr()
      return [{ kind: 'def', name, params, body: this.suite(), line }]
    }
    if (this.take('class')) {
      const name = this.id()
      if (this.take('(')) {
        if (!this.take(')')) {
          this.need('object')
          this.need(')')
        }
      }
      return [{ kind: 'class', name, body: this.suite(), line }]
    }
    if (this.take('with')) {
      const items = []
      do {
        items.push({ value: this.expr(), name: this.take('as') ? this.id() : null })
      } while (this.take(','))
      return [{ kind: 'with', items, body: this.suite(), line }]
    }
    if (this.take('try')) {
      const body = this.suite(),
        handlers = []
      while (this.take('except')) {
        const exception = this.peek() === ':' ? null : this.expr()
        const name = this.take('as') ? this.id() : null
        handlers.push({ exception, name, body: this.suite() })
      }
      const other = this.take('else') ? this.suite() : [],
        always = this.take('finally') ? this.suite() : []
      if (!handlers.length && !always.length) this.error('expected except or finally')
      return [{ kind: 'try', body, handlers, other, always, line }]
    }
    return this.simpleLine()
  }
  parameters(end) {
    const params = []
    while (this.peek() !== end) {
      const rest = this.take('**') ? 'kwargs' : this.take('*') ? 'args' : null
      if (rest === 'args' && this.take(',')) continue
      const name = this.id()
      if (end !== ':' && this.take(':')) this.expr()
      params.push({ name, rest, default: this.take('=') ? this.expr() : null })
      if (!this.take(',')) break
    }
    return params
  }
  targets() {
    const items = [this.expr(4)]
    while (this.take(',')) items.push(this.expr(4))
    return items.length === 1 ? items[0] : { kind: 'tuple', items }
  }
  simpleLine() {
    const parts = []
    do {
      const line = this.token.line
      parts.push({ ...this.simple(), line })
    } while (this.take(';') && this.peek() !== 'NL')
    this.need('NL')
    return parts
  }
  simple() {
    const op = this.peek()
    if (['break', 'continue', 'pass'].includes(op)) {
      this.at++
      return { kind: op }
    }
    if (['raise', 'return'].includes(op)) {
      this.at++
      return { kind: op, value: ['NL', ';'].includes(this.peek()) ? null : this.tuple() }
    }
    if (this.take('assert'))
      return { kind: 'assert', test: this.expr(), msg: this.take(',') ? this.expr() : null }
    if (this.take('del')) return { kind: 'del', target: this.expr() }
    if (op === 'import' || op === 'from') {
      const from = this.take('from') ? this.dotted() : null
      this.need('import')
      const paren = this.take('('),
        items = []
      do {
        const name = this.dotted()
        items.push({ name, alias: this.take('as') ? this.id() : null })
      } while (this.take(',') && this.peek() !== ')')
      if (paren) this.need(')')
      return { kind: 'import', from, items }
    }
    const target = this.tuple()
    if (this.take(':')) this.expr()
    const assign = this.peek()
    if (['=', '+=', '-=', '*=', '/=', '%=', '//=', '**=', '|=', '&='].includes(assign)) {
      this.at++
      const values = [this.tuple()]
      while (this.take('=')) values.push(this.tuple())
      return {
        kind: 'assign',
        targets: [target, ...values.slice(0, -1)],
        op: assign.slice(0, -1),
        value: values.at(-1),
      }
    }
    return { kind: 'expr', value: target }
  }
  tuple() {
    const first = this.expr()
    if (!this.take(',')) return first
    const items = [first]
    while (![')', ']', '}', '=', ':', ';', 'NL'].includes(this.peek())) {
      items.push(this.expr())
      if (!this.take(',')) break
    }
    return { kind: 'tuple', items }
  }
  expr(min = 0) {
    let left = this.atom()
    while (true) {
      let op = this.peek()
      if (op === 'not' && this.peek(1) === 'in') op = 'not in'
      if (op === 'is' && this.peek(1) === 'not') op = 'is not'
      const rank = precedence.get(op)
      if (rank === undefined || rank < min) break
      this.at += op.includes(' ') ? 2 : 1
      const right = this.expr(rank + (op === '**' ? 0 : 1))
      if (rank === 3) {
        if (left.kind === 'compare') left.rest.push([op, right])
        else left = { kind: 'compare', left, rest: [[op, right]] }
      } else left = { kind: 'binary', left, op, right }
    }
    if (min === 0 && this.take('if')) {
      const test = this.expr(1)
      this.need('else')
      left = { kind: 'conditional', test, yes: left, no: this.expr() }
    }
    return left
  }
  comp(item) {
    const clauses = []
    while (this.take('for')) {
      const target = this.targets()
      this.need('in')
      const iterable = this.expr(1),
        checks = []
      while (this.take('if')) checks.push(this.expr(1))
      clauses.push({ target, iterable, checks })
    }
    return { kind: 'comp', item, clauses }
  }
  atom() {
    const t = this.token,
      op = this.peek()
    let node
    if (['number', 'string', 'bytes', 'format'].includes(t.type)) {
      this.at++
      node = {
        kind: t.type === 'format' ? 'format' : t.type === 'bytes' ? 'bytes' : 'literal',
        value: t.value,
      }
      if (t.type === 'string') while (this.token.type === 'string') node.value += this.tokens[this.at++].value
    } else if (['True', 'False', 'None'].includes(op)) {
      this.at++
      node = { kind: 'literal', value: op === 'None' ? null : op === 'True' }
    } else if (['+', '-', '~', 'not'].includes(op)) {
      this.at++
      return { kind: 'unary', op, value: this.expr(op === 'not' ? 3 : 10) }
    } else if (this.take('lambda')) {
      const params = this.parameters(':')
      this.need(':')
      return { kind: 'lambda', params, body: [{ kind: 'return', value: this.expr() }] }
    } else if (this.take('(')) {
      if (this.take(')')) node = { kind: 'tuple', items: [] }
      else {
        node = this.tuple()
        if (this.peek() === 'for') node = this.comp(node)
        this.need(')')
      }
    } else if (op === '[' || op === '{') {
      this.at++
      const end = op === '[' ? ']' : '}'
      let kind = op === '[' ? 'list' : 'dict'
      const items = []
      while (this.peek() !== end) {
        let value = this.expr()
        if (op === '{') {
          if (this.take(':')) value = { kind: 'tuple', items: [value, this.expr()] }
          else kind = 'set'
        }
        if (this.peek() === 'for') {
          node = { ...this.comp(value), collection: kind }
          break
        }
        items.push(value)
        if (!this.take(',')) break
      }
      this.need(end)
      node ??= { kind, items }
    } else if (t.type === 'id') node = { kind: 'var', name: this.id() }
    else this.error('expected an expression, found ' + t.value)
    while (true) {
      if (this.take('.')) node = { kind: 'attr', base: node, name: this.id() }
      else if (this.take('[')) {
        const start = this.peek() === ':' ? null : this.expr()
        if (this.take(':')) {
          const stop = [':', ']'].includes(this.peek()) ? null : this.expr()
          const step = this.take(':') && this.peek() !== ']' ? this.expr() : null
          node = { kind: 'slice', base: node, start, stop, step }
        } else node = { kind: 'index', base: node, index: start }
        this.need(']')
      } else if (this.take('(')) {
        const args = []
        while (this.peek() !== ')') {
          const spread = this.take('**') ? 2 : this.take('*') ? 1 : 0
          let name = null
          if (this.token.type === 'id' && this.peek(1) === '=') {
            name = this.id()
            this.at++
          }
          let value = this.expr()
          if (this.peek() === 'for') value = this.comp(value)
          args.push({ name, value, spread })
          if (!this.take(',')) break
        }
        this.need(')')
        node = { kind: 'call', callee: node, args }
      } else break
    }
    return node
  }
}
