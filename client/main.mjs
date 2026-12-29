import { $, $$, initUI, ipc, on, safe, actions, closePop, warn } from './ui.mjs'
import { initChat } from './chat.mjs'
import { initPanels } from './panels.mjs'
import { state, currentRun, update, chatArgs } from './state.mjs'
import './settings.mjs'

for (const action of ['min', 'max', 'close']) on(action, () => ipc('window', { action }))
on('sidebar', () => {
  const shell = $('#shell')
  if (shell.classList.contains('has-files') && matchMedia('(max-width:1050px)').matches) {
    actions.get('files-toggle')()
    shell.classList.remove('narrow')
  } else shell.classList.toggle('narrow')
})
async function main() {
  initUI()
  initChat()
  initPanels()
  await update('snapshot')
  document.body.classList.add(state.platform)
  if (state.platform === 'darwin') $$('[data-key]').forEach(el => (el.textContent = '⌘ ' + el.dataset.key))
  document.addEventListener('keydown', e => {
    if ($('#modal').open) return
    const cmd = e.ctrlKey || e.metaKey
    const key = e.key.toLowerCase()
    if (e.key === 'Escape' && currentRun() && !cmd && $('#popover').hidden) {
      safe(() => ipc('chat.stop', chatArgs()))
      return
    }
    if (cmd && !e.altKey && !e.shiftKey) {
      const op = {
        n: 'new',
        k: 'search',
        b: 'sidebar',
        l: 'models',
        e: 'files-toggle',
        '\u0060': 'terminal-toggle',
        s: 'file-save',
        ',': 'settings',
      }[key]
      if (op) {
        e.preventDefault()
        closePop()
        safe(() => actions.get(op)())
      }
    }
  })
  $('#prompt').focus()
}
main().catch(warn)
