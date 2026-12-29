import {
  $,
  $$,
  i,
  btn,
  ib,
  esc,
  modal,
  modalHead,
  closeModal,
  toast,
  safe,
  on,
  input,
  select,
  selectRow,
  label,
  small,
  ipc,
} from './ui.mjs'
import { state, chat, settings, update, configure, chatArgs, currentRun, fmtSize } from './state.mjs'
import { catalog, providers, modelLabel } from '../shared/catalog.mjs'

const badge = (id, size = '') =>
  `<span class="badge ${size}">${i(id === 'llama' ? 'MoonStar' : id === 'ollama' ? 'Box' : providers[id].local ? 'Cpu' : 'Cloud', 16)}</span>`
const canUse = a => a.ready && (settings.online || a.local)
let modelRows = [],
  rowLimit = 200
const modelOptions = () => {
  const q = $('#filterModels').value.trim().toLowerCase()
  const filter = $('#typeFilter').value
  const group = catalog
    .slice()
    .sort((a, b) => Number(canUse(state.accounts[b.id])) - Number(canUse(state.accounts[a.id])))
  modelRows = []

  let html = ''
  for (const provider of group) {
    const acc = state.accounts[provider.id]
    if (filter && filter !== acc.id) continue
    const available = canUse(acc),
      disabled = !settings.online && !acc.local
    const matched = acc.models
      .map(m => (acc.id === 'llama' ? m.id : m))
      .filter(m => !q || [m, provider.name, modelLabel(m, acc)].some(v => v.toLowerCase().includes(q)))
    if (!matched.length && q && !provider.name.toLowerCase().includes(q) && !filter) continue
    const count = q || filter ? Math.min(rowLimit, matched.length) : Math.min(8, matched.length)
    html += `<section class="model-group ${available ? '' : 'unavailable'}">
      <div class="model-name">${badge(provider.id)}<b>${esc(provider.name)}</b>
      <div class="spacer"></div>${small(acc.id === 'llama' ? 'Bundled' : disabled ? 'Offline' : available ? (acc.local ? 'Local' : 'Configured') : acc.local ? 'Local server' : 'Key required')}
      ${btn(acc.id === 'llama' ? 'pick-gguf' : 'manage-account', acc.id === 'llama' ? 'Add GGUF' : available ? 'Manage' : 'Connect', 'text-btn', acc.id)}</div>`
    for (const model of matched.slice(0, count)) {
      const name = modelLabel(model, acc)
      const cloudOnly = !settings.online && acc.local && /(?:[-:]cloud|:remote)$/i.test(model)
      const enabled = available && !cloudOnly
      const current = settings.model === model && settings.provider === provider.id
      const key = modelRows.push({ model, provider: provider.id }) - 1
      html += `<button data-do="select-model" data-value="${key}" class="model-item ${current ? 'current' : ''}" ${enabled ? '' : 'disabled'} title="${esc(cloudOnly ? 'Requires Online mode' : acc.id === 'llama' ? name : model)}">
        <span class="ellipsis">${esc(name)}</span><div class="spacer"></div>${current && enabled ? i('Check', 15, 'violet') : i(enabled ? 'ChevronRight' : 'Lock', 13)}</button>`
    }
    if (matched.length > count)
      html += filter
        ? btn('more-models', 'Show more · ' + count + ' of ' + matched.length, 'more-models', acc.id)
        : btn('filter-one', 'Search all ' + matched.length + ' models', 'more-models', acc.id)
    if (!matched.length && available && acc.id !== 'llama')
      html += small('Refresh models or enter an exact ID in Manage.')
    if (!matched.length && acc.id === 'llama')
      html += '<p class="empty-help">Run a local model by choosing a .gguf file.</p>'
    html += '</section>'
  }
  $('#modelResults').innerHTML =
    html || '<p class="empty">No matching models. Add a custom ID in Models &amp; APIs.</p>'
}
export function chooseModel() {
  if (currentRun()) return
  modal(
    `${modalHead('Choose a model', 'Boxes')}
    <div class="filter-row"><div class="filter">${i('Search')}${input('filterModels', '', 'Search providers or model IDs')}</div>
    ${select('typeFilter', '', { '': 'All providers', ...Object.fromEntries(catalog.map(p => [p.id, p.name])) })}</div>
    ${!settings.online ? `<div class="offline-banner">${i('WifiOff', 14)}<span>Cloud providers are disabled in Offline mode.</span>${btn('go-online', 'Go online', 'text-btn')}</div>` : ''}
    <div class="scroll" id="modelResults"></div>
    <div class="modal-foot">${small('Any supported model ID can be added manually.')}<div class="spacer"></div>${btn('providers', i('Settings2', 15) + 'Models & APIs', 'secondary')}</div>`,
    'model-modal',
    '#filterModels',
  )
  const refresh = () => {
    rowLimit = 200
    modelOptions()
    $('#modelResults').scrollTop = 0
  }
  refresh()
  $('#filterModels').oninput = refresh
  $('#typeFilter').onchange = refresh
  $('#filterModels').onkeydown = e => {
    if (e.key === 'Enter') $('#modelResults .model-item:not(:disabled)')?.click()
  }
}
on('go-online', async () => {
  await configure({ online: true })
  chooseModel()
})
on('filter-one', (_, id) => {
  $('#typeFilter').value = id
  $('#typeFilter').onchange()
  $('#filterModels').focus()
})
on('more-models', () => {
  rowLimit += 200
  modelOptions()
})
on('select-model', async (_, n) => {
  const choice = modelRows[Number(n)]
  await configure(choice)
  closeModal()
  $('#prompt').focus()
})
on('pick-gguf', async () => {
  const modalWasPicker = $('#modal').classList.contains('model-modal')
  const count = state.gguf.length
  await update('gguf.pick', chatArgs())
  if (modalWasPicker && settings.provider === 'llama') {
    closeModal()
    $('#prompt').focus()
  } else if (modalWasPicker) modelOptions()
  else showSettings('llama')
  if (state.gguf.length > count) toast('GGUF added. The file stays in its original location.')
})

