import {
  $,
  $$,
  actions,
  on,
  i,
  btn,
  ib,
  esc,
  modal,
  modalHead,
  closeModal,
  confirmAction,
  pop,
  arrow,
  md,
  ipc,
  input,
  label,
  small,
  selectRow,
  toast,
  safe,
} from './ui.mjs'
import {
  state,
  chat,
  settings,
  project,
  currentRun,
  chatArgs,
  activeProfile,
  profileReady,
  modelName,
  onRender,
  update,
  configure,
  drafts,
  timeAgo,
  terminal,
} from './state.mjs'
import { modelLabel, modes, levels, efforts, providers } from '../shared/catalog.mjs'
import { chooseModel } from './settings.mjs'
import { guardEditor, showTerminal, renderTerminal, renderServer, refreshFiles, hasEdits } from './panels.mjs'

const collapsed = new Set()
let folderDraft,
  projectId,
  activeDetails = new Set()
const taskLabel = {
  list_files: 'List files',
  read_file: 'Read file',
  create_file: 'Create file',
  write_file: 'Write file',
  edit_lines: 'Edit lines',
  replace_text: 'Replace text',
  append_file: 'Append text',
  delete_file: 'Delete file',
  make_directory: 'Create folder',
  terminal_run: 'Run command',
  terminal_read: 'Read terminal',
  terminal_stop: 'Stop command',
  web_search: 'Search the web',
  http_request: 'HTTP request',
  server_start: 'Start server',
  server_stop: 'Stop server',
  server_list: 'List servers',
}
const modeIcons = { ask: 'ShieldQuestionMark', review: 'ShieldCheck', full: 'ShieldAlert' }
const modeInfo = {
  ask: 'Review every tool and command yourself.',
  review: 'A separate model call reviews each action.',
  full: 'Run without approval inside this project.',
}

