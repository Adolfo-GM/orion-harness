import { ipc, closePop } from './ui.mjs'
export let state
export let chat
export let project
export let settings
export const drafts = new Map()
const renders = []
export const onRender = fn => renders.push(fn)
export const chatArgs = (extra = {}) => ({ chatId: chat?.id, ...extra })
export const currentRun = () => state.runs[chat?.id]
export const terminal = () =>
  state.terminals[chat?.id] || { running: false, cwd: '/work/1', log: [], servers: [] }
export const setState = data => {
  const last = chat
  state = data
  chat = state.chats.find(c => c.id === state.current)
  project = state.projects.find(p => p.id === chat?.projectId)
  settings = chat || state.draft
  if (last?.id !== chat?.id) closePop()
  renders.forEach(render => render(last?.id !== chat?.id, last))
}
export async function update(op, args = {}) {
  const data = await ipc(op, args)
  setState(data)
  return data
}
export const configure = change => update('chat.configure', chatArgs({ change }))
export const activeProfile = () => state.accounts[settings.provider]
export const modelName = () =>
  settings.provider === 'llama' ? state.gguf.find(m => m.id === settings.model)?.name : settings.model
export const profileReady = () =>
  !!(settings.model && modelName() && activeProfile()?.ready && (settings.online || activeProfile().local))
export function timeAgo(time) {
  const sec = (Date.now() - time) / 1000
  if (sec < 60) return 'now'
  if (sec < 3600) return Math.floor(sec / 60) + 'm'
  if (sec < 86400) return Math.floor(sec / 3600) + 'h'
  if (sec < 86400 * 7) return Math.floor(sec / 86400) + 'd'
  return new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
export const pathName = (folder, path) => '/work/' + folder + '/' + path
export function fmtSize(n) {
  return n >= 1073741824
    ? (n / 1073741824).toFixed(2) + ' GB'
    : n >= 1048576
      ? (n / 1048576).toFixed(1) + ' MB'
      : n > 1024
        ? (n / 1024).toFixed(1) + ' KB'
        : n + ' B'
}
