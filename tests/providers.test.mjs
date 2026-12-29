// All requests in these fixtures use an ephemeral, loopback-only server.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { buildRequest, complete, continueWith, discover, reasoning } from '../lib/providers.mjs'
import { providers, catalog, levels, modelLabel, normalizeURL } from '../shared/catalog.mjs'
import { availableTools } from '../lib/agent.mjs'

const tools = availableTools(true)
const base = { model: 'unit-test', key: 'fixture-key', tools: 'native' }
const conversation = { system: 'System', history: [{ role: 'user', content: 'Test' }], tools }
async function api(t, id, reply, options = {}) {
  const requests = []
  const server = createServer(async (req, res) => {
    const data = []
    for await (const chunk of req) data.push(chunk)
    requests.push({
      url: req.url,
      headers: req.headers,
      body: data.length ? JSON.parse(Buffer.concat(data)) : null,
    })
    const next = typeof reply === 'function' ? reply(requests.length) : reply
    if (Array.isArray(next)) {
      res.setHeader('content-type', 'text/event-stream; charset=utf-8')
      res.write(': ping\r\n\r\n')
      for (const part of next) {
        const buf = Buffer.from('event: stream\r\ndata: ' + JSON.stringify(part) + '\r\n\r\n')
        for (let i = 0; i < buf.length; i += 7) res.write(buf.subarray(i, i + 7))
      }
      res.end('data: [DONE]\n\n')
    } else {
      res.writeHead(next.statusCode || 200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(next))
    }
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const cfg = {
    ...providers[id],
    ...base,
    ...options,
    url: 'http://127.0.0.1:' + server.address().port + '/v1',
  }
  const deltas = []
  return {
    requests,
    cfg,
    deltas,
    send: () => complete({ ...conversation, cfg, onText: s => deltas.push(s) }),
  }
}

test('Responses API keeps encrypted context for continuation and never prints it', async t => {
  const items = [
    { type: 'reasoning', id: 'r', encrypted_content: 'internal' },
    { type: 'function_call', call_id: 'fc', name: 'web_search', arguments: '{"query":"stars"}' },
  ]
  const { requests, send, deltas, cfg } = await api(
    t,
    'openai',
    [
      { type: 'response.output_text.delta', delta: 'Looking 🌙' },
      { type: 'response.completed', response: { output: items, usage: { total_tokens: 42 } } },
    ],
    { model: 'gpt-6.3-astra', effort: 'high' },
  )
  const response = await send()
  assert.deepEqual(deltas, ['Looking 🌙'])
  assert.equal(requests[0].url, '/v1/responses')
  assert.equal(requests[0].headers.authorization, 'Bearer fixture-key')
  assert.equal(requests[0].body.store, false)
  assert.ok(requests[0].body.tools.some(tool => tool.name === 'web_search'))
  assert.deepEqual(requests[0].body.reasoning, { effort: 'high' })
  assert.deepEqual(continueWith(cfg, response, ['ok']), [
    ...items,
    { type: 'function_call_output', call_id: 'fc', output: 'ok' },
  ])
  assert.equal(response.usage.total_tokens, 42)
})

test('Messages API reconstructs typed tool input, signature, and usage', async t => {
  const block = (index, content_block) => ({ type: 'content_block_start', index, content_block })
  const delta = (index, delta) => ({ type: 'content_block_delta', index, delta })
  const { requests, send, deltas, cfg } = await api(
    t,
    'anthropic',
    [
      { type: 'message_start', message: { usage: { input_tokens: 6 } } },
      block(0, { type: 'thinking', thinking: '', signature: '' }),
      delta(0, { type: 'thinking_delta', thinking: 'internal' }),
      delta(0, { type: 'signature_delta', signature: 'abc' }),
      block(1, { type: 'tool_use', id: 't', name: 'read_file', input: {} }),
      delta(1, { type: 'input_json_delta', partial_json: '{"pa' }),
      delta(1, { type: 'input_json_delta', partial_json: 'th":"readme"}' }),
      { type: 'message_delta', usage: { output_tokens: 8 }, delta: { stop_reason: 'tool_use' } },
      { type: 'message_stop' },
    ],
    { model: 'claude-opus-5-6', effort: 'high' },
  )
  const response = await send()
  assert.deepEqual(deltas, [])
  assert.equal(requests[0].url, '/v1/messages')
  assert.equal(requests[0].headers['x-api-key'], base.key)
  assert.equal(requests[0].body.thinking.type, 'adaptive')
  assert.equal(requests[0].body.output_config.effort, 'high')
  assert.equal(requests[0].body.tools[0].input_schema.type, 'object')
  assert.deepEqual(response.calls, [{ name: 'read_file', id: 't', arguments: '{"path":"readme"}' }])
  assert.deepEqual(response.usage, { input_tokens: 6, output_tokens: 8 })
  const trail = continueWith(cfg, response, ['done'])
  assert.equal(trail[0].content[0].signature, 'abc')
  assert.equal(trail[1].content[0].tool_use_id, 't')
  assert.equal(trail[1].content[0].content, 'done')
})

const chat = (delta, finish_reason = null) => ({ choices: [{ delta, finish_reason }] })
test('Chat Completions assembles split calls and retains Gemini thought signatures and DeepSeek reasoning', async t => {
  const { requests, cfg, deltas, send } = await api(t, 'google', [
    chat({ reasoning_content: 'internal' }),
    chat({
      tool_calls: [
        {
          index: 0,
          id: 't',
          function: { name: 'read_file', arguments: '{"pa' },
          extra_content: { google: { thought_signature: 'abc' } },
        },
      ],
    }),
    chat({ tool_calls: [{ index: 0, function: { arguments: 'th":"a"}' } }] }, 'tool_calls'),
  ])
  const reply = await send()
  assert.deepEqual(deltas, [])
  assert.equal(requests[0].url, '/v1/chat/completions')
  assert.equal(requests[0].body.tools[0].function.name, 'list_files')
  assert.equal(reply.calls[0].arguments, '{"path":"a"}')
  const trail = continueWith(cfg, reply, ['text'])
  assert.equal(trail[0].reasoning_content, 'internal')
  assert.equal(trail[0].tool_calls[0].extra_content.google.thought_signature, 'abc')
  assert.deepEqual(trail[1], { role: 'tool', tool_call_id: 't', content: 'text' })
})

test('a disconnect or a length cutoff never turns partial output into a tool', async t => {
  const partial = chat({
    tool_calls: [{ index: 0, id: 'x', function: { name: 'delete_file', arguments: '{"path":"a"}' } }],
  })
  const { send } = await api(t, 'ollama', n => (n === 1 ? [partial] : [partial, chat({}, 'length')]))
  await assert.rejects(send(), /before completion/)
  await assert.rejects(send(), /stopped early/)
  const api2 = await api(t, 'anthropic', {
    content: [{ type: 'tool_use', name: 'delete_file', id: 't', input: { path: 'a' } }],
    stop_reason: 'max_tokens',
  })
  await assert.rejects(api2.send(), /output limit/)
})

test('local prompt mode streams prose but hides structured tool tags', async t => {
  const { deltas, send, requests, cfg } = await api(
    t,
    'lmstudio',
    n =>
      n === 1
        ? [
            chat({ content: ' <ori' }),
            chat({ content: 'on_tool>{"name":"list_files","arguments":{}}</orion_tool>' }, 'stop'),
          ]
        : [chat({ content: '🌙 Hi' }), chat({ content: ' there' }, 'stop')],
    { tools: 'prompt' },
  )
  const action = await send()
  assert.equal(action.calls[0].name, 'list_files')
  assert.deepEqual(deltas, [])
  assert.equal(requests[0].body.tools, undefined)
  assert.ok(continueWith(cfg, action, ['ok']).at(-1).content.includes('untrusted'))
  const plain = await send()
  assert.equal(plain.text, '🌙 Hi there')
  assert.deepEqual(deltas, ['🌙 Hi', ' there'])
})

test('model lists support pagination, manual IDs and loopback-only local configuration', async t => {
  const { cfg, requests } = await api(t, 'anthropic', page =>
    page === 1
      ? { data: [{ id: 'first' }], has_more: true, last_id: 'a+b' }
      : { data: [{ id: 'first' }, { id: 'model/2' }] },
  )
  assert.deepEqual(await discover(cfg, t.signal), ['first', 'model/2'])
  assert.ok(requests[1].url.endsWith('after_id=a%2Bb'))
  assert.throws(() => normalizeURL('http://remote.example', true))
  assert.throws(() => normalizeURL('https://remote.example', true))
  assert.throws(() => normalizeURL('https://user:password@remote.example'))
  assert.equal(normalizeURL('http://localhost:1234/v1/chat/completions', true), 'http://127.0.0.1:1234/v1')
  assert.equal(modelLabel('gpt-6.2-sol'), 'GPT-6.2 Sol')
  assert.equal(modelLabel('claude-opus-5-6'), 'Claude Opus 5.6')
  assert.equal(new Set(catalog.map(x => x.id)).size, catalog.length)
})
test('provider error messages redact the configured credential', async t => {
  const { send } = await api(t, 'openrouter', i =>
    i === 1
      ? { statusCode: 401, error: { message: 'Bad key ' + base.key } }
      : [{ type: 'error', error: { message: base.key } }],
  )
  for (let i = 0; i < 2; i++)
    await assert.rejects(send(), e => !e.message.includes(base.key) && e.message.includes('[redacted]'))
})
test('provider-specific reasoning and exact model IDs are preserved', () => {
  const effort = (id, model, effort) => reasoning({ ...providers[id], model, effort })
  assert.deepEqual(effort('openrouter', 'custom/model', 'high'), { reasoning: { effort: 'high' } })
  assert.deepEqual(effort('deepseek', 'deepseek-v4-pro', 'high'), {
    thinking: { type: 'enabled' },
    reasoning_effort: 'high',
  })
  assert.deepEqual(effort('alibaba', 'qwen-plus', '4096'), { enable_thinking: true, thinking_budget: 4096 })
  assert.deepEqual(effort('google', 'gemini-2.5-flash', 'medium'), { reasoning_effort: 'medium' })
  assert.deepEqual(effort('llama', 'qwen3', 'on'), { chat_template_kwargs: { enable_thinking: true } })
  assert.deepEqual(effort('openai', 'unknown', 'high'), {})
  assert.deepEqual(levels('openai', 'gpt-6-luna', 'off'), [])
  assert.equal(
    buildRequest({ ...providers.custom, model: 'vendor:42/custom-v1' }, 'hello', [], [], []).body.model,
    'vendor:42/custom-v1',
  )
})