function sidebar() {
  $('#projects').innerHTML = state.projects.length
    ? state.projects
        .map(p => {
          const list = state.chats.filter(c => c.projectId === p.id).sort((a, b) => b.time - a.time)
          const closed = collapsed.has(p.id)
          const row = `<div class="project-row group">
      ${btn('collapse', i(closed ? 'Folder' : 'FolderOpen', 16) + `<b class="ellipsis">${esc(p.name)}</b>`, 'name', p.id, p.roots.map(r => r.dir).join('\n'))}
      ${ib('project-options', 'Ellipsis', 'Project menu', p.id)}${ib('project-chat', 'Plus', 'New chat in ' + p.name, p.id)}
    </div>`
          return (
            row +
            (closed
              ? ''
              : list
                  .map(c => {
                    const status = state.runs[c.id]?.status
                    const pending = state.pending.some(a => a.chatId === c.id)
                    return `<div class="chat-row group ${c === chat ? 'selected' : ''}">
        ${btn('select-chat', `${status ? i(pending ? 'ShieldQuestionMark' : 'LoaderCircle', 13, pending ? 'violet' : 'spin') : ''}<span class="ellipsis">${esc(c.title)}</span><small>${timeAgo(c.time)}</small>`, 'name', c.id, c.title)}
        ${ib('chat-options', 'Ellipsis', 'Chat menu', c.id)}
      </div>`
                  })
                  .join(''))
          )
        })
        .join('')
    : `<div class="no-projects">${btn('project-new', i('FolderPlus', 16) + 'Add project', 'add-project')}<p>Choose one or more folders to start a project.</p></div>`
}
function header() {
  $('#crumbs').innerHTML = project
    ? btn(
        'project-switch',
        i('Folder', 15) + `<span class="ellipsis">${esc(project.name)}</span>` + arrow,
        'pick crumb-project',
      ) +
      '<span class="slash">/</span>' +
      btn(
        'chat-options',
        `<span class="ellipsis">${esc(chat.title)}</span>` + i('Ellipsis', 16),
        'pick crumb-chat',
        chat.id,
      )
    : '<span class="crumb-new">New chat</span>'
}
function projectDialog(existing = null) {
  projectId = existing?.id
  folderDraft = existing?.roots.slice() || []
  modal(
    `${modalHead(existing ? 'Project settings' : 'New project', 'FolderPlus')}
    <div class="modal-main">
    ${label('Project name')}${input('projectName', existing?.name, 'Defaults to the first folder’s name')}
    <div class="field-line">${label('Project folders')}${btn('add-folders', i('Plus', 14) + 'Add folders', 'text-btn')}</div>
    <div id="rootList" class="scroll"></div>
    <div class="subnote">${i('Lock', 15)}<span>Orion can access only these folders and their contents, even with Full access. Removing a folder leaves its files on disk.</span></div>
    </div><div class="modal-foot">${btn('dismiss', 'Cancel', 'secondary')}${btn('save-project', existing ? 'Save changes' : 'Create project', 'primary')}</div>`,
    'compact',
    '#projectName',
  )
  drawRootList()
}
function drawRootList() {
  $('#rootList').innerHTML = folderDraft.length
    ? folderDraft
        .map(
          (r, j) =>
            `<div class="folder-row">${i('Folder', 17, 'violet')}<div><b>${esc(r.name)}</b>${small(r.dir)}</div>${ib('drop-root', 'X', 'Remove folder', j)}</div>`,
        )
        .join('')
    : btn(
        'add-folders',
        i('FolderOpen', 22) + `<b>Choose folders</b>${small('Select one folder or several at once.')}`,
        'empty-root',
      )
  $('#modal [data-do="save-project"]').disabled = !folderDraft.length
}
on('add-folders', async () => {
  const roots = await ipc('folders.pick')
  for (const r of roots) if (!folderDraft.some(row => row.dir === r.dir)) folderDraft.push(r)
  if ($('#rootList')) {
    if (!$('#projectName').value && folderDraft.length) $('#projectName').value = folderDraft[0].name
    drawRootList()
  }
})
on('drop-root', (_, j) => {
  folderDraft.splice(Number(j), 1)
  drawRootList()
})
on('save-project', async () => {
  const oldDraft = drafts.get('new')
  await update('project.save', {
    id: projectId,
    name: $('#projectName').value,
    tokens: folderDraft.map(r => r.token),
  })
  closeModal()
  if (!projectId && oldDraft) {
    drafts.delete('new')
    setPrompt(oldDraft)
  }
  if (projectId) refreshFiles()
  $('#prompt').focus()
})
on('project-new', () => guardEditor(() => projectDialog()))
on('project-edit', (_, id) => guardEditor(() => projectDialog(state.projects.find(p => p.id === id))))
on('project-options', (el, id) =>
  pop(
    el,
    btn('project-edit', i('FolderCog') + 'Project settings', 'menu', id) +
      btn('project-chat', i('SquarePen') + 'New chat', 'menu', id) +
      btn('project-remove', i('Trash2') + 'Remove project', 'menu red', id),
    218,
  ),
)
on('project-remove', (_, id) =>
  guardEditor(() =>
    confirmAction(
      'Remove project?',
      'This deletes its Orion chat history. Your project files will stay on disk.',
      'Remove project',
      () => update('project.remove', { id }),
      true,
    ),
  ),
)
on('collapse', (_, id) => {
  if (collapsed.has(id)) collapsed.delete(id)
  else collapsed.add(id)
  sidebar()
})
on('project-switch', el => {
  if (!state.projects.length) return actions.get('project-new')()
  pop(
    el,
    `<div class="pop-title">Projects</div>${state.projects.map(p => selectRow('choose-project', p.id, p.name, p.roots.length === 1 ? p.roots[0].dir : p.roots.length + ' folders', 'Folder', p === project)).join('')}${btn('project-new', i('FolderPlus') + 'New project', 'menu violet')}${project ? btn('project-edit', i('FolderCog') + 'Manage folders', 'menu', project.id) : ''}`,
    320,
  )
})
on('choose-project', (_, id) =>
  selectChat(state.chats.filter(c => c.projectId === id).sort((a, b) => b.time - a.time)[0].id),
)
function selectChat(id) {
  if (id === chat?.id) {
    closeModal()
    return
  }
  return guardEditor(async () => {
    collapsed.delete(state.chats.find(c => c.id === id)?.projectId)
    await update('chat.select', { chatId: id })
    closeModal()
  })
}
on('select-chat', (_, id) => selectChat(id))
on('new', () => actions.get('project-chat')(null, project?.id))
on('project-chat', (_, id) =>
  guardEditor(async () => {
    if (!id) return projectDialog()
    collapsed.delete(id)
    await update('chat.create', { projectId: id })
    $('#prompt').focus()
  }),
)
on('chat-options', (el, id) =>
  pop(
    el,
    btn('chat-rename', i('Pencil') + 'Rename chat', 'menu', id) +
      btn('chat-remove', i('Trash2') + 'Delete chat', 'menu red', id),
    186,
  ),
)
on('chat-rename', (_, id) => {
  const c = state.chats.find(c => c.id === id)
  modal(
    `${modalHead('Rename chat')}<div class="modal-main">${input('newTitle', c.title)}</div><div class="modal-foot">${btn('dismiss', 'Cancel', 'secondary')}${btn('save-title', 'Rename', 'primary', id)}</div>`,
  )
  $('#newTitle').select()
  $('#newTitle').onkeydown = e => {
    if (e.key === 'Enter') $('#modal [data-do="save-title"]').click()
  }
})
on('save-title', async (_, id) => {
  await update('chat.rename', { chatId: id, title: $('#newTitle').value })
  closeModal()
})
on('chat-remove', (_, id) =>
  guardEditor(() =>
    confirmAction(
      'Delete chat?',
      'This history will be removed permanently. Files created in the project will stay on disk.',
      'Delete chat',
      () => update('chat.remove', { chatId: id }),
      true,
    ),
  ),
)
on('search', () => {
  modal(
    `${modalHead('Search chats', 'Search')}<div class="modal-main">${input('query', '', 'Search titles and messages…')}<div id="matches" class="scroll results"></div></div>`,
    'compact',
    '#query',
  )
  const refresh = () => {
    const q = $('#query').value.trim().toLowerCase()
    const matches = state.chats.filter(
      c => c.title.toLowerCase().includes(q) || c.messages.some(m => m.text?.toLowerCase().includes(q)),
    )
    $('#matches').innerHTML =
      matches
        .map(c =>
          selectRow(
            'select-chat',
            c.id,
            c.title,
            state.projects.find(p => p.id === c.projectId)?.name,
            'MessageSquare',
            c.id === chat?.id,
          ),
        )
        .join('') || '<p class="empty">No matching chats.</p>'
  }
  $('#query').oninput = refresh
  $('#query').onkeydown = e => {
    if (e.key === 'Enter') $('#matches button')?.click()
  }
  refresh()
})