let selected
const extras = [
  ['web', 'Web search', 'Search'],
  ['keys', 'Shortcuts', 'Keyboard'],
  ['about', 'About Orion', 'Orbit'],
]
function showSettings(page = selected || 'llama') {
  const oldScroll = $('#settingsNav')?.scrollTop
  selected = page
  const navEntry = ([id, name, icon]) =>
    btn(
      'settings-view',
      i(icon, 15) + esc(name) + (state.accounts[id]?.ready ? '<span class="dot"></span>' : ''),
      'settings-tab' + (id === selected ? ' active' : ''),
      id,
    )
  const providerList = local =>
    catalog
      .filter(p => p.local === local)
      .map(p => navEntry([p.id, p.name, local ? 'Cpu' : 'Cloud']))
      .join('')
  modal(
    `<div id="settingsNav" class="scroll"><h2>Settings</h2>
    <div class="mini-title">Local models</div>${providerList(true)}
    <div class="mini-title">Cloud APIs</div>${providerList(false)}
    <div class="mini-title">Orion</div>${extras.map(navEntry).join('')}</div>
    <div class="settings-body"><div class="modal-head">${providers[page] ? badge(page) : i(extras.find(t => t[0] === page)[2], 18, 'violet')}<h2>${esc(providers[page]?.name || extras.find(t => t[0] === page)?.[1])}</h2><div class="spacer"></div>${ib('dismiss', 'X', 'Close settings')}</div><div id="settingsPage" class="scroll"></div></div>`,
    'settings-modal',
  )
  if (oldScroll !== undefined) $('#settingsNav').scrollTop = oldScroll
  $('#settingsNav .active')?.scrollIntoView({ block: 'nearest' })
  if (page === 'llama') showGGUF()
  else if (providers[page]) showAccount(page)
  else if (page === 'about') showAbout()
  else if (page === 'keys') shortcuts()
  else if (page === 'web') showWeb()
}

const keyInfo = () =>
  state.secure
    ? 'Keys are encrypted with your operating system’s key store.'
    : 'No secure key store is available. Keys will last for this session only.'
const toolField = acc =>
  `${label('Tool calling')}${select('toolMode', acc.tools, { native: 'Native function calling', prompt: 'Prompt format · for local and text models', chat: 'Chat only · no tool calls' })}`
const enabled = (value, text, id) =>
  `<label class="check"><input type="checkbox" id="${id}" ${value ? 'checked' : ''} />${esc(text)}</label>`
const saveBar = (canRefresh = true) =>
  `<div class="save-bar">${btn('account-save', 'Save settings', 'primary')}${canRefresh ? btn('refresh-models', i('RefreshCw', 15) + 'Save & refresh models', 'secondary') : ''}</div>`
