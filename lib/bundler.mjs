// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
import { posix as path } from 'node:path'
import { createRequire } from 'node:module'
import fs from 'node:fs'

let instance
async function init() {
  // Run only the portable browser compiler. All module loading uses the VFS.
  const require = createRequire(import.meta.url)
  const esbuild = require('esbuild-wasm/lib/browser.js')
  const wasmModule = await WebAssembly.compile(fs.readFileSync(require.resolve('esbuild-wasm/esbuild.wasm')))
  globalThis.self ??= globalThis
  await esbuild.initialize({ wasmModule, worker: false })
  return esbuild
}
const internal = new Set([
  'fs',
  'path',
  'assert',
  'buffer',
  'console',
  'crypto',
  'events',
  'os',
  'process',
  'url',
  'util',
  'stream',
  'querystring',
  'string_decoder',
  'timers',
  'zlib',
])
export async function bundle(vfs, cwd, entry, inline, web = false) {
  const compiler = await (instance ??= init())
  let bytes = 0
  const read = async p => {
    const contents = await vfs.readFile(p)
    if ((bytes += contents.length) > 12 * 1024 * 1024) throw Error('Module graph exceeds 12 MiB.')
    return contents
  }
  const file = async p => (await vfs.exists(p)) && (await vfs.stat(p)).isFile
  async function resolveFile(p, depth = 0) {
    for (const ext of ['', '.js', '.mjs', '.ts', '.jsx', '.tsx', '.cjs', '.json'])
      if (await file(p + ext)) return p + ext
    if (depth > 3) return null
    const meta = path.join(p, 'package.json')
    if (await file(meta)) {
      const pkg = JSON.parse(await read(meta))
      const exp = pkg.exports?.['.'] || pkg.exports
      const main =
        pkg.module ||
        exp?.import?.default ||
        exp?.import ||
        exp?.default ||
        (typeof exp === 'string' ? exp : null) ||
        pkg.main
      if (typeof main === 'string') {
        const result = await resolveFile(path.join(p, main), depth + 1)
        if (result) return result
      }
    }
    for (const ext of ['.js', '.ts', '.mjs', '.jsx', '.tsx'])
      if (await file(p + '/index' + ext)) return p + '/index' + ext
    return null
  }
  const virtual = {
    name: 'orion-project',
    setup(build) {
      build.onResolve({ filter: /.*/ }, async args => {
        const spec = args.path
        if (args.kind === 'entry-point' && inline !== undefined)
          return { path: path.join(cwd, 'stdin.js'), namespace: 'source' }
        if (!web && args.importer && internal.has(spec.replace(/^node:/, '')))
          return { path: spec, external: true }
        let target
        const dir = args.importer ? path.dirname(args.importer) : cwd
        if (args.kind === 'entry-point' || spec.startsWith('.') || spec.startsWith('/'))
          target = await resolveFile(path.resolve(dir, spec))
        else {
          let here = dir
          while (here.startsWith('/work/')) {
            target = await resolveFile(path.join(here, 'node_modules', spec))
            if (target) break
            here = path.dirname(here)
          }
        }
        if (!target)
          throw Error('Cannot resolve ' + spec + ' in the project. Install the package or check its path.')
        return { path: target, namespace: 'workspace' }
      })
      build.onLoad({ filter: /.*/ }, async args => {
        const ext = path.extname(args.path).slice(1)
        const loader = ['js', 'ts', 'tsx', 'jsx', 'json', 'css'].includes(ext) ? ext : 'js'
        return { contents: args.namespace === 'source' ? inline : await read(args.path), loader }
      })
    },
  }
  const result = await compiler.build({
    entryPoints: [entry],
    bundle: true,
    format: web ? 'iife' : 'cjs',
    platform: web ? 'browser' : 'neutral',
    target: 'es2022',
    logLevel: 'silent',
    write: false,
    outfile: 'out.js',
    plugins: [virtual],
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  return result.outputFiles.map(f => ({ css: f.path.endsWith('.css'), text: f.text }))
}
