// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
import { Parser } from './parser.mjs'
import {
  PyError,
  error,
  bad,
  invalid,
  truth,
  items,
  str,
  index,
  get,
  binary,
  number,
  attribute,
  builtin,
  obj,
  limit,
} from './values.mjs'
import { library } from './library.mjs'

class Env {
  constructor(parent = null) {
    this.parent = parent
    this.vars = new Map()
  }
  get(name) {
    if (this.vars.has(name)) return this.vars.get(name)
    if (this.parent) return this.parent.get(name)
    error('NameError', name + ' is not defined in Orion Python')
  }
  set(name, value) {
    this.vars.set(name, value)
  }
}
class Flow {
  constructor(kind, value) {
    this.kind = kind
    this.value = value
  }
}
class BudgetExceeded extends Error {}
class Runtime {
  steps = 0
  depth = 0
  line = 1
  output = ''
  async run(source, opts) {
    this.opts = opts
    this.root = new Env()
    const { builtins, modules, load } = library(this, opts)
    this.modules = modules
    this.load = load
    for (const [k, v] of Object.entries(builtins)) this.root.set(k, v)
    this.root.set('__name__', '__main__')
    this.root.set('__file__', opts.file)
    await this.block(new Parser(source).parse(), this.root)
    return this.output
  }
  tick() {
    if (++this.steps > 500000 || this.opts.signal?.aborted)
      throw new BudgetExceeded('Python execution limit reached.')
  }
  write(text) {
    if (text.length + this.output.length > 262144) throw new BudgetExceeded('Output limit reached.')
    this.output += text
  }
  async invoke(fn, args, kw = Object.create(null)) {
    this.tick()
    if (fn?.tag !== 'func' || typeof fn.fn !== 'function') bad('value is not callable')
    if (++this.depth > 80) throw new BudgetExceeded('Python call depth limit reached.')
    try {
      return (await fn.fn(args, kw)) ?? null
    } finally {
      this.depth--
    }
  }
  async module(name) {
    if (this.modules.has(name)) return this.modules.get(name)
    if (!/^[a-zA-Z]\w*(?:\.\w+)*$/.test(name) || this.modules.size > 96)
      error('ImportError', 'Unsupported module ' + name)
    const { source, path } = await this.load(name)
    const env = new Env(this.root),
      m = obj(name)
    env.set('__name__', name)
    env.set('__file__', path)
    m.attrs = env.vars
    this.modules.set(name, m)
    try {
      await this.block(new Parser(source).parse(), env)
    } catch (e) {
      this.modules.delete(name)
      throw e
    }
    return m
  }
  async func(node, scope) {
    const defaults = new Map()
    for (const p of node.params) if (p.default) defaults.set(p.name, await this.eval(p.default, scope))
    return builtin(node.name || 'lambda', async (args, kwargs) => {
      const local = new Env(scope)
      let i = 0
      for (const p of node.params) {
        let val
        if (p.rest === 'args') {
          val = args.slice(i)
          i = args.length
        } else if (p.rest === 'kwargs') val = new Map(Object.entries(kwargs))
        else if (i < args.length) val = args[i++]
        else if (Object.hasOwn(kwargs, p.name)) val = kwargs[p.name]
        else if (defaults.has(p.name)) val = defaults.get(p.name)
        else bad('missing argument ' + p.name)
        local.set(p.name, val)
      }
      if (i < args.length) bad('too many arguments')
      try {
        await this.block(node.body, local)
      } catch (e) {
        if (e instanceof Flow && e.kind === 'return') return e.value
        throw e
      }
      return null
    })
  }
  async set(target, value, env, remove = false) {
    if (target.kind === 'var') {
      if (remove) env.vars.delete(target.name)
      else env.set(target.name, value)
    } else if (target.kind === 'tuple' || target.kind === 'list') {
      const list = items(value)
      if (list.length !== target.items.length) invalid('wrong number of values to unpack')
      for (const [i, sub] of target.items.entries()) await this.set(sub, list[i], env)
    } else if (target.kind === 'index') {
      const base = await this.eval(target.base, env),
        key = await this.eval(target.index, env)
      if (base instanceof Map) {
        if (remove) base.delete(key)
        else base.set(key, value)
      } else if (Array.isArray(base)) {
        const i = index(base, key)
        if (remove) base.splice(i, 1)
        else base[i] = value
      } else bad('cannot assign item')
    } else if (target.kind === 'attr') {
      const v = await this.eval(target.base, env)
      if (!v?.methods) bad('read-only attribute')
      if (remove) v.attrs.delete(target.name)
      else v.attrs.set(target.name, value)
    } else bad('invalid assignment target')
  }
  async block(body, env) {
    for (const s of body) {
      this.tick()
      this.line = s.line || this.line
      const val = node => this.eval(node, env)
      switch (s.kind) {
        case 'pass':
          break
        case 'break':
        case 'continue':
        case 'return':
          throw new Flow(s.kind, await val(s.value))
        case 'raise': {
          const ex = await val(s.value)
          throw ex instanceof PyError ? ex : new PyError(ex?.name || 'RuntimeError', 'exception raised')
        }
        case 'assert':
          if (!truth(await val(s.test)))
            error('AssertionError', s.msg ? str(await val(s.msg)) : 'assertion failed')
          break
        case 'expr':
          await val(s.value)
          break
        case 'del':
          await this.set(s.target, null, env, true)
          break
        case 'assign': {
          let v = await val(s.value)
          for (const target of s.targets) {
            if (s.op) v = binary(await val(target), s.op, v)
            await this.set(target, v, env)
          }
          break
        }
        case 'def':
          env.set(s.name, await this.func(s, env))
          break
        case 'class': {
          const cls = new Env(env)
          await this.block(s.body, cls)
          env.set(
            s.name,
            builtin(s.name, async (args, kw) => {
              const instance = obj(s.name)
              instance.methods = cls.vars
              if (cls.vars.has('__init__'))
                await this.invoke(cls.vars.get('__init__'), [instance, ...args], kw)
              return instance
            }),
          )
          break
        }
        case 'import': {
          const from = s.from ? await this.module(s.from) : null
          for (const item of s.items) {
            if (s.from === '__future__') continue
            const m = from ? attribute(from, item.name) : await this.module(item.name)
            if (!from && item.name.includes('.') && !item.alias)
              env.set(item.name.split('.')[0], await this.module(item.name.split('.')[0]))
            else env.set(item.alias || item.name, m)
          }
          break
        }
        case 'if': {
          let next = s.other
          for (const [condition, branch] of s.arms)
            if (truth(await val(condition))) {
              next = branch
              break
            }
          await this.block(next, env)
          break
        }
        case 'while':
        case 'for': {
          const it = s.kind === 'for' ? items(await val(s.iterable)) : null
          let broke = false,
            i = 0
          while (it ? i < it.length : truth(await val(s.test))) {
            this.tick()
            if (it) await this.set(s.target, it[i++], env)
            try {
              await this.block(s.body, env)
            } catch (e) {
              if (!(e instanceof Flow) || e.kind === 'return') throw e
              if (e.kind === 'break') {
                broke = true
                break
              }
            }
          }
          if (!broke) await this.block(s.other, env)
          break
        }
        case 'with': {
          const closing = []
          try {
            for (const item of s.items) {
              const value = await val(item.value)
              if (typeof value?.closeFile !== 'function') bad('expected a file')
              closing.push(value)
              if (item.name) env.set(item.name, value)
            }
            await this.block(s.body, env)
          } finally {
            for (const f of closing) await f.closeFile()
          }
          break
        }
        case 'try': {
          let clean = true
          try {
            try {
              await this.block(s.body, env)
            } catch (e) {
              if (e instanceof Flow || e instanceof BudgetExceeded) throw e
              clean = false
              const ex = e instanceof PyError ? e : new PyError('OSError', e.message)
              let handled = false
              for (const h of s.handlers) {
                const match = h.exception ? await val(h.exception) : null
                const names = (Array.isArray(match) ? match : [match]).map(x => x?.name)
                if (
                  !match ||
                  names.includes('Exception') ||
                  names.includes(ex.type) ||
                  (names.includes('OSError') &&
                    ['FileNotFoundError', 'PermissionError', 'FileExistsError', 'IsADirectoryError'].includes(
                      ex.type,
                    ))
                ) {
                  if (h.name) env.set(h.name, ex)
                  await this.block(h.body, env)
                  handled = true
                  break
                }
              }
              if (!handled) throw ex
            }
            if (clean) await this.block(s.other, env)
          } finally {
            await this.block(s.always, env)
          }
          break
        }
        default:
          bad('unsupported statement')
      }
    }
  }
  async eval(node, env) {
    if (!node) return null
    this.tick()
    const val = n => this.eval(n, env)
    switch (node.kind) {
      case 'literal':
        return node.value
      case 'bytes':
        return Buffer.from(node.value, 'latin1')
      case 'var':
        return env.get(node.name)
      case 'format': {
        const text = node.value
        let out = '',
          i = 0
        for (const m of text.matchAll(/\{\{|\}\}|\{([^{}]+)\}/g)) {
          out += text.slice(i, m.index)
          if (!m[1]) out += m[0][0]
          else {
            const [expr, spec] = m[1].split(/:(?=[.0-9]*[df]$)/)
            const parser = new Parser(expr.replace(/![rs]$/, '').trim())
            const value = await val(parser.expr())
            parser.need('NL')
            out += spec?.endsWith('f')
              ? number(value).toFixed(Math.min(20, parseInt(spec.slice(1)) || 0))
              : spec?.endsWith('d')
                ? str(value).padStart(limit(parseInt(spec) || 0), '0')
                : str(value, expr.endsWith('!r'))
          }
          i = m.index + m[0].length
          limit(out.length, 4194304)
        }
        return out + text.slice(i)
      }
      case 'dict':
      case 'set':
      case 'tuple':
      case 'list': {
        const result = []
        for (const item of node.items) result.push(await val(item))
        return node.kind === 'dict' ? new Map(result) : node.kind === 'set' ? new Set(result) : result
      }
      case 'comp': {
        const results = [],
          local = new Env(env)
        const visit = async depth => {
          if (depth === node.clauses.length) {
            limit(results.length + 1)
            results.push(await this.eval(node.item, local))
            return
          }
          const clause = node.clauses[depth]
          for (const v of items(await this.eval(clause.iterable, local))) {
            this.tick()
            await this.set(clause.target, v, local)
            let ok = true
            for (const c of clause.checks)
              if (!truth(await this.eval(c, local))) {
                ok = false
                break
              }
            if (ok) await visit(depth + 1)
          }
        }
        await visit(0)
        return node.collection === 'dict'
          ? new Map(results)
          : node.collection === 'set'
            ? new Set(results)
            : results
      }
      case 'unary': {
        const value = await val(node.value)
        return node.op === 'not'
          ? !truth(value)
          : node.op === '-'
            ? -number(value)
            : node.op === '~'
              ? ~number(value)
              : number(value)
      }
      case 'binary': {
        const a = await val(node.left)
        if (node.op === 'and') return truth(a) ? val(node.right) : a
        if (node.op === 'or') return truth(a) ? a : val(node.right)
        return binary(a, node.op, await val(node.right))
      }
      case 'compare': {
        let a = await val(node.left)
        for (const [op, part] of node.rest) {
          const b = await val(part)
          if (!binary(a, op, b)) return false
          a = b
        }
        return true
      }
      case 'conditional':
        return val(truth(await val(node.test)) ? node.yes : node.no)
      case 'attr':
        return attribute(await val(node.base), node.name)
      case 'index':
        return get(await val(node.base), await val(node.index))
      case 'slice': {
        const src = await val(node.base),
          arr = items(src)
        const step = node.step ? number(await val(node.step)) : 1
        if (!step) invalid('zero slice step')
        const bound = (n, def) =>
          n === null
            ? def
            : number(n) < 0
              ? Math.max(step > 0 ? 0 : -1, arr.length + n)
              : Math.min(n, arr.length)
        let i = bound(await val(node.start), step > 0 ? 0 : arr.length - 1)
        const end = bound(await val(node.stop), step > 0 ? arr.length : -1)
        const out = []
        for (; step > 0 ? i < end : i > end; i += step) {
          this.tick()
          out.push(arr[i])
        }
        return typeof src === 'string' ? out.join('') : out
      }
      case 'lambda':
        return this.func(node, env)
      case 'call': {
        const fn = await val(node.callee),
          a = [],
          kw = Object.create(null)
        for (const arg of node.args) {
          const v = await val(arg.value)
          if (arg.spread === 2) {
            if (!(v instanceof Map)) bad('expected dict')
            for (const [k, x] of v) kw[str(k)] = x
          } else if (arg.spread === 1) for (const x of items(v)) a.push(x)
          else if (arg.name) kw[arg.name] = v
          else a.push(v)
        }
        return this.invoke(fn, a, kw)
      }
      default:
        bad('unsupported expression')
    }
  }
}

export async function interpret(source, opts) {
  const engine = new Runtime()
  try {
    return { stdout: await engine.run(source, opts), stderr: '', exitCode: 0 }
  } catch (e) {
    const desc = e instanceof Flow ? 'Invalid control flow' : e.message
    const at = e instanceof PyError ? e.type + ': ' : ''
    return {
      stdout: engine.output,
      stderr: `Orion Python · ${opts.file}, line ${engine.line}\n${at}${desc}\n`,
      exitCode: 1,
    }
  }
}
