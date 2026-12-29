// Stage only files used at runtime. No package manager, tests, keys, or model weights.
import fs from 'node:fs'
import path from 'node:path'
const root = path.resolve('.'),
  out = path.resolve(process.argv[2] || 'build-out/app')
const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8')).packages
const pick = (src, dest = src) => {
  const file = path.join(root, src)
  const target = path.join(out, dest)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.copyFileSync(file, target)
}
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(
  path.join(out, 'package.json'),
  JSON.stringify(
    Object.fromEntries(
      ['name', 'productName', 'description', 'author', 'license', 'version', 'main', 'private'].map(k => [
        k,
        manifest[k],
      ]),
    ),
  ),
)
for (const file of [
  'main.cjs',
  'preload.cjs',
  'NOTICE',
  'LICENSE',
  'LLAMA-LICENSE',
  'assets/mark.png',
  'assets/orion.png',
  'assets/night.png',
  'assets/traveler.png',
  'assets/orion.ico',
])
  pick(file)
for (const dir of ['ui', 'shared', 'lib'])
  for (const item of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (item.isFile() && /\.(?:mjs|html|css|js|woff2)$/.test(item.name))
      pick(path.relative(root, path.join(item.parentPath, item.name)))
  }

const included = new Set()
function include(name) {
  if (included.has(name)) return
  included.add(name)
  if (name !== 'just-bash')
    for (const dep of Object.keys(lock['node_modules/' + name].dependencies || {})) include(dep)
}
for (const module of [
  'just-bash',
  'diff',
  'guarded-fetch',
  'run',
  'seek-bzip',
  'sprintf-js',
  'sql.js',
  'turndown',
  'modern-tar',
  'semver',
  'fflate',
  'esbuild-wasm',
])
  include(module)
for (const name of included) {
  const dir = path.join('node_modules', name)
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const rel = path.relative(dir, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/')
    if (
      !/\.(?:[mc]?js|json|wasm)$/.test(rel) ||
      /(^|\/)(tests?|docs?|bin|examples?|benchmark|coverage|__tests__)\//.test(rel)
    )
      continue
    if (rel !== 'package.json') {
      if (name === 'esbuild-wasm' && !['esbuild.wasm', 'lib/browser.js'].includes(rel)) continue
      if (name === 'sql.js' && !['dist/sql-wasm.js', 'dist/sql-wasm.wasm'].includes(rel)) continue
      if (
        name === 'just-bash' &&
        (!rel.startsWith('dist/bundle/') || /\/(index.cjs|browser.js|worker.js|python3-.*\.js)$/.test(rel))
      )
        continue
    }
    pick(path.join(dir, rel))
  }
}
let notice =
  'Third-party notices for Orion Harness\n\nElectron and Chromium notices are supplied with the application runtime.\nThe llama.cpp license is included as LLAMA-LICENSE.\n'
for (const [k, v] of Object.entries(lock)) {
  if (!k || v.dev || v.optional) continue
  const name = k.slice('node_modules/'.length)
  notice +=
    '\n\n' +
    name +
    ' ' +
    v.version +
    ' · ' +
    v.license +
    '\nhttps://www.npmjs.com/package/' +
    name +
    '/v/' +
    v.version +
    '\n\n'
  for (const file of fs.readdirSync(k))
    if (
      /^(licen[sc]e|copying|notice|third.party.notices|ofl)\b/i.test(file) &&
      fs.statSync(path.join(k, file)).isFile()
    )
      notice += fs.readFileSync(path.join(k, file), 'utf8') + '\n'
}
fs.writeFileSync(path.join(out, 'THIRD-PARTY-NOTICES.txt'), notice)
console.log('Staged', included.size, 'runtime packages in', out)