function setPrompt(v) {
  const el = $('#prompt')
  el.value = v
  adjustPrompt()
}
export function adjustPrompt() {
  const el = $('#prompt')
  drafts.set(chat?.id || 'new', el.value)
  el.style.height = 'auto'
  el.style.height = Math.min(el.scrollHeight, 174) + 'px'
  $('#submit').classList.toggle('ready', !!el.value.trim())
}
function controls() {
  const active = profileReady()
  const run = currentRun()
  const mode = settings.mode,
    online = settings.online
  $('#folders').innerHTML =
    i(project ? 'FolderOpen' : 'FolderPlus', 15) +
    `<span class="ellipsis">${esc(project?.name || 'Choose project')}</span>` +
    (project?.roots.length > 1 ? `<span class="amount">${project.roots.length}</span>` : '') +
    arrow
  $('#folders').title = project ? project.roots.map(r => r.dir).join('\n') : 'Select project folders'
  $('#mode').innerHTML = i(modeIcons[mode], 15) + modes[mode] + arrow
  $('#mode').dataset.mode = mode
  $('#network').innerHTML = i(online ? 'Globe' : 'WifiOff', 15) + (online ? 'Online' : 'Offline') + arrow
  $('#network').classList.toggle('online', online)
  const profile = activeProfile()
  $('#chooseModel').innerHTML =
    i(profile?.local ? 'Cpu' : 'Box', 16) +
    `<span class="ellipsis">${esc(active ? modelLabel(settings.model, profile) : 'Select model')}</span>` +
    arrow
  $('#chooseModel').title = active ? providers[settings.provider].name + ' · ' + modelName() : 'Select model'
  $('#effort').hidden = !active || !levels(settings.provider, modelName(), profile?.reasoning).length
  $('#effort').innerHTML = i('SlidersHorizontal', 15) + esc(efforts[settings.effort] || 'Auto') + arrow
  for (const id of ['#mode', '#chooseModel', '#effort']) $(id).disabled = !!run
  $('#network').disabled = !!run && !online
  $('#submit').classList.toggle('busy', !!run)
  $('#submit').innerHTML = i(run ? 'Square' : 'ArrowUp', run ? 15 : 21)
  $('#submit').title = run ? 'Stop run' : 'Send message (Enter)'
  $('#submit').setAttribute('aria-label', run ? 'Stop run' : 'Send message')
  $('#status').innerHTML = `<span class="brand-name">${i('Orbit', 13)} OrionLabs</span>
  <div class="spacer"></div>${state.engine.state !== 'idle' ? btn('providers', i('Cpu', 13) + 'llama.cpp · ' + (state.engine.state === 'loading' ? 'Loading' : 'Ready'), 'tiny violet') : ''}
  ${terminal().servers.length ? btn('terminal-toggle', i('Server', 13) + terminal().servers.length + ' live', 'tiny green') : ''}
  ${project ? btn('project-edit', i('Lock', 12) + (project.roots.length === 1 ? '1 project folder' : project.roots.length + ' project folders'), 'tiny', project.id) : ''}
  ${btn('shortcuts', i('Keyboard', 15), 'tiny', '', 'Keyboard shortcuts')}`
}
on('mode', el =>
  pop(
    el,
    `<div class="pop-title">Approvals</div>${Object.keys(modes)
      .map(k => selectRow('set-mode', k, modes[k], modeInfo[k], modeIcons[k], settings.mode === k))
      .join('')}<p class="pop-note">Every mode enforces the same project folders.</p>`,
    335,
  ),
)
on('set-mode', (_, mode) =>
  mode === 'full' && settings.mode !== 'full'
    ? confirmAction(
        'Allow actions without prompts?',
        'Orion can edit and delete files in this project without asking. Network access still follows the sandbox setting.',
        'Enable full access',
        () => configure({ mode }),
      )
    : configure({ mode }),
)
on('network', el =>
  pop(
    el,
    `<div class="pop-title">Sandbox</div>${selectRow('set-network', 'offline', 'Offline', 'Local inference and project files only. No web, downloads or preview servers.', 'WifiOff', !settings.online)}${selectRow('set-network', 'online', 'Online', 'Allow cloud models, web search, HTTP, packages and localhost previews.', 'Globe', settings.online)}<p class="pop-note">Applies to this chat. Going offline stops its servers and active network work.</p>`,
    345,
  ),
)
on('set-network', (_, v) => configure({ online: v === 'online' }))
on('models', () => chooseModel())
on('effort', el => {
  const options = levels(settings.provider, modelName(), activeProfile()?.reasoning)
  const index = Math.max(options.indexOf(settings.effort), 0)
  if (
    !pop(
      el,
      `<div class="effort"><div class="field-line"><b>Reasoning effort</b><b class="violet" id="effortVal">${efforts[options[index]]}</b></div>
    <input type="range" min="0" max="${options.length - 1}" value="${index}" step="1" id="reason" aria-label="Reasoning effort">
    <div class="ticks">${options.map((o, n) => btn('set-effort', '<span></span>', 'tick', o, efforts[o])).join('')}</div>
    <div class="spread"><span>Auto</span><span>${efforts[options.at(-1)]}</span></div>
    <p>Auto uses the model’s default. Higher effort can take longer and cost more.</p></div>`,
      305,
    )
  )
    return
  $('#reason').oninput = e => ($('#effortVal').textContent = efforts[options[e.target.value]])
  $('#reason').onchange = e => safe(() => configure({ effort: options[e.target.value] }))
})
on('set-effort', (_, effort) => configure({ effort }))
on('submit', async () => {
  if (currentRun()) return ipc('chat.stop', chatArgs())
  if (!chat) return projectDialog()
  if (!profileReady()) return chooseModel()
  const text = $('#prompt').value.trim()
  if (!text) {
    $('#prompt').focus()
    return
  }
  const id = chat.id
  await ipc('chat.send', chatArgs({ text }))
  drafts.delete(id)
  if (chat?.id === id) setPrompt('')
})
on('copy-msg', async (_, id) => {
  await navigator.clipboard.writeText(chat.messages.find(m => m.id === id)?.text || '')
  toast('Message copied')
})
on('retry', () => {
  const last = chat.messages.findLast(m => m.role === 'user')
  if (last) {
    setPrompt(last.text)
    $('#prompt').focus()
  }
})
on('link', async (_, url) => ipc('link.open', chatArgs({ url })))
function describe(m) {
  return taskLabel[m.name] || m.name
}
function searchResults(m) {
  if (m.status !== 'done' || m.name !== 'web_search') return ''
  try {
    const { engine, results } = JSON.parse(m.result)
    const rows = results
      .map(item => {
        const u = new URL(item.url)
        if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) return ''
        return `<div class="web-result">
        ${btn('link', i('ExternalLink', 14) + '<span class="ellipsis">' + esc(item.title || item.url) + '</span>', 'web-title', u.href, u.href)}
        ${small(u.host)}${item.snippet ? '<p>' + esc(item.snippet) + '</p>' : ''}
      </div>`
      })
      .join('')
    return `<div class="web-results"><div class="web-info">${i('Globe', 13)} ${esc(engine)} · ${results.length} ${results.length === 1 ? 'result' : 'results'}</div>${rows}</div>`
  } catch {
    return ''
  }
}
function toolContent(m) {
  const results = searchResults(m)
  if (results) return results + (m.reason ? small(m.reason) : '')
  const args = JSON.stringify(m.args, null, 2)
  return `<pre>${esc(args)}</pre>${m.reason ? `<small>${esc(m.reason)}</small>` : ''}${m.result ? `<pre>${esc(m.result)}</pre>` : ''}`
}
// Show what will actually run, with an exact copy of every argument available.
// Make directional/invisible controls visible in command and filename previews.
function actionPreview({ args, name }) {
  const show = v =>
    esc(
      String(v).replace(
        /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,
        c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
      ),
    )
  const terminalAction = name === 'terminal_run'
  const hasPath = [
    'list_files',
    'read_file',
    'create_file',
    'write_file',
    'edit_lines',
    'replace_text',
    'append_file',
    'delete_file',
    'make_directory',
    'server_start',
  ].includes(name)
  const cwd = args.folder ? '/work/' + args.folder : terminal().cwd
  const folder = terminalAction ? Number(cwd.split('/')[2]) : args.folder || 1
  const root = project.roots[folder - 1]
  let html = ''
  if ((hasPath || terminalAction) && root) {
    const location = terminalAction ? cwd : '/work/' + folder + '/' + (args.path || '.')
    html += `<div class="action-path" title="${esc(root.dir)}">${i('Folder', 13)} <strong>${show(root.name)}</strong><code>${show(location)}</code></div>`
  }
  const line = (label, value) => `<div class="action-detail"><span>${label}</span> ${show(value)}</div>`
  const code = value => `<pre dir="ltr">${show(value)}</pre>`
  if (terminalAction) {
    if (args.background) html += line('Run', 'In the background')
    html += code(args.command)
    if (args.stdin) html += line('Standard input', '') + code(args.stdin)
  } else if (hasPath) {
    if (args.start || args.end) html += line('Lines', (args.start || 1) + ' – ' + (args.end || 'end'))
    if (args.find !== undefined) html += line('Find', '') + code(args.find)
    if (args.content !== undefined)
      html += args.content === '' ? line('Content', 'Empty') : code(args.content)
    if (name === 'server_start')
      html += line('Local preview', args.port ? 'Port ' + args.port : 'Automatic port')
    if (name === 'delete_file') html += line('Delete', 'This removes the file from disk.')
  } else if (name === 'web_search') {
    html += line('Search with', state.hasBrave ? 'Brave Search' : 'Purili') + code(args.query)
    if (args.count) html += line('Result count', args.count)
  } else if (name === 'http_request') {
    html += code((args.method || 'GET') + ' ' + args.url)
    if (args.body) html += code(args.body)
  } else if (name === 'server_stop') html += line('Stop preview', 'Port ' + args.port)
  else if (name === 'terminal_read') html += line('Terminal', 'Read recent commands and output')
  else if (name === 'terminal_stop') html += line('Terminal', 'Interrupt the running command')
  else if (name === 'server_list') html += line('Local previews', 'List servers in this chat')
  return (
    html +
    `<details class="action-raw"><summary>Exact arguments</summary>${code(JSON.stringify(args, null, 2))}</details>`
  )
}
function renderMessage(m) {
  if (m.role === 'user')
    return `<div class="user-msg"><div>${esc(m.text)}</div>${ib('copy-msg', 'Copy', 'Copy message', m.id, 14)}</div>`
  if (m.role === 'tool') {
    const icon = ['pending', 'running'].includes(m.status)
      ? 'Clock3'
      : m.status === 'done'
        ? m.name === 'web_search'
          ? 'Globe'
          : 'CheckCircle2'
        : 'CircleAlert'
    const summary = m.name === 'web_search' && m.status === 'done' ? 'Web results' : describe(m)
    return `<details data-log="${m.id}" class="log ${m.status}" ${activeDetails.has(m.id) ? 'open' : ''}><summary>
      ${i(icon, 14)}<b>${esc(summary)}</b><span class="ellipsis">${esc(m.summary)}</span>${i('ChevronRight', 13, 'arrow')}</summary>${toolContent(m)}</details>`
  }
  if (m.role === 'error' || m.role === 'note')
    return `<div class="notice ${m.role === 'error' ? 'error' : ''}">${i('CircleAlert', 16)}<div>${esc(m.text)}</div>${m.role === 'error' ? btn('retry', 'Reuse prompt', 'text-btn') : ''}</div>`
  const count = m.usage?.total_tokens || (m.usage?.input_tokens || 0) + (m.usage?.output_tokens || 0)
  return `<article class="assistant"><div class="by"><img src="mark.png" width="23" height="23" alt=""> Orion <span>${esc(modelLabel(m.model))}</span><div class="spacer"></div>${count ? small(count.toLocaleString() + ' tokens') : ''}${ib('copy-msg', 'Copy', 'Copy reply', m.id, 14)}</div><div class="markdown">${md(m.text || '')}</div></article>`
}
function scrollEnd() {
  const el = $('#feed')
  el.scrollTop = el.scrollHeight
}
function nearBottom() {
  const el = $('#feed')
  return el.scrollHeight - el.scrollTop - el.clientHeight < 95
}
function status() {
  const run = currentRun()
  const pending = state.pending.find(p => p.chatId === chat?.id)?.record
  $('#activity').innerHTML = run
    ? `${run.partial?.text ? `<div class="stream">${esc(run.partial.text)}</div>` : ''}<div class="pulse"><span></span>${esc(run.status)}…</div>`
    : ''
  $('#approval').hidden = !pending
  $('#approval').innerHTML = pending
    ? `<div class="approval-title">${i('ShieldQuestionMark', 18, 'violet')}<b>${esc(describe(pending))}?</b><div class="spacer"></div>${btn('deny', 'Deny', 'secondary', pending.id)}${btn('allow', 'Approve once', 'primary', pending.id)}</div>
    <div class="approval-body scroll">${actionPreview(pending)}</div>`
    : ''
}
for (const kind of ['deny', 'allow'])
  on(kind, (_, id) => ipc('approval', chatArgs({ id, allow: kind === 'allow' })))
