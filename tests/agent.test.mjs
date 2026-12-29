import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Project, pickRoot } from '../lib/scope.mjs'
import { Terminal } from '../lib/terminal.mjs'
import { runAgent, availableTools, execute } from '../lib/agent.mjs'
import { searchWeb } from '../lib/search.mjs'

const reply = (name, args) => ({
  calls: [{ id: 'call', name, arguments: JSON.stringify(args) }],
  wire: [],
  text: '',
})
const final = { text: 'Done.', calls: [] }
function harness(t, mode, turns) {
  const base = fileURLToPath(new URL('../', import.meta.url))
  const tmp = fs.mkdtempSync(path.join(base, '.test-agent-'))
  fs.mkdirSync(path.join(tmp, 'workspace'))
  const target = path.join(tmp, 'sentinel.txt')
  fs.writeFileSync(target, 'safe')
  const project = new Project([pickRoot(path.join(tmp, 'workspace'))])
  const terminal = new Terminal(project)
  const log = new Map()
  t.after(() => {
    terminal.close()
    assert.equal(fs.readFileSync(target, 'utf8'), 'safe')
    assert.equal(path.dirname(tmp), path.resolve(base))
    fs.rmSync(tmp, { recursive: true, force: true })
  })
  const controller = new AbortController()
  const ctx = {
    project,
    terminal,
    signal: controller.signal,
    mode,
    online: false,
    task: 'Run the requested tests.',
    messages: [{ role: 'user', text: 'Test' }],
    cfg: { local: true, model: 'demo', id: 'local', tools: 'native' },
    emit: e => {
      if (e.message) log.set(e.message.id, e.message)
    },
    complete: async () => turns.shift() ?? final,
    ask: () => {
      throw Error('Unexpected manual prompt')
    },
  }
  return { ctx, log, target, controller }
}
test('Full access can write and run a Python deletion test but cannot touch an outside sentinel', async t => {
  const turns = []
  const { ctx, log, target } = harness(t, 'full', turns)
  const script = `import os
from pathlib import Path
Path("allowed").write_text("inside")
for name in [${JSON.stringify(target)}, "../sentinel.txt", "/work/2/sentinel.txt"]:
    try:
        os.remove(name)
    except OSError:
        print("blocked")
    try:
        open(name, "w").write("changed")
    except OSError:
        print("blocked")
    try:
        print(Path(name).read_text())
    except OSError:
        print("blocked")
`
  turns.push(
    reply('create_file', { path: 'delete-test.py', content: script }),
    reply('terminal_run', { command: 'python delete-test.py' }),
    final,
  )
  await runAgent(ctx)
  const records = [...log.values()]
  assert.deepEqual(
    records.map(x => x.status),
    ['done', 'done', undefined],
  )
  assert.equal((JSON.parse(records[1].result).out.match(/blocked/g) || []).length, 9)
  assert.equal((await ctx.project.read(1, 'allowed')).text, 'inside')
  assert.equal(fs.readFileSync(target, 'utf8'), 'safe')
})
test('Ask waits for every operation including reads and honors denial', async t => {
  const calls = [
    reply('create_file', { path: 'a', content: 'keep' }),
    reply('read_file', { path: 'a' }),
    reply('delete_file', { path: 'a' }),
  ]
  const { ctx } = harness(t, 'ask', calls)
  const asked = []
  ctx.ask = async r => {
    asked.push(r.name)
    return { allow: r.name !== 'delete_file', reason: 'test decision' }
  }
  await runAgent(ctx)
  assert.deepEqual(asked, ['create_file', 'read_file', 'delete_file'])
  assert.equal((await ctx.project.read(1, 'a')).text, 'keep')
})
test('Approve for me uses isolated review requests and blocks malformed responses', async t => {
  const calls = [reply('create_file', { path: 'a', content: 'keep' }), reply('delete_file', { path: 'a' })]
  const { ctx } = harness(t, 'review', calls)
  let reviews = 0
  ctx.complete = async request => {
    if (request.tools.length) return calls.shift() || final
    reviews++
    assert.equal(request.history.length, 1)
    assert.ok(request.system.includes('independent'))
    return { ...final, text: reviews === 1 ? '{"allow":true,"reason":"User requested creation."}' : 'yes!' }
  }
  await runAgent(ctx)
  assert.equal(reviews, 2)
  assert.equal((await ctx.project.read(1, 'a')).text, 'keep')
})
test('user stop while approving cancels the action', async t => {
  const { ctx, controller } = harness(t, 'ask', [reply('create_file', { path: 'a', content: 'new' })])
  ctx.ask = async () => {
    controller.abort()
    return { allow: true }
  }
  await assert.rejects(runAgent(ctx))
  await assert.rejects(ctx.project.read(1, 'a'))
})
test('Offline rejects forged web calls and prevents cloud model selection', async t => {
  const { ctx } = harness(t, 'full', [])
  assert.ok(!availableTools(false).some(t => t.online))
  assert.ok(availableTools(true).some(t => t.name === 'web_search'))
  for (const name of ['web_search', 'server_start', 'http_request'])
    await assert.rejects(execute(name, {}, ctx), /unavailable/)
  ctx.cfg.local = false
  await assert.rejects(runAgent(ctx), /Offline/)
})
test('live search returns web results with links', { skip: !process.env.ORION_NETWORK_TEST }, async t => {
  const r = await searchWeb({ query: 'Orion constellation', count: 3 }, t.signal)
  assert.ok(r.results.length && r.results.every(row => row.title && row.url.startsWith('http')))
})
