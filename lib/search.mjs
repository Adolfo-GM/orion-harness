// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
import { webRequest } from './web.mjs'

function clean(value, n) {
  return String(value || '')
    .replace(/<[^>]*>/g, '')
    .replaceAll('&amp;', '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n)
}
export async function searchWeb({ query, count = 5 }, signal, braveKey = '') {
  if (typeof query !== 'string' || !query.trim() || query.length > 400)
    throw Error('Use a short search query of up to 400 characters.')
  count = Number.isInteger(count) ? Math.max(1, Math.min(count, 10)) : 5
  const q = encodeURIComponent(query.trim())
  const endpoint = braveKey
    ? `https://api.search.brave.com/res/v1/web/search?q=${q}&count=${count}`
    : `https://puri.li/api/search?q=${q}&limit=${count}`
  const headers = braveKey
    ? { 'X-Subscription-Token': braveKey, Accept: 'application/json' }
    : { Accept: 'application/json' }
  const result = await webRequest({ url: endpoint, headers }, signal)
  if (result.status !== 200)
    throw Error('Search returned HTTP ' + result.status + '. Check connectivity and search settings.')
  const data = JSON.parse(result.body.toString())
  const rows = braveKey ? data?.web?.results : data.results
  const results = []
  for (const row of rows || []) {
    try {
      const url = new URL(row.url)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) continue
      results.push({
        title: clean(row.title, 250),
        url: url.href.slice(0, 1800),
        snippet: clean(row.description || row.snippet, 700),
      })
      if (results.length === count) break
    } catch {}
  }
  return { engine: braveKey ? 'Brave Search' : 'Purili', results }
}