function conversation(force = false) {
  const atEnd = force || nearBottom()
  activeDetails = new Set($$('details[data-log][open]').map(t => t.dataset.log))
  const started = !!(chat?.messages.length || currentRun())
  $('#desk').classList.toggle('started', started)
  $('#messages').innerHTML = chat?.messages.map(renderMessage).join('') || ''
  status()
  if (atEnd) scrollEnd()
}
let frame
function receive(event) {
  const { chatId: id, type } = event
  const target = state.chats.find(c => c.id === id)
  if (type === 'engine') {
    state.engine = event.info
    controls()
    return
  }
  if (type === 'maximized') {
    $('[data-do="max"]').innerHTML = i(event.value ? 'Minimize2' : 'Square', 15)
    return
  }
  if (!target) return
  if (type === 'terminal') {
    state.terminals[id] = event.state
    if (chat?.id === id) {
      renderTerminal()
      controls()
      if (!event.state.running) refreshFiles()
    }
    return
  }
  if (type === 'start') {
    target.messages.push(event.message)
    target.title = event.title
    target.time = event.message.time
    state.runs[id] = { status: 'Starting' }
  }
  const run = state.runs[id]
  if (!run && type !== 'end') return
  if (type === 'delta') {
    if (run.partial?.id !== event.id) run.partial = { id: event.id, text: '' }
    run.partial.text += event.text
    if (id === chat?.id && !frame)
      frame = requestAnimationFrame(() => {
        frame = null
        const pin = nearBottom()
        status()
        if (pin) scrollEnd()
      })
    return
  }
  if (type === 'status') run.status = event.value
  if (type === 'message') {
    const m = event.message
    const n = target.messages.findIndex(r => r.id === m.id)
    if (n >= 0) target.messages[n] = m
    else target.messages.push(m)
    if (m.status !== 'pending') state.pending = state.pending.filter(p => p.record.id !== m.id)
    if (run.partial?.id === m.id) run.partial = null
    if (chat?.id === id && m.role === 'tool' && m.status === 'done') refreshFiles()
  }
  if (type === 'approval') state.pending.push({ chatId: id, record: event.record })
  if (type === 'end') {
    delete state.runs[id]
    state.pending = state.pending.filter(p => p.chatId !== id)
  }
  sidebar()
  if (chat?.id === id) {
    header()
    controls()
    conversation(['start', 'approval'].includes(type))
    if (type === 'start' || type === 'end') renderTerminal()
    if (type === 'end' && !$('#modal').open && !hasEdits()) $('#prompt').focus()
  }
}
export function initChat() {
  $('#prompt').oninput = adjustPrompt
  $('#prompt').onkeydown = e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      safe(() => actions.get('submit')())
    }
  }
  window.orion.onEvent(receive)
  onRender(switched => {
    sidebar()
    header()
    controls()
    conversation(switched)
    if (switched) setPrompt(drafts.get(chat?.id || 'new') || '')
    adjustPrompt()
  })
}
