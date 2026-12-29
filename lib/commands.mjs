// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
import { posix } from 'node:path'
import { Bash, defineCommand, decodeBytesToUtf8 } from 'just-bash'
import { bundle } from './bundler.mjs'
import { interpret } from './python/engine.mjs'

const output = value => ({ stdout: value ? String(value) + '\n' : '', stderr: '', exitCode: 0 })
function cmd(name, fn) {
  return defineCommand(name, async (args, ctx) => {
    try {
      return await fn(args, ctx)
    } catch (e) {
      return { stdout: '', stderr: name + ': ' + e.message + '\n', exitCode: 1 }
    }
  })
}
function location(cwd, dir = '.') {
  const m = posix.resolve(cwd, dir).match(/^\/work\/([1-9]\d*)(?:\/(.*))?$/)
  if (!m) throw Error('Use a path inside /work/<folder>.')
  return { folder: Number(m[1]), path: m[2] || '.' }
}
export function orionCommands(fs, service, limits) {
  const guest = new Bash({
    fs,
    cwd: '/work/1',
    commands: [],
    javascript: true,
    executionLimitProfile: 'hardened',
    executionLimits: limits,
  })
  const exec = (tool, args, ctx) =>
    guest.exec(tool, { args, cwd: ctx.cwd, stdin: decodeBytesToUtf8(ctx.stdin), signal: ctx.signal })
  async function serve(args, ctx) {
    if (args[0] === 'list' || args[0] === '--list') {
      const list = await service('server_list', {})
      return output(
        list.map(s => s.url + '  /work/' + s.folder + '/' + s.path).join('\n') || 'No active servers.',
      )
    }
    if (args[0] === 'stop') return output(await service('server_stop', { port: Number(args[1]) }))
    let dir = '.',
      port = 0
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--port' || args[i] === '-p') port = Number(args[++i])
      else if (args[i] === '--directory' || args[i] === '-d') dir = args[++i]
      else if (/^\d+$/.test(args[i])) port = Number(args[i])
      else if (args[i].startsWith('-'))
        throw Error('Use serve [directory] [--port N] or serve list / stop PORT.')
      else dir = args[i]
    }
    const info = await service('server_start', { ...location(ctx.cwd, dir), port })
    return output(
      `Serving /work/${info.folder}/${info.path} at ${info.url}\nStop with serve stop ${info.port}`,
    )
  }
  async function install(kind, args, ctx) {
    if (!['i', 'install', 'add'].includes(args[0]))
      throw Error('Use ' + kind + ' install package [package ...].')
    const specs = args.slice(1).filter(v => !['--no-save', '--save', '--ignore-scripts', '-q'].includes(v))
    return output(await service('install', { ...location(ctx.cwd), kind, specs }))
  }
  async function python(args, ctx) {
    if (args[0] === '-m' && args[1] === 'http.server') return serve(args.slice(2), ctx)
    if (args[0] === '-m' && args[1] === 'pip') return install('pip', args.slice(2), ctx)
    if (args[0] === '--version' || args[0] === '-V')
      return output('Orion Python 1.0 • independent, project-only interpreter')
    if (args[0] === '--help' || args[0] === '-h')
      return output('python file.py [args] | -c CODE | -m http.server [port] | -m pip install NAME')
    const stdin = decodeBytesToUtf8(ctx.stdin)
    let program, argv, file
    if (!args.length || args[0] === '-') {
      program = stdin
      argv = ['-']
      file = '<stdin>'
    } else if (args[0] === '-c') {
      program = args[1]
      argv = ['-c', ...args.slice(2)]
      file = '<command>'
    } else {
      file = posix.resolve(ctx.cwd, args[0])
      location(ctx.cwd, file)
      program = await fs.readFile(file)
      argv = args
    }
    if (typeof program !== 'string') throw Error('Provide code after -c.')
    return interpret(program, {
      fs,
      cwd: ctx.cwd,
      stdin,
      argv,
      file,
      signal: ctx.signal,
      service,
      mounts: fs.getMounts().map(v => v.mountPoint),
    })
  }
  async function http(args, ctx) {
    let url,
      method = 'GET',
      body,
      dest
    const headers = {}
    for (let i = 0; i < args.length; i++) {
      const arg = args[i]
      if (['-o', '--output', '-O'].includes(arg)) dest = args[++i]
      else if (['-X', '--request'].includes(arg)) method = args[++i].toUpperCase()
      else if (['-I', '--head'].includes(arg)) method = 'HEAD'
      else if (['-d', '--data', '--data-raw'].includes(arg)) {
        body = args[++i]
        if (method === 'GET') method = 'POST'
      } else if (['-H', '--header'].includes(arg)) {
        const text = args[++i],
          colon = text.indexOf(':')
        if (colon < 1) throw Error('Expected a header name and value.')
        headers[text.slice(0, colon)] = text.slice(colon + 1).trim()
      } else if (!arg.startsWith('-')) url = arg
      else if (!/^-[sfSL]+$/.test(arg)) throw Error('Supported options include -o, -X, -H, -I and -d.')
    }
    if (!url) throw Error('Supply a public HTTP(S) URL.')
    const result = await service('http', { url, method, body, headers })
    if (dest) {
      location(ctx.cwd, dest)
      await fs.writeFile(posix.resolve(ctx.cwd, dest), result.body)
      return output(`HTTP ${result.status} · ${result.body.length} bytes saved to ${dest}`)
    }
    return {
      stdout:
        method === 'HEAD'
          ? 'HTTP ' + result.status + '\n' + JSON.stringify(result.headers)
          : Buffer.from(result.body).toString(),
      exitCode: result.status >= 400 ? 22 : 0,
      stderr: result.status >= 400 ? 'HTTP ' + result.status + '\n' : '',
    }
  }
  async function node(args, ctx) {
    if (['-v', '--version'].includes(args[0]))
      return output('Orion JS • QuickJS (portable Node-compatible subset)')
    const inline = ['-e', '--eval'].includes(args[0]) ? args[1] : undefined
    if (!args[0]) throw Error('Use node file.js or node -e code.')
    const files = await bundle(fs, ctx.cwd, inline === undefined ? args[0] : 'stdin.js', inline)
    const program = files.find(f => !f.css).text
    return exec('js-exec', ['-c', program, ...args.slice(inline === undefined ? 1 : 2)], ctx)
  }
  async function build(args, ctx) {
    const entry = args[0]
    const out = args.find(x => x.startsWith('--outfile='))?.slice(10) || 'dist/bundle.js'
    if (!entry) throw Error('Use esbuild main.tsx --bundle --outfile=dist/index.js')
    const files = await bundle(fs, ctx.cwd, entry, undefined, true)
    const dest = posix.resolve(ctx.cwd, out)
    location(ctx.cwd, out)
    await fs.mkdir(posix.dirname(dest), { recursive: true })
    for (const file of files)
      await fs.writeFile(file.css ? dest.replace(/(\.js)?$/, '.css') : dest, file.text)
    return output('Built ' + dest)
  }
  return [
    cmd('serve', serve),
    cmd('http-server', serve),
    cmd('python', python),
    cmd('python3', python),
    cmd('curl', http),
    cmd('wget', http),
    cmd('pip', (a, c) => install('pip', a, c)),
    cmd('pip3', (a, c) => install('pip', a, c)),
    cmd('npm', (a, c) => install('npm', a, c)),
    cmd('node', node),
    cmd('esbuild', build),
    ...['uname', 'systeminfo', 'sysinfo', 'uptime', 'nproc', 'free', 'arch', 'now'].map(name =>
      cmd(name, async args => output(await service('system', { name, flags: args.join(' ') }))),
    ),
  ]
}
