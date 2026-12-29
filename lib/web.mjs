// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
import http from 'node:http'
import https from 'node:https'
import dns from 'node:dns/promises'
import { isIPv4 } from 'node:net'
import { fileLimit } from './scope.mjs'

// Deny non-public, local, test, multicast, reserved and link-local address space.
// The request uses the vetted address directly. Redirects are revalidated.
export function publicIPv4(addr) {
  if (!isIPv4(addr)) return false
  const [a, b, c] = addr.split('.').map(Number)
  if ([0, 10, 127].includes(a) || a >= 224) return false
  if ((a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31))
    return false
  if (
    a === 192 &&
    (b === 168 ||
      b === 0 ||
      (b === 88 && c === 99) ||
      (b === 31 && c === 196) ||
      (b === 52 && c === 193) ||
      (b === 175 && c === 48))
  )
    return false
  if ((a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113))
    return false
  return true
}

export async function webRequest(args, signal, servers = [], hops = 0) {
  signal.throwIfAborted()
  const { url, method = 'GET', body, headers = {} } = args
  if (
    typeof url !== 'string' ||
    url.length > 8192 ||
    !['GET', 'POST', 'HEAD', 'PUT', 'PATCH', 'DELETE'].includes(method)
  )
    throw Error('Use an HTTP(S) URL and a supported HTTP method.')
  const u = new URL(url)
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password)
    throw Error('Only HTTP(S) URLs without embedded credentials are supported.')
  if (typeof body !== 'undefined' && (typeof body !== 'string' || Buffer.byteLength(body) > 262144))
    throw Error('Invalid HTTP body.')
  const preview = servers.some(s => u.href.startsWith(s.url))
  let address = '127.0.0.1'
  if (!preview) {
    if (
      u.port ||
      u.hostname.includes(':') ||
      /(^|\.)(localhost|local|internal|lan|home|onion)$/i.test(u.hostname)
    )
      throw Error('Only public HTTP(S) on default ports and this chat’s previews are accessible.')
    const addresses = await dns.lookup(u.hostname, { family: 4, all: true })
    if (!addresses.length || !addresses.every(a => publicIPv4(a.address)))
      throw Error('Private and special addresses are blocked.')
    address = addresses[0].address
  }
  const requestHeaders = { 'user-agent': 'OrionHarness/1.0', 'accept-encoding': 'identity' }
  if (!headers || Object.keys(headers).length > 20) throw Error('Invalid headers.')
  for (const [k, v] of Object.entries(headers)) {
    if (
      !/^(accept|accept-language|content-type|if-modified-since|if-none-match|range|authorization|x-[a-z0-9-]+)$/i.test(
        k,
      ) ||
      typeof v !== 'string' ||
      v.length > 4096 ||
      /[\r\n]/.test(v)
    )
      throw Error('Unsupported request header.')
    requestHeaders[k.toLowerCase()] = v
  }
  signal.throwIfAborted()
  const transport = u.protocol === 'https:' ? https : http
  const response = await new Promise((resolve, reject) => {
    const request = transport.request(
      u,
      {
        method,
        headers: requestHeaders,
        agent: false,
        family: 4,
        lookup: (_host, _options, cb) => cb(null, address, 4),
        signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      },
      resolve,
    )
    request.on('error', reject)
    request.end(body)
  })
  if (
    [301, 302, 303, 307, 308].includes(response.statusCode) &&
    response.headers.location &&
    method === 'GET'
  ) {
    response.destroy()
    if (hops >= 4) throw Error('Too many redirects.')
    return webRequest({ url: new URL(response.headers.location, u).href }, signal, [], hops + 1)
  }
  const chunks = []
  let length = 0
  for await (const chunk of response) {
    if ((length += chunk.length) > fileLimit) throw Error('HTTP response exceeds 4 MiB.')
    chunks.push(chunk)
  }
  return {
    status: response.statusCode,
    headers: { 'content-type': response.headers['content-type'] || '' },
    body: Buffer.concat(chunks),
  }
}
