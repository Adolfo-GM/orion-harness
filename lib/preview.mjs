// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
import http from 'node:http'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { cleanPath } from './scope.mjs'

const types = {
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  avif: 'image/avif',
  json: 'application/json',
  wasm: 'application/wasm',
  webmanifest: 'application/manifest+json',
  txt: 'text/plain',
  xml: 'application/xml',
  md: 'text/plain',
  woff2: 'font/woff2',
  woff: 'font/woff',
  otf: 'font/otf',
  ttf: 'font/ttf',
  csv: 'text/csv',
  webm: 'video/webm',
  mp4: 'video/mp4',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
}
const blocked = s => s.split('/').some(part => part.startsWith('.'))
export class PreviewServers {
  constructor(project, onChange = () => {}) {
    this.project = project
    this.notify = onChange
    this.active = new Map()
    this.closed = false
  }
  list() {
    return Array.from(this.active.values(), v => ({ ...v.info }))
  }
  async start({ folder = 1, path: directory = '.', port = 0 }, signal) {
    if (this.closed || this.active.size >= 6) throw Error('Stop an existing preview first.')
    if (!Number.isSafeInteger(port) || (port !== 0 && (port < 1024 || port > 65535)))
      throw Error('Choose a port from 1024 to 65535 or use 0 for automatic selection.')
    const base = cleanPath(directory, true)
    if (blocked(base) || !(await this.project.request(folder, 'stat', [base], signal)).isDirectory)
      throw Error('Select a visible project directory to serve.')
    signal?.throwIfAborted()
    const prefix = '/' + randomBytes(24).toString('base64url') + '/'
    const server = http.createServer(
      { maxHeaderSize: 8192, requestTimeout: 10000, headersTimeout: 5000 },
      async (req, res) => {
        const error = code => {
          res.writeHead(code, { 'Content-Type': 'text/plain' })
          res.end(http.STATUS_CODES[code])
        }
        try {
          if (!['GET', 'HEAD'].includes(req.method)) return error(405)
          if (req.headers.host !== '127.0.0.1:' + port || !req.url.startsWith(prefix)) return error(404)
          const raw = decodeURIComponent(req.url.slice(prefix.length).split('?')[0])
          if (raw.startsWith('/') || blocked(raw)) return error(404)
          let rel = cleanPath(raw, true)
          if (!rel || raw.endsWith('/')) rel = rel ? rel + '/index.html' : 'index.html'
          const ext = path.posix.extname(rel).slice(1).toLowerCase()
          if (!Object.hasOwn(types, ext)) return error(404)
          const bytes = await this.project.request(folder, 'readFileBuffer', [base ? base + '/' + rel : rel])
          res.writeHead(200, {
            'Content-Type': types[ext] + (types[ext].startsWith('text/') ? '; charset=utf-8' : ''),
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'no-store',
            'Referrer-Policy': 'no-referrer',
            'Cross-Origin-Resource-Policy': 'same-origin',
            'X-Frame-Options': 'DENY',
            'Content-Security-Policy':
              "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; sandbox allow-scripts allow-same-origin",
            'Content-Length': bytes.length,
          })
          res.end(req.method === 'HEAD' ? undefined : bytes)
        } catch {
          if (!res.headersSent) error(404)
          else res.destroy()
        }
      },
    )
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen({ port, host: '127.0.0.1', exclusive: true }, resolve)
    })
    if (signal?.aborted || this.closed) {
      server.close()
      throw Error('Preview cancelled.')
    }
    port = server.address().port
    const info = { folder, path: base || '.', port, url: `http://127.0.0.1:${port}${prefix}` }
    this.active.set(port, { server, info })
    this.notify(this.list())
    return info
  }
  stop(port) {
    const entry = this.active.get(port)
    if (!entry) throw Error('This chat does not own a server on that port.')
    this.active.delete(port)
    entry.server.close()
    entry.server.closeAllConnections()
    this.notify(this.list())
    return 'Stopped preview on port ' + port
  }
  close() {
    this.closed = true
    for (const port of [...this.active.keys()]) this.stop(port)
  }
}
