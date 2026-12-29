import { icon as i } from './icons.mjs'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
export { i }
export const $ = s => document.querySelector(s)
export const $$ = s => [...document.querySelectorAll(s)]
export const esc = v =>
  String(v ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
export const ipc = (name, args) => window.orion.invoke(name, args)
export const btn = (action, inner, cls = '', data = '', title = '') =>
  `<button data-do="${action}" class="${cls}" data-value="${esc(data)}" ${title ? 'title="' + esc(title) + '"' : ''}>${inner}</button>`
export const ib = (action, name, title, value = '', size = 16) =>
  btn(action, i(name, size), 'icon', value, title)
export const arrow = i('ChevronDown', 13, 'arrow')
export const small = text => `<small>${esc(text)}</small>`
export const label = text => `<div class="field-label">${esc(text)}</div>`
export const input = (id, value = '', hint = '', type = 'text') =>
  `<input id="${id}" class="input" type="${type}" placeholder="${esc(hint)}" value="${esc(value)}" autocomplete="off" spellcheck="false">`
export const select = (id, current, options) =>
  `<select class="input" id="${id}">${Object.entries(options)
    .map(([v, text]) => `<option value="${esc(v)}" ${current === v ? 'selected' : ''}>${esc(text)}</option>`)
    .join('')}</select>`
export const selectRow = (action, value, name, desc, icon, selected = false, more = '') =>
  btn(
    action,
    `${i(icon, 18)}<span><b>${esc(name)}</b>${desc ? small(desc) : ''}</span>${selected ? i('Check', 16, 'violet') : more}`,
    'option' + (selected ? ' chosen' : ''),
    value,
  )
export const actions = new Map()
export const on = (name, fn) => actions.set(name, fn)
let timeout
export function toast(message, err = false) {
  const el = $('#toast')
  el.innerHTML = i(err ? 'CircleAlert' : 'Check', 16) + `<span>${esc(message)}</span>`
  el.classList.toggle('danger', err)
  el.hidden = false
  if (!el.matches(':popover-open')) el.showPopover()
  clearTimeout(timeout)
  timeout = setTimeout(
    () => {
      el.hidePopover()
      el.hidden = true
    },
    err ? 6500 : 2900,
  )
}
export const warn = e => toast(String(e.message || e).replace(/^Error:\s*/, ''), true)
export async function safe(fn) {
  try {
    return await fn()
  } catch (e) {
    warn(e)
  }
}
export function closePop() {
  const el = $('#popover')
  el.hidden = true
  el.replaceChildren()
  el.anchor = null
}
export function pop(anchor, html, width = 320) {
  const el = $('#popover')
  if (!el.hidden && el.anchor === anchor) {
    closePop()
    return false
  }
  el.anchor = anchor
  el.innerHTML = html
  el.hidden = false
  el.style.width = Math.min(width, innerWidth - 28) + 'px'
  const a = anchor.getBoundingClientRect()
  const left = Math.max(
    10,
    Math.min(innerWidth - el.offsetWidth - 12, a.left + a.width / 2 - el.offsetWidth / 2),
  )
  el.style.left = left + 'px'
  el.style.top =
    Math.min(
      Math.max(
        10,
        a.bottom + 8 + el.offsetHeight > innerHeight - 22 ? a.top - 9 - el.offsetHeight : a.bottom + 8,
      ),
      innerHeight - el.offsetHeight - 10,
    ) + 'px'
  return true
}
export function modal(content, cls = 'compact', focus) {
  closePop()
  const d = $('#modal')
  d.innerHTML = content
  d.className = cls
  if (!d.open) d.showModal()
  if (focus) requestAnimationFrame(() => $(focus)?.focus())
}
export const modalHead = (title, icon = '') =>
  `<div class="modal-head">${icon ? i(icon, 19, 'violet') : ''}<h2>${esc(title)}</h2><div class="spacer"></div>${ib('dismiss', 'X', 'Close')}</div>`
export function closeModal() {
  const d = $('#modal')
  d.close()
  d.replaceChildren()
}
export function confirmAction(title, desc, button, action, danger = false) {
  modal(
    `${modalHead(title)}<div class="modal-main"><p class="info">${esc(desc)}</p></div><div class="modal-foot">${btn('dismiss', 'Cancel', 'secondary')}${btn('confirm', esc(button), danger ? 'destructive' : 'primary')}</div>`,
  )
  on('confirm', async () => {
    closeModal()
    await action()
  })
}
on('dismiss', closeModal)
on('copy-code', async el => {
  await navigator.clipboard.writeText(el.closest('pre').querySelector('code').textContent)
  toast('Code copied')
})
export function md(text) {
  const safe = DOMPurify.sanitize(marked.parse(text, { async: false, breaks: true }), {
    ALLOWED_TAGS: [
      'p',
      'b',
      'em',
      'i',
      'strong',
      'code',
      'blockquote',
      'pre',
      'ul',
      'ol',
      'li',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'a',
      'del',
      'br',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'hr',
      's',
      'kbd',
    ],
    ALLOWED_ATTR: ['href'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  })
  const box = document.createElement('div')
  box.append(safe)
  box.querySelectorAll('a').forEach(a => {
    const url = a.getAttribute('href') || ''
    a.removeAttribute('href')
    if (/^https?:\/\//i.test(url)) {
      a.dataset.do = 'link'
      a.dataset.value = url
      a.title = url
      a.tabIndex = 0
      a.setAttribute('role', 'link')
    }
  })
  box.querySelectorAll('pre').forEach(p => {
    if (p.querySelector('code')) p.insertAdjacentHTML('afterbegin', ib('copy-code', 'Copy', 'Copy code'))
  })
  return box.innerHTML
}

export function initUI() {
  $$('[data-icon]').forEach(el => {
    el.innerHTML = i(el.dataset.icon, el.closest('#windows') ? 15 : 17)
    if (el.title) el.setAttribute('aria-label', el.title)
  })
  document.addEventListener('click', e => {
    const target = e.target.closest('[data-do]')
    if (target) {
      const handler = actions.get(target.dataset.do)
      if (handler && !target.disabled) {
        if (target.closest('#popover') && !target.hasAttribute('data-keep')) closePop()
        safe(() => handler(target, target.dataset.value, e))
      }
    } else if (e.target === $('#modal')) {
      const rect = e.target.getBoundingClientRect()
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)
        closeModal()
    }
  })
  document.addEventListener('pointerdown', e => {
    const el = $('#popover')
    if (!el.hidden && !el.contains(e.target) && !el.anchor?.contains(e.target)) closePop()
  })
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closePop()
  })
  window.addEventListener('resize', closePop)
  window.addEventListener('unhandledrejection', event => {
    event.preventDefault()
    warn(event.reason)
  })
  $('#modal').addEventListener('close', () => {
    if (!$('#modal').open) $('#modal').replaceChildren()
  })
}
