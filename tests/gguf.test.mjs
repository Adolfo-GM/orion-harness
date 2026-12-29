import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inspectGGUF, Llama } from '../lib/llama.mjs'

test(
  'bundled llama.cpp loads a real GGUF offline and requires its private key',
  { skip: !process.env.ORION_TEST_GGUF },
  async t => {
    const model = inspectGGUF(process.env.ORION_TEST_GGUF)
    const llama = new Llama(process.env.ORION_TEST_BIN)
    t.after(() => llama.stop())
    const cfg = await llama.use(model, 4096, t.signal)
    assert.equal(llama.status.state, 'ready')
    const body = JSON.stringify({
      model: cfg.model,
      messages: [{ role: 'user', content: 'What is 2 plus 2? Reply with one digit.' }],
      max_tokens: 24,
      temperature: 0,
      stream: false,
    })
    const call = key =>
      fetch(cfg.url + '/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body,
        signal: t.signal,
      })
    const refused = await call('wrong')
    assert.equal(refused.status, 401)
    const res = await call(cfg.key)
    const data = await res.json()
    assert.equal(res.status, 200, JSON.stringify(data))
    const text = data.choices[0].message.content
    assert.ok(text?.length > 0)
    t.diagnostic('GGUF completion: ' + text.slice(0, 90))
    llama.stop()
    assert.equal(llama.status.state, 'idle')
  },
)