function showGGUF() {
  const cfg = state.accounts.llama
  $('#settingsPage').innerHTML =
    `<p class="info">Run a trusted GGUF file directly with the bundled llama.cpp engine. Weights stay on your drive. No separate server is needed.</p>
    <div class="subnote compact-note">${i('Cpu', 16)} Bundled engine · ${state.engine.available ? (state.engine.state === 'idle' ? 'Ready to load' : state.engine.state === 'loading' ? 'Loading…' : 'Loaded') : 'Missing'}<div class="spacer"></div>${state.engine.state !== 'idle' ? btn('unload', 'Unload', 'text-btn') : ''}</div>
    <div class="field-line">${label('Your GGUF models')}${btn('pick-gguf', i('Plus', 14) + 'Add GGUF', 'text-btn')}</div>
    ${state.gguf.length ? state.gguf.map(m => `<div class="folder-row">${i('HardDrive', 18)}<div title="${esc(m.file)}"><b>${esc(m.name)}</b>${small(fmtSize(m.bytes) + ' · ' + m.file)}</div>${btn('use-gguf', settings.model === m.id ? 'Selected' : 'Use', 'text-btn', m.id)}${ib('remove-gguf', 'X', 'Forget this path without deleting the model', m.id)}</div>`).join('') : btn('pick-gguf', i('FolderOpen', 24) + '<b>Choose a .gguf file</b>' + small('Add a model from your computer.'), 'empty-root')}
    ${label('Context window')}${select('contextSize', String(state.preferences.context), Object.fromEntries([2048, 4096, 8192, 16384, 32768, 65536, 131072].map(n => [n, n.toLocaleString() + ' tokens'])))}
    ${toolField(cfg)}
    <p class="hint">Use an instruction-tuned model for file and terminal work. Larger contexts use more memory.</p>
    ${saveBar(false)}`
}
on('use-gguf', async (_, id) => {
  await configure({ provider: 'llama', model: id })
  closeModal()
})
on('unload', async () => {
  await update('gguf.unload')
  showGGUF()
})
on('remove-gguf', async (_, id) => {
  await update('gguf.remove', { id })
  showGGUF()
})
function showAccount(id) {
  const info = providers[id],
    cfg = state.accounts[id]
  const manual = cfg.manual.join('\n')
  $('#settingsPage').innerHTML =
    `<p class="info">${info.local ? 'Use an existing server on this computer. Start the server, then refresh its model list.' : 'Add your API key to activate this provider. Model availability depends on your account.'}</p>
    ${label('API base URL')}${input('apiUrl', cfg.url, 'https://your-provider.example/v1', 'url')}
    ${label('API key' + (info.local ? ' · optional' : ''))}
    <div class="secret">${input('apiKey', '', cfg.hasKey ? 'Saved · leave empty to keep' : 'Enter key', 'password')}${ib('reveal', 'Eye', 'Show or hide key')}</div>
    ${cfg.hasKey ? enabled(false, 'Remove saved key', 'clearKey') : ''}
    <p class="hint">${keyInfo()}</p>
    ${info.local ? enabled(cfg.ready, 'Enable this local provider', 'enableLocal') : ''}
    <div class="field-line">${label('Manual model IDs')}${cfg.discovered ? small(cfg.discovered + ' discovered') : ''}</div>
    <textarea rows="2" spellcheck="false" class="input mono" id="manualIds" placeholder="One exact model ID per line">${esc(manual)}</textarea>
    <div class="two-col"><div>${label('API format')}${select('protocol', cfg.protocol, { chat: 'Chat Completions', responses: 'Responses', anthropic: 'Anthropic Messages' })}</div><div>${label('Reasoning slider')}${select('reasoning', cfg.reasoning, { auto: 'Model defaults', standard: 'Low / Medium / High', extended: 'Extended effort levels', off: 'Hidden' })}</div></div>
    ${toolField(cfg)}
    ${enabled(cfg.stream, 'Stream responses', 'stream')}
    ${!settings.online && !info.local ? '<p class="hint">Go Online in the composer to refresh cloud models. You can save keys while offline.</p>' : ''}
    ${saveBar()}`
}
async function save(refresh) {
  const id = selected
  const isLlama = id === 'llama',
    current = state.accounts[id]
  if (refresh && !settings.online && !current.local)
    throw Error('Switch to Online before refreshing a cloud provider.')
  const edit = isLlama
    ? { protocol: 'chat', reasoning: 'auto', tools: $('#toolMode').value }
    : {
        url: $('#apiUrl').value.trim(),
        protocol: $('#protocol').value,
        key: $('#apiKey').value.trim(),
        manual: $('#manualIds')
          .value.split('\n')
          .map(v => v.trim())
          .filter(Boolean),
        tools: $('#toolMode').value,
        stream: $('#stream').checked,
        reasoning: $('#reasoning').value,
        enabled: !!$('#enableLocal')?.checked || refresh,
        clearKey: !!$('#clearKey')?.checked,
      }
  const controls = $$('.save-bar button')
  controls.forEach(el => (el.disabled = true))
  try {
    if (isLlama) await update('gguf.context', { size: Number($('#contextSize').value) })
    await update('provider.save', { id, edit })
    if (refresh) {
      controls[1].textContent = 'Connecting…'
      await update('provider.refresh', chatArgs({ id }))
      toast('Connected · ' + state.accounts[id].discovered + ' models found')
    } else toast('Settings saved')
    if (selected === id && $('#settingsPage')) showSettings(id)
  } catch (e) {
    if (selected === id && $('#settingsPage') && refresh && state.accounts[id].ready) showSettings(id)
    throw e
  } finally {
    controls.forEach(el => (el.disabled = false))
    if (controls[1]) controls[1].innerHTML = i('RefreshCw', 15) + 'Save & refresh models'
  }
}
on('account-save', () => save(false))
on('refresh-models', () => save(true))
on('reveal', el => {
  const field = $('#apiKey')
  field.type = field.type === 'text' ? 'password' : 'text'
  el.innerHTML = i(field.type === 'text' ? 'EyeOff' : 'Eye')
})
function showWeb() {
  $('#settingsPage').innerHTML =
    `<p class="info">Online chats can search the web with Purili without a key. Add a Brave Search API key to use Brave instead.</p>
  <div class="subnote">${i('Globe', 16)}<span>Queries go to the selected search provider. The tool returns page titles, links, and snippets. Offline chats have no search access.</span></div>
  ${label('Brave Search API key · optional')}
  <div class="secret">${input('apiKey', '', state.hasBrave ? 'Saved · using Brave' : 'Leave blank to use Purili', 'password')}${ib('reveal', 'Eye', 'Show or hide key')}</div>
  <p class="hint">${keyInfo()}</p>
  <div class="save-bar">${btn('save-search', 'Save key', 'primary')}${state.hasBrave ? btn('clear-search', 'Switch to Purili', 'secondary') : ''}</div>`
}
on('save-search', async () => {
  const key = $('#apiKey').value.trim()
  if (!key) throw Error('Enter a key first.')
  await update('search.key', { key })
  showWeb()
  toast('Brave Search enabled')
})
on('clear-search', async () => {
  await update('search.key', { key: '' })
  showWeb()
  toast('Purili enabled')
})
function shortcuts() {
  const mod = state.platform === 'darwin' ? '⌘' : 'Ctrl'
  const rows = [
    ['New chat', mod + ' N'],
    ['Search chats', mod + ' K'],
    ['Select a model', mod + ' L'],
    ['Toggle sidebar', mod + ' B'],
    ['Toggle terminal', mod + ' \u0060'],
    ['Toggle files', mod + ' E'],
    ['Save open file', mod + ' S'],
    ['Settings', mod + ' ,'],
    ['Send message', 'Enter'],
    ['Insert a new line', 'Shift Enter'],
    ['Stop a run', 'Escape'],
  ]
  $('#settingsPage').innerHTML = rows
    .map(([name, key]) => `<div class="hotkey">${esc(name)}<kbd>${esc(key)}</kbd></div>`)
    .join('')
}
function showAbout() {
  $('#settingsPage').innerHTML =
    `<div class="about"><img src="mark.png" width="68" height="68" alt=""><h2>Orion Harness</h2>${small('Version ' + state.version + ' · Adolfo GM, OrionLabs')}<p class="hint">Open source under the Apache License 2.0</p></div>
  ${label('Project boundary')}<p class="info">All commands use the virtual Orion shell. Only the folders you select are mounted. Type <code>help all</code> in the terminal to see available commands.</p>
  ${label('Portable runtimes')}<p class="info">Orion Python is a purpose-built subset with project imports and common standard modules. JavaScript runs in QuickJS. Package installs support pure Python wheels and portable JavaScript. Native extensions, install scripts and host executables are unavailable.</p>
  ${label('Your data')}<p class="info">Chats and tool results are saved locally. A selected model provider receives the conversation and tool outputs. Online permits HTTP, searches, package downloads and local previews. Offline permits only local model endpoints. External local servers are under your control.</p>
  <p class="hint">Includes Electron, llama.cpp, just-bash, QuickJS, esbuild, Lucide and open-source fonts. Bundled license files list third-party terms.</p>`
}
on('providers', () => showSettings(settings.provider || 'llama'))
on('settings', () => showSettings('about'))
on('shortcuts', () => showSettings('keys'))
on('settings-view', (_, id) => showSettings(id))
on('manage-account', (_, id) => showSettings(id))
