// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
function provider(id, name, url, models, protocol = 'chat', local = false) {
  return { id, name, url, models, protocol, local }
}
export const catalog = [
  provider('llama', 'llama.cpp', '', [], 'chat', true),
  provider('lmstudio', 'LM Studio', 'http://127.0.0.1:1234/v1', [], 'chat', true),
  provider('ollama', 'Ollama', 'http://127.0.0.1:11434/v1', [], 'chat', true),
  provider(
    'openai',
    'OpenAI',
    'https://api.openai.com/v1',
    [
      'gpt-6.3-astra',
      'gpt-6.2-sol',
      'gpt-6.1-terra',
      'gpt-6-luna',
      'gpt-5.5',
      'gpt-5.4',
      'gpt-5.4-mini',
      'gpt-5.4-nano',
    ],
    'responses',
  ),
  provider(
    'anthropic',
    'Anthropic',
    'https://api.anthropic.com/v1',
    [
      'claude-opus-5-6',
      'claude-sonnet-5-6',
      'claude-haiku-5-5',
      'claude-fable-5-2',
      'claude-opus-4-8',
      'claude-sonnet-4-6',
      'claude-haiku-4-5',
    ],
    'anthropic',
  ),
  provider('google', 'Google DeepMind', 'https://generativelanguage.googleapis.com/v1beta/openai', [
    'gemini-helium',
    'gemini-4-neon',
    'gemini-4-carbon',
    'gemini-4-hydrogen',
    'gemini-3.8-flash',
    'gemini-3.6-flash',
    'gemini-3.1-pro-preview',
    'gemini-2.5-flash',
  ]),
  provider(
    'xai',
    'xAI',
    'https://api.grok.com/v1',
    ['grok-4.7', 'grok-4.6', 'grok-4.5', 'grok-4.3'],
    'responses',
  ),
  provider('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', [
    'openrouter/auto',
    'openai/gpt-6.3-astra',
    'anthropic/claude-opus-5.6',
    'google/gemini-4-neon',
  ]),
  provider('deepseek', 'DeepSeek', 'https://api.deepseek.com', ['deepseek-v4-pro', 'deepseek-flash']),
  provider('alibaba', 'Alibaba Cloud', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', [
    'qwen4-max',
    'qwen3.8-max',
    'qwen-plus',
    'qwen-turbo',
    'qwen3-coder-plus',
  ]),
  provider('mistral', 'Mistral AI', 'https://api.mistral.ai/v1', [
    'mistral-large-latest',
    'mistral-small-latest',
    'codestral-latest',
  ]),
  provider('groq', 'Groq', 'https://api.groq.com/openai/v1', [
    'openai/gpt-oss-120b',
    'llama-3.3-70b-versatile',
  ]),
  provider('together', 'Together AI', 'https://api.together.xyz/v1', []),
  provider('fireworks', 'Fireworks AI', 'https://api.fireworks.ai/inference/v1', []),
  provider('cohere', 'Cohere', 'https://api.cohere.ai/compatibility/v1', []),
  provider('cerebras', 'Cerebras', 'https://api.cerebras.ai/v1', []),
  provider('moonshot', 'Moonshot AI', 'https://api.moonshot.ai/v1', []),
  provider('minimax', 'MiniMax', 'https://api.minimax.io/v1', []),
  provider('zai', 'Z.ai', 'https://api.z.ai/api/paas/v4', []),
  provider('nvidia', 'NVIDIA NIM', 'https://integrate.api.nvidia.com/v1', []),
  provider('huggingface', 'Hugging Face', 'https://router.huggingface.co/v1', []),
  provider('perplexity', 'Perplexity', 'https://api.perplexity.ai', ['sonar', 'sonar-pro']),
  provider('local', 'Local API', 'http://127.0.0.1:8080/v1', [], 'chat', true),
  provider('custom', 'Custom API', '', []),
]
export const providers = Object.fromEntries(catalog.map(p => [p.id, p]))
export const modes = { ask: 'Ask for approval', review: 'Approve for me', full: 'Full access' }
export const titleCase = s => (s ? String(s).replace(/(^|[\s-])\w/g, c => c.toUpperCase()) : '')
export function modelLabel(model, profile) {
  if (profile?.id === 'llama') return profile.models?.find(m => m.id === model)?.name || 'Choose GGUF'
  if (!model) return 'Select model'
  if (/^gpt-/.test(model)) return 'GPT-' + titleCase(model.slice(4).replaceAll('-', ' '))
  if (/^claude-/.test(model))
    return titleCase(model.replace(/(\d)-(\d)(?=-|$)/, '$1.$2').replaceAll('-', ' '))
  if (/^grok-|^gemini-/.test(model)) return titleCase(model.replaceAll('-', ' '))
  if (/^deepseek-/.test(model)) return 'DeepSeek ' + titleCase(model.slice(9).replaceAll('-', ' '))
  return model
}
export const efforts = {
  default: 'Auto',
  none: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
  on: 'On',
  1024: '1K tokens',
  4096: '4K tokens',
  8192: '8K tokens',
  16384: '16K tokens',
  32768: '32K tokens',
}
export function levels(providerId, model = '', override = 'auto') {
  const normal = ['low', 'medium', 'high'],
    plus = [...normal, 'xhigh'],
    all = [...plus, 'max']
  let values = []
  if (override === 'off') return []
  if (override === 'standard') values = normal
  else if (override === 'extended') values = ['none', 'minimal', ...all]
  else if (providerId === 'openai' || (providerId === 'custom' && /^gpt-/.test(model))) {
    if (/^gpt-6\.[23]-(astra|sol)/.test(model)) values = all
    else if (/^gpt-6/.test(model)) values = ['none', ...all]
    else if (/^gpt-5\.[2345]/.test(model)) values = ['none', ...plus]
    else if (/^gpt-5/.test(model)) values = ['minimal', ...normal]
    else if (/^o[134]/.test(model)) values = normal
  } else if (providerId === 'anthropic' || (providerId === 'custom' && model.startsWith('claude-'))) {
    if (/-(5|6)-|-4-[789]/.test(model)) values = all
    else if (model.includes('-4-6')) values = [...normal, 'max']
  } else if (providerId === 'xai') {
    if (/^grok-4\.[67]/.test(model)) values = plus
    else if (model.startsWith('grok-4.3')) values = ['none', ...normal]
    else if (model.startsWith('grok-4.5')) values = normal
  } else if (providerId === 'google') {
    if (model.includes('helium')) values = ['minimal', ...plus]
    else if (/4-(neon|hydrogen)/.test(model)) values = plus
    else if (/3\.[156]-flash/.test(model)) values = ['minimal', ...normal]
    else if (model.startsWith('gemini')) values = normal
  } else if (providerId === 'openrouter') values = ['none', 'minimal', ...all]
  else if (providerId === 'deepseek') values = ['none', 'low', 'high', 'max']
  else if (providerId === 'alibaba' && /^qwen[34]|^qwen-(plus|turbo)/i.test(model))
    values = ['none', '1024', '4096', '8192', '16384', '32768']
  else if (model.includes('gpt-oss')) values = normal
  else if (
    ['ollama', 'llama', 'lmstudio', 'local'].includes(providerId) &&
    /qwen3|qwen4|deepseek-r1|glm-4/i.test(model)
  )
    values = ['none', 'on']
  return values.length ? ['default', ...values] : []
}
export function normalizeURL(input, local = false) {
  let url
  try {
    url = new URL(input)
  } catch {
    throw Error('Enter a valid API base URL.')
  }
  const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)
  if (local && !loopback)
    throw Error('Local providers must use a loopback address. For a remote server, use Custom API.')
  if (
    !(url.protocol === 'https:' || (loopback && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error('Use HTTPS or a loopback HTTP URL without credentials, queries or fragments.')
  if (url.hostname === 'localhost') url.hostname = '127.0.0.1'
  return url.href.replace(/\/+$/, '').replace(/\/(chat\/completions|responses|messages|models)$/, '')
}
export function validModel(s) {
  return typeof s === 'string' && s.length > 0 && s.length <= 280 && !/[\0-\x1f\x7f]/.test(s)
}
