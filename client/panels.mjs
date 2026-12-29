import {
  $,
  $$,
  i,
  btn,
  ib,
  esc,
  actions,
  on,
  ipc,
  safe,
  confirmAction,
  modal,
  modalHead,
  closeModal,
  label,
  input,
  select,
  toast,
} from './ui.mjs'
import {
  chat,
  project,
  state,
  currentRun,
  terminal,
  onRender,
  chatArgs,
  pathName,
  fmtSize,
} from './state.mjs'
let editor,
  mention = false,
  treeRequest = 0,
  historyIndex = 0
let open = new Set()
export const hasEdits = () => !!editor?.dirty
function setDirty(dirty) {
  if (!editor) return
  editor.dirty = dirty
  ipc('window', { action: 'dirty', value: dirty })
  $('#filename').textContent = (dirty ? '• ' : '') + editor.path
  $('#filename').title = pathName(editor.folder, editor.path)
}
function closeEditor() {
  setDirty(false)
  editor = null
  $('#editor').hidden = true
  $('#files').classList.remove('editing')
  $('#source').value = ''
}
export function guardEditor(action) {
  if (!hasEdits()) return action()
  confirmAction(
    'Discard unsaved edits?',
    'Save the current file first to keep your changes.',
    'Discard edits',
    () => {
      closeEditor()
      return action()
    },
    true,
  )
}
function renderInfo() {
  const el = $('#source')
  const lines = el.value.slice(0, el.selectionStart).split('\n')
  $('#fileInfo').textContent =
    'Ln ' +
    lines.length +
    '  Col ' +
    (lines.at(-1).length + 1) +
    '      ' +
    (editor?.crlf ? 'CRLF' : 'LF') +
    '     UTF-8'
}
function numbers() {
  const n = Math.min(50000, $('#source').value.split('\n').length)
  $('#numbers').textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n')
  $('#numbers').scrollTop = $('#source').scrollTop
}
function insert(folder, path) {
  const el = $('#prompt')
  el.setRangeText(
    ' @' + JSON.stringify(pathName(folder, path)) + ' ',
    el.selectionStart,
    el.selectionEnd,
    'end',
  )
  el.dispatchEvent(new Event('input'))
  el.focus()
  mention = false
  $('#files').classList.remove('mention')
}
async function editFile(folder, path) {
  if (mention) return insert(folder, path)
  const id = chat?.id
  await guardEditor(async () => {
    const data = await ipc('files.read', chatArgs({ folder, path }))
    if (chat?.id !== id) return
    editor = {
      folder,
      path,
      hash: data.hash,
      crlf: data.text.includes('\r\n'),
      text: data.text.replace(/\r\n?/g, '\n'),
    }
    $('#editor').hidden = false
    $('#files').classList.add('editing')
    const el = $('#source')
    el.value = editor.text
    setDirty(false)
    numbers()
    renderInfo()
    el.focus()
  })
}
export async function refreshFiles() {
  const epoch = ++treeRequest
  if ($('#files').hidden || !project) return
  const rows = []
  if (mention)
    rows.push(
      `<div class="notice">Select a file to reference in the message.${ib('cancel-mention', 'X', 'Cancel')}</div>`,
    )
  async function walk(folder, path, depth, name) {
    const key = JSON.stringify([folder, path])
    if (depth > 18 || rows.length > 2500) return
    const expanded = open.has(key)
    const indent = 8 + depth * 14
    rows.push(
      `<button class="tree-item ${depth ? '' : 'root'}" data-do="tree-dir" data-value="${esc(key)}" style="padding-left:${indent}px">${i(expanded ? 'ChevronDown' : 'ChevronRight', 12)}${i(expanded ? 'FolderOpen' : 'Folder', 15, 'violet')}<span class="ellipsis">${esc(name)}</span>${depth ? '' : '<small>' + folder + '</small>'}</button>`,
    )
    if (!expanded) return
    try {
      const list = await ipc('files.list', chatArgs({ folder, path }))
      if (!list.length)
        rows.push(`<span class="tree-empty" style="padding-left:${indent + 32}px">Empty folder</span>`)
      for (const item of list) {
        if (epoch !== treeRequest) return
        if (rows.length >= 2500) {
          rows.push('<small>Collapse a folder to show more files.</small>')
          break
        }
        const full = path === '.' ? item.name : path + '/' + item.name
        if (item.directory && !item.blocked) await walk(folder, full, depth + 1, item.name)
        else
          rows.push(
            `<button class="tree-item file ${editor?.folder === folder && editor?.path === full ? 'current' : ''}" style="padding-left:${indent + 31}px" data-do="tree-file" data-value="${esc(JSON.stringify([folder, full]))}" title="${esc(full)}" ${item.blocked ? 'disabled' : ''}>${i(item.blocked ? 'Lock' : /\.(js|html|ts|jsx|css|vue|py|mjs|json)$/i.test(item.name) ? 'FileCode2' : 'File', 14)}<span class="ellipsis">${esc(item.name)}</span></button>`,
          )
      }
    } catch (e) {
      rows.push(`<div class="notice">${esc(e.message)}</div>`)
    }
  }
  for (const [idx, root] of project.roots.entries()) await walk(idx + 1, '.', 0, root.name)
  if (epoch === treeRequest) $('#tree').innerHTML = rows.join('')
}
function panelState() {
  $('#filesButton').classList.toggle('open', !$('#files').hidden)
  $('#terminalButton').classList.toggle('open', !$('#terminal').hidden)
  $('#shell').classList.toggle('has-files', !$('#files').hidden)
}
function showFiles(visible = true) {
  if (!chat) return actions.get('project-new')()
  $('#files').hidden = !visible
  panelState()
  if (visible) {
    if (!open.size) open.add(JSON.stringify([1, '.']))
    refreshFiles()
  }
}
on('context', () => {
  mention = true
  $('#files').classList.add('mention')
  showFiles()
})
on('cancel-mention', () => {
  mention = false
  $('#files').classList.remove('mention')
  refreshFiles()
})
on('files-toggle', () => {
  mention = false
  $('#files').classList.remove('mention')
  showFiles($('#files').hidden)
})
on('files-refresh', refreshFiles)
on('tree-dir', (_, key) => {
  open.has(key) ? open.delete(key) : open.add(key)
  refreshFiles()
})
on('tree-file', async (_, key) => {
  await editFile(...JSON.parse(key))
  refreshFiles()
})
on('file-insert', () => insert(editor.folder, editor.path))
on('file-close', () =>
  guardEditor(() => {
    closeEditor()
    refreshFiles()
  }),
)
on('file-save', async () => {
  if (!editor || !editor.dirty) return
  const text = $('#source').value
  const { folder, path, hash, crlf } = editor
  const result = await ipc(
    'files.write',
    chatArgs({ folder, path, hash, content: crlf ? text.replaceAll('\n', '\r\n') : text }),
  )
  if (!editor || editor.path !== path || editor.folder !== folder) return
  editor.hash = result.hash
  editor.text = text
  setDirty(text !== $('#source').value)
  toast('Saved ' + path + ' · ' + fmtSize(result.bytes))
  refreshFiles()
})
on('file-new', () =>
  guardEditor(() => {
    modal(
      `${modalHead('Create a file', 'FilePlus2')}<div class="modal-main">${label('Project folder')}${select('fileRoot', '1', Object.fromEntries(project.roots.map((r, n) => [n + 1, r.name])))}${label('Relative path')}${input('newFile', '', 'src/index.html')}</div><div class="modal-foot">${btn('dismiss', 'Cancel', 'secondary')}${btn('file-create', 'Create file', 'primary')}</div>`,
      'compact',
      '#newFile',
    )
    $('#newFile').onkeydown = e => {
      if (e.key === 'Enter') $('#modal [data-do="file-create"]').click()
    }
  }),
)
on('file-create', async () => {
  const folder = Number($('#fileRoot').value),
    path = $('#newFile').value.trim()
  await ipc('files.write', chatArgs({ folder, path, create: true, content: '' }))
  closeModal()
  mention = false
  closeEditor()
  open.add(JSON.stringify([folder, '.']))
  await editFile(folder, path)
  refreshFiles()
})
export function showTerminal(visible = true) {
  if (!chat) return actions.get('project-new')()
  $('#terminal').hidden = !visible
  $('#desk').classList.toggle('compact', visible)
  panelState()
  if (visible) {
    renderTerminal()
    $('#cmd').focus()
  }
}
export function renderServer(s) {
  return `<div class="serving"><span class="dot"></span><span class="ellipsis">${esc(pathName(s.folder, s.path))}</span>${btn('server-open', '127.0.0.1:' + s.port + i('ExternalLink', 13), 'text-btn', s.port, s.url)}${ib('server-copy', 'Copy', 'Copy preview URL', s.port, 13)}${ib('server-stop', 'Square', 'Stop preview', s.port, 13)}</div>`
}
export function renderTerminal() {
  if ($('#terminal').hidden) return
  const t = terminal()
  $('#servers').innerHTML = t.servers.map(renderServer).join('')
  $('#tty').innerHTML = t.log.length
    ? t.log
        .map(
          r =>
            `<div class="cmd-line"><span>${esc(r.cwd)} ❯</span> ${esc(r.command)}</div><pre>${esc(r.out)}</pre>${r.err ? `<pre class="red">${esc(r.err)}</pre>` : ''}${r.exit !== null && r.exit !== 0 ? `<span class="red">Exit ${r.exit}</span>` : r.exit === null ? '<span class="muted">Running…</span>' : ''}`,
        )
        .join('')
    : `<div class="term-welcome"><span>✦ Orion shell</span> · ${settingsLabel()}<br>Project folders are mounted at /work/1, /work/2, … Type help for commands.</div>`
  const tty = $('#tty')
  tty.scrollTop = tty.scrollHeight
  $('#cwd').textContent = t.cwd
  $('#cmd').readOnly = t.running || !!currentRun()
  $('#cmd').placeholder = t.running
    ? 'Running…'
    : currentRun()
      ? 'The agent is working…'
      : 'Type help for commands'
  $('#terminal .stop').disabled = !t.running
  historyIndex = t.log.length
}
function settingsLabel() {
  return chat?.online ? 'Online' : 'Offline'
}
on('server-open', (_, port) => ipc('server.open', chatArgs({ port: Number(port) })))
on('server-stop', (_, port) => ipc('server.stop', chatArgs({ port: Number(port) })))
on('server-copy', async (_, port) => {
  await navigator.clipboard.writeText(terminal().servers.find(s => s.port === Number(port)).url)
  toast('Preview URL copied')
})
on('terminal-toggle', () => showTerminal($('#terminal').hidden))
on('terminal-stop', () => ipc('terminal.stop', chatArgs()))
on('terminal-clear', () => ipc('terminal.clear', chatArgs()))
on('terminal-help', () => ipc('terminal.run', chatArgs({ command: 'help all' })))
function grip(el, move) {
  el.onpointerdown = e => {
    el.setPointerCapture(e.pointerId)
    el.onpointermove = move
    el.onlostpointercapture = () => (el.onpointermove = null)
  }
}
export function initPanels() {
  const src = $('#source')
  src.oninput = () => {
    setDirty(src.value !== editor?.text)
    numbers()
    renderInfo()
  }
  src.onscroll = () => ($('#numbers').scrollTop = src.scrollTop)
  src.onkeyup = src.onclick = renderInfo
  src.onkeydown = e => {
    if (e.key === 'Tab') {
      e.preventDefault()
      src.setRangeText('  ', src.selectionStart, src.selectionEnd, 'end')
      src.dispatchEvent(new Event('input'))
    }
  }
  const cmd = $('#cmd')
  cmd.onkeydown = e => {
    if (e.key === 'c' && e.ctrlKey && terminal().running) {
      e.preventDefault()
      safe(() => actions.get('terminal-stop')())
      return
    }
    if (cmd.readOnly) return
    if (e.key === 'Enter' && cmd.value.trim()) {
      const command = cmd.value
      cmd.value = ''
      safe(async () => {
        if (command.trim() === 'clear') await actions.get('terminal-clear')()
        else await ipc('terminal.run', chatArgs({ command }))
      })
    }
    if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault()
      const log = terminal().log
      historyIndex = Math.max(0, Math.min(log.length, historyIndex + (e.key === 'ArrowUp' ? -1 : 1)))
      cmd.value = log[historyIndex]?.command || ''
    }
  }
  grip(
    $('#termGrip'),
    e =>
      ($('#terminal').style.height =
        Math.max(130, Math.min(innerHeight * 0.57, innerHeight - e.clientY - 30)) + 'px'),
  )
  grip(
    $('#fileGrip'),
    e =>
      ($('#files').style.width = Math.max(250, Math.min(innerWidth * 0.52, innerWidth - e.clientX)) + 'px'),
  )
  let mounts = ''
  onRender(switching => {
    const keys = project?.roots.map(r => r.token).join(',') || ''
    if (switching || mounts !== keys) {
      mounts = keys
      closeEditor()
      mention = false
      $('#files').classList.remove('mention')
      open = new Set([JSON.stringify([1, '.'])])
      cmd.value = ''
      if (!chat) {
        $('#files').hidden = true
        $('#terminal').hidden = true
        panelState()
      }
    }
    renderTerminal()
    refreshFiles()
  })
}
