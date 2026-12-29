// Optional integration test for an instruction-tuned, tool-capable GGUF.
// Pass a model by path. This never copies a model into the build or the fixture.
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { inspectGGUF, Llama } from '../lib/llama.mjs'
import { runAgent } from '../lib/agent.mjs'
import { Project, pickRoot } from '../lib/scope.mjs'
import { Terminal } from '../lib/terminal.mjs'

test(
  'an offline GGUF can request and complete a real file action',
  { skip: !process.env.ORION_AGENT_GGUF, timeout: 240000 },
  async t => {
    const llama = new Llama(process.env.ORION_TEST_BIN)
    const parent = fileURLToPath(new URL('../', import.meta.url))
    const tmp = fs.mkdtempSync(path.join(parent, '.test-local-agent-'))
    const project = new Project([pickRoot(tmp)])
    const terminal = new Terminal(project)
    t.after(() => {
      terminal.close()
      llama.stop()
      assert.equal(path.dirname(tmp), path.resolve(parent))
      fs.rmSync(tmp, { recursive: true, force: true })
    })
    const model = inspectGGUF(process.env.ORION_AGENT_GGUF)
    const connection = await llama.use(model, 8192, t.signal)
    const task =
      'Use create_file once to create the file star.txt in project folder 1 with the exact text ORION. After the tool returns, reply Done. No other operations.'
    const cfg = {
      ...connection,
      context: 8192,
      local: true,
      modelName: model.name,
      tools: process.env.ORION_AGENT_FORMAT || 'prompt',
      stream: true,
    }
    const approved = []
    await runAgent({
      project,
      terminal,
      task,
      cfg,
      mode: 'ask',
      online: false,
      signal: t.signal,
      messages: [{ role: 'user', text: task }],
      ask: async record => {
        const ok =
          record.name === 'create_file' &&
          record.args.path === 'star.txt' &&
          record.args.content.trim() === 'ORION' &&
          !approved.length
        if (ok) approved.push(record.name)
        return { allow: ok, reason: 'Only the exact test file is permitted by this fixture.' }
      },
      emit: ({ message }) => {
        if (message)
          t.diagnostic(
            [message.role, message.name, message.status, message.text?.slice(0, 200)]
              .filter(Boolean)
              .join(' '),
          )
      },
    })
    assert.deepEqual(approved, ['create_file'])
    assert.equal((await project.read(1, 'star.txt')).text.trim(), 'ORION')
  },
)
