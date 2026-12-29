// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
import { parentPort, workerData } from 'node:worker_threads'
import { posix } from 'node:path'
import { parseCommand, commandNames, utilities, helpText } from './language.mjs'
import { Bash, MountableFs, defineCommand } from 'just-bash'
import { orionCommands } from './commands.mjs'

// Only numeric mounts cross this boundary. Python uses Orion’s interpreter and JS uses a WASM guest.
// Never use child_process, host shells, host env passthrough or host Python here.
const pending = new Map()
let next = 0
function mount(folder) {
  const obj = {
    resolvePath: (base, file) => posix.resolve('/', base, file),
    getAllPaths: () => [],
  }
  const methods = [
    'readFile',
    'readFileBytes',
    'readFileBuffer',
    'writeFile',
    'appendFile',
    'exists',
    'stat',
    'mkdir',
    'createExclusive',
    'readdir',
    'readdirWithFileTypes',
    'rm',
    'cp',
    'mv',
    'chmod',
    'symlink',
    'link',
    'readlink',
    'lstat',
    'realpath',
    'utimes',
  ]
  for (const method of methods)
    obj[method] = (...args) =>
      new Promise((resolve, reject) => {
        const id = ++next
        pending.set(id, { resolve, reject })
        parentPort.postMessage({ type: 'fs', id, folder, method, args })
      })
  return { mountPoint: '/work/' + folder, filesystem: obj }
}
const fs = new MountableFs({ mounts: Array.from({ length: workerData.folders }, (_, i) => mount(i + 1)) })
await fs.mkdir('/work', { recursive: true })
const service = (name, args) =>
  new Promise((resolve, reject) => {
    const id = ++next
    pending.set(id, { resolve, reject })
    parentPort.postMessage({ type: 'service', id, name, args })
  })
const limits = {
  maxExecutionTimeMs: 90000,
  maxPythonTimeoutMs: 60000,
  maxJsTimeoutMs: 60000,
  maxTraversalEntries: 50000,
  maxCommandCount: 5000,
  maxLoopIterations: 10000,
  maxOutputSize: 262144,
  maxSourceBytes: 1048576,
  maxFileSystemBytes: 67108864,
}
// Capture bytes at the utility boundary, before a command's terminal
// representation can lose information. No model-provided text is parsed
// by the utility engine. Only the exact allowlisted name enters this shim.
let captured
const capture = defineCommand('orion-capture', async (_args, ctx) => {
  captured = Buffer.from(ctx.stdin, 'latin1')
  return { stdout: '', stderr: '', exitCode: 0 }
})
const shell = new Bash({
  cwd: '/work/1',
  fs,
  env: { HOME: '/work/1', USER: 'orion', PWD: '/work/1', TZ: workerData.tz },
  javascript: true,
  commands: utilities,
  executionLimitProfile: 'hardened',
  executionLimits: limits,
  customCommands: [...orionCommands(fs, service, limits), capture],
})
// Bash seeds a synthetic /bin and /etc at construction. Freeze its backing
// memory filesystem afterwards. A typo in a destination must fail visibly,
// even if it would only have created a throwaway, in-memory file.
const denyOutside = () => {
  throw Object.assign(Error('Write inside /work/<folder> only.'), { code: 'EACCES' })
}
for (const method of [
  'writeFile',
  'writeFileSync',
  'mkdir',
  'mkdirSync',
  'createExclusive',
  'appendFile',
  'cp',
  'mv',
  'rm',
  'chmod',
  'utimes',
  'symlink',
  'link',
]) {
  if (typeof fs.baseFs[method] === 'function') fs.baseFs[method] = denyOutside
}
let cwd = '/work/1'
const history = []
const textResult = out => ({ stdout: out + '\n', stderr: '', exitCode: 0 })
async function runScript(data) {
  const cmds = parseCommand(data.command)
  let stdout = '',
    stderr = '',
    pipe = Buffer.alloc(0),
    exitCode = 0,
    skipPipe = false
  history.push(data.command)
  if (history.length > 100) history.shift()
  for (const { words, op, output, input, append } of cmds) {
    const [name, ...args] = words
    if (op !== '|') {
      stdout += pipe.toString()
      pipe = Buffer.alloc(0)
      skipPipe = (op === '&&' && exitCode !== 0) || (op === '||' && exitCode === 0)
    }
    if (skipPipe) continue
    if (!commandNames.has(name))
      throw Error(name + ': unavailable in this project terminal. Type help for commands.')
    const stdin = input
      ? Buffer.from(await fs.readFileBuffer(posix.resolve(cwd, input)))
      : op === '|'
        ? pipe
        : Buffer.from(data.stdin)
    captured = undefined
    let result
    if (name === 'cd') {
      const dest = posix.resolve(cwd, args[0] || '/work/1')
      if (!/^\/work\/[1-9]\d*(\/|$)/.test(dest) || !(await fs.stat(dest)).isDirectory)
        throw Error('Choose a directory in /work/<folder>.')
      cwd = dest
      result = { stdout: '', stderr: '', exitCode: 0 }
    } else if (name === 'help')
      result = textResult(args[0] === 'all' ? [...commandNames].sort().join(' ') : helpText)
    else if (name === 'which')
      result = textResult(
        args
          .filter(x => commandNames.has(x))
          .map(x => '/bin/' + x)
          .join('\n'),
      )
    else if (name === 'history') result = textResult(history.join('\n'))
    else if (name === 'whoami') result = textResult('orion')
    else
      result = await shell.exec(name + ' | orion-capture; exit ${PIPESTATUS[0]}', {
        args,
        cwd,
        env: { PWD: cwd },
        stdin: stdin.toString('latin1'),
        stdinKind: 'bytes',
        signal: current.signal,
      })
    pipe = captured ?? Buffer.from(result.stdout)
    stderr += result.stderr
    exitCode = result.exitCode
    if (output) {
      const file = posix.resolve(cwd, output)
      if (!/^\/work\/[1-9]\d*\//.test(file)) throw Error('Redirection must target a project file.')
      await fs[append ? 'appendFile' : 'writeFile'](file, pipe)
      pipe = Buffer.alloc(0)
    }
    if (stdout.length + pipe.length + stderr.length > 524288) throw Error('Terminal output limit exceeded.')
  }
  return { stdout: stdout + pipe.toString(), stderr, exitCode }
}
let current
parentPort.on('message', async data => {
  if (data.type === 'fs') {
    const waiter = pending.get(data.id)
    pending.delete(data.id)
    if (data.error) waiter?.reject(Object.assign(new Error(data.error), { code: data.code }))
    else waiter?.resolve(data.result)
    return
  }
  if (data.type === 'cancel') {
    current?.abort()
    return
  }
  if (data.type !== 'run' || current) return
  current = new AbortController()
  try {
    if (data.folder) cwd = '/work/' + data.folder
    const result = await runScript(data)
    parentPort.postMessage({
      type: 'done',
      cwd,
      exit: result.exitCode,
      out: result.stdout.slice(0, 262144),
      err: result.stderr.slice(0, 65536),
    })
  } catch (e) {
    parentPort.postMessage({ type: 'done', cwd, exit: 1, out: '', err: e.message })
  } finally {
    current = undefined
  }
})
