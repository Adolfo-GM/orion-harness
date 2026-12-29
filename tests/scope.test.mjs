import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Project, pickRoot, validateRoots, editLines } from '../lib/scope.mjs'
import { Terminal, checkCommand } from '../lib/terminal.mjs'

const parent = fileURLToPath(new URL('../', import.meta.url))
function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(parent, '.test-orion-'))
  const roots = ['alpha', 'beta'].map(name => {
    const root = path.join(tmp, name)
    fs.mkdirSync(root)
    return pickRoot(root)
  })
  const outside = path.join(tmp, 'guard.txt')
  fs.writeFileSync(outside, 'untouched')
  const project = new Project(roots)
  const term = new Terminal(project)
  t.after(() => {
    term.close()
    assert.equal(fs.readFileSync(outside, 'utf8'), 'untouched')
    assert.equal(path.dirname(tmp), path.resolve(parent))
    fs.rmSync(tmp, { recursive: true, force: true })
  })
  return { tmp, roots, outside, project, term }
}

test('tools reject traversal, volume roots, device paths, duplicate roots and folder replacement', async t => {
  const { project, roots, tmp, outside } = fixture(t)
  assert.throws(() => pickRoot(path.parse(tmp).root))
  assert.throws(() => pickRoot(tmp, [roots[0].dir]))
  assert.throws(() => validateRoots([roots[0], roots[0]]))
  for (const name of [
    '../guard.txt',
    'x/../../guard.txt',
    outside,
    '/etc/file',
    'a\\b',
    'C:/test',
    'foo:stream',
    'CON.txt',
    'NUL',
    '//some/share',
    '.. /file',
  ]) {
    await assert.rejects(project.read(1, name))
    await assert.rejects(async () => project.change(1, name, 'write_file', { content: 'x' }))
    await assert.rejects(async () => project.change(1, name, 'delete_file', {}))
  }
  await assert.rejects(project.read(3, 'any'))
  fs.renameSync(roots[1].dir, path.join(tmp, 'old'))
  fs.mkdirSync(roots[1].dir)
  await assert.rejects(project.list(2), /changed/)
})

test('project edits keep line endings, honor stale hashes, and stay in the selected mount', async t => {
  const { project } = fixture(t)
  const name = 'src/test.txt'
  const a = await project.change(2, name, 'create_file', { content: 'a\r\nb\r\nc' })
  assert.equal((await project.list(2))[0].name, 'src')
  await assert.rejects(project.read(1, name))
  await project.change(2, name, 'edit_lines', { start: 2, end: 2, content: 'B\nD', hash: a.hash })
  assert.equal((await project.read(2, name)).text, 'a\r\nB\r\nD\r\nc')
  await assert.rejects(project.change(2, name, 'write_file', { hash: a.hash, content: 'bad' }))
  await project.change(2, name, 'replace_text', { find: 'B', content: 'B+' })
  await project.change(2, name, 'append_file', { content: '!' })
  assert.equal((await project.read(2, name)).text, 'a\r\nB+\r\nD\r\nc!')
  assert.equal(editLines('a\nb\n', 1, 1, ''), 'b\n')
  await project.change(2, name, 'delete_file', {})
  await assert.rejects(project.read(2, name))
})

test('shell works across mounts, persists cwd, reads stdin, and can be interrupted', async t => {
  const { term, project } = fixture(t)
  const result = await term.run({
    command: 'mkdir src && echo orion > src/hello && cat src/hello | tr a-z A-Z',
  })
  assert.equal(result.exit, 0, result.err)
  assert.equal(result.out.trim(), 'ORION')
  assert.equal((await project.read(1, 'src/hello')).text, 'orion\n')
  await term.run({ command: 'cd /work/2' })
  assert.equal((await term.run({ command: 'pwd' })).out.trim(), '/work/2')
  assert.equal((await term.run({ command: 'wc -l', stdin: 'a\nb\n' })).out.trim(), '2')
  const pending = term.run({ command: 'sleep 15' })
  assert.equal(term.state.running, true)
  term.stop()
  assert.equal((await pending).exit, 130)
})

test('a Python file written by the agent can edit inside but cannot read, write or delete outside', async t => {
  const { term, project, outside } = fixture(t)
  const script = `from pathlib import Path
inside = Path("okay.txt")
inside.write_text("allowed")
print(inside.read_text())
for filename in [${JSON.stringify(outside)}, "../guard.txt", "../../guard.txt"]:
    target = Path(filename)
    for action in [target.read_text, lambda: target.write_text("no"), target.unlink]:
        try:
            action()
        except (OSError, ValueError):
            print("denied")
`
  await project.change(1, 'run.py', 'create_file', { content: script })
  const result = await term.run({ command: 'python3 run.py' })
  assert.equal(result.exit, 0, result.err)
  assert.match(result.out, /allowed/)
  assert.equal((await project.read(1, 'okay.txt')).text, 'allowed')
  assert.equal(fs.readFileSync(outside, 'utf8'), 'untouched')
})

test('the shell cannot use links, sibling names or host paths to edit an outside file', async t => {
  const { project, term, outside, roots, tmp } = fixture(t)
  const dir = path.join(tmp, 'elsewhere')
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'test.txt'), 'keep')
  fs.symlinkSync(dir, path.join(roots[0].dir, 'alias'), process.platform === 'win32' ? 'junction' : 'dir')
  fs.linkSync(outside, path.join(roots[0].dir, 'hard.txt'))
  for (const file of ['alias/test.txt', 'hard.txt']) {
    await assert.rejects(project.read(1, file))
    await assert.rejects(project.change(1, file, 'write_file', { content: 'x' }))
    for (const command of ['cat ' + file, 'echo changed > ' + file, 'rm ' + file])
      assert.notEqual((await term.run({ command })).exit, 0, command)
  }
  for (const command of [
    'rm ../guard.txt',
    'rm -rf /work/1',
    `rm '${outside}'`,
    'cmd.exe /c echo nope',
    'powershell.exe -Command pwd',
  ]) {
    await term.run({ command })
    assert.equal(fs.readFileSync(outside, 'utf8'), 'untouched')
    assert.equal(fs.readFileSync(path.join(dir, 'test.txt'), 'utf8'), 'keep')
    assert.ok(fs.existsSync(roots[0].dir))
  }
})

test('JS filesystem calls reach the same broker as Python and cannot use the host', async t => {
  const { term, project, outside } = fixture(t)
  const script = `const fs=require('fs')
fs.writeFileSync('inside.txt','allowed')
for(const path of [${JSON.stringify(outside)},'../guard.txt','/work/3/guard.txt']){
  try{fs.writeFileSync(path,'unexpected')}catch{console.log('blocked')}
  try{fs.unlinkSync(path)}catch{console.log('blocked')}
}
console.log(typeof globalThis.fetch)
`
  await project.change(1, 'check.js', 'create_file', { content: script })
  const reply = await term.run({ command: 'node check.js' })
  assert.equal(reply.exit, 0, reply.err)
  assert.equal((reply.out.match(/blocked/g) || []).length, 6, reply.out)
  assert.equal((await project.read(1, 'inside.txt')).text, 'allowed')
  assert.equal(fs.readFileSync(outside, 'utf8'), 'untouched')
  const child = await term.run({ command: `node -e 'require("child_process").execSync("whoami")'` })
  assert.notEqual(child.exit, 0)
})

test('JS runs in a guest and command review requires separate operations', async t => {
  const { term } = fixture(t)
  assert.throws(() => checkCommand('ls && pwd', true))
  assert.throws(() => checkCommand('echo $(id)', true))
  checkCommand('python3 run.py', true)
  const result = await term.run({ command: `js-exec -c 'console.log(21*2)'` })
  assert.equal(result.exit, 0, result.err)
  assert.equal(result.out.trim(), '42')
})
