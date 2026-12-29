// Copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
// Fetch data from fixed registries only. No lifecycle, setup or postinstall scripts.
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { unpackTar } from 'modern-tar'
import { unzipSync } from 'fflate'
import semver from 'semver'
import { cleanPath, fileLimit } from './scope.mjs'

const mb = 1024 * 1024
const hosts = new Set(['registry.npmjs.org', 'pypi.org', 'files.pythonhosted.org'])
async function download(url, signal, hash, npmMetadata = false) {
  const u = new URL(url)
  if (u.protocol !== 'https:' || u.port || u.username || u.password || !hosts.has(u.hostname))
    throw Error('Only the official npm and PyPI registries are supported.')
  const response = await fetch(u, {
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
    headers: npmMetadata ? { Accept: 'application/vnd.npm.install-v1+json' } : {},
  })
  if (!response.ok) throw Error(`Registry returned ${response.status} for ${u.pathname.slice(0, 150)}`)
  const parts = []
  let total = 0
  for await (const chunk of response.body) {
    if ((total += chunk.length) > 16 * mb) throw Error('Package download exceeds 16 MiB.')
    parts.push(chunk)
  }
  const bytes = Buffer.concat(parts)
  if (!hash) return JSON.parse(bytes.toString('utf8'))
  const [algorithm, want] = hash.split('-')
  if (
    !['sha512', 'sha256'].includes(algorithm) ||
    createHash(algorithm)
      .update(bytes)
      .digest(algorithm === 'sha512' ? 'base64' : 'hex') !== want
  )
    throw Error('Package integrity check failed.')
  return bytes
}
const npmName = /^(?:@[a-z0-9_][a-z0-9_.-]{0,130}\/)?[a-z0-9_][a-z0-9_.-]{0,130}$/i
const pythonName = /^[a-z\d][a-z\d._-]{0,166}$/i
const normalizePy = name => name.toLowerCase().replace(/[-_.]+/g, '-')
function checkWheel(zip) {
  let total = 0,
    count = 0
  const unpacked = unzipSync(zip, {
    filter: entry => {
      if (++count > 5000 || (total += entry.originalSize) > 32 * mb || entry.originalSize > fileLimit)
        throw Error('Wheel expands beyond the supported size.')
      return !entry.name.endsWith('/')
    },
  })
  return Object.entries(unpacked)
}

export async function install(project, folder, directory, kind, specs, signal) {
  const cwd = cleanPath(directory, true)
  if (!Array.isArray(specs) || specs.some(s => typeof s !== 'string' || s.length > 260) || specs.length > 32)
    throw Error('Specify up to 32 packages.')
  const base = [cwd, kind === 'npm' ? 'node_modules' : '.orion/python'].filter(Boolean).join('/')
  const planned = new Map(),
    packages = new Map(),
    dirs = new Set()
  let total = 0
  const add = (dest, bytes) => {
    const name = cleanPath(dest)
    if (
      !name.startsWith(base + '/') ||
      bytes.length > fileLimit ||
      planned.size >= 6000 ||
      (total += bytes.length) > 48 * mb
    )
      throw Error('The package is outside the portable installer limits.')
    planned.set(name, bytes)
  }
  async function getNpm(name, range = 'latest') {
    if (!npmName.test(name) || name === '__proto__')
      throw Error('Use a registry package name such as lodash or @scope/name.')
    const current = packages.get(name)
    if (current) {
      if (range !== 'latest' && !semver.satisfies(current, range))
        throw Error('Conflicting versions requested for ' + name)
      return
    }
    if (packages.size >= 80) throw Error('Too many dependencies to install at once.')
    const meta = await download('https://registry.npmjs.org/' + name.replace('/', '%2f'), signal, null, true)
    const version = Object.hasOwn(meta['dist-tags'] || {}, range)
      ? meta['dist-tags'][range]
      : semver.maxSatisfying(Object.keys(meta.versions), range)
    const record = meta.versions[version]
    if (!record?.dist?.integrity?.startsWith('sha512-') || record.name !== name)
      throw Error('No matching SHA-512 package for ' + name + '@' + range)
    packages.set(name, version)
    const archive = await download(record.dist.tarball, signal, record.dist.integrity)
    const entries = await unpackTar(gunzipSync(archive, { maxOutputLength: 32 * mb }))
    for (const { header, data } of entries) {
      if (header.type === 'directory') continue
      if (header.type && header.type !== 'file')
        throw Error('Package contains an unsupported link or file type.')
      if (!header.name.startsWith('package/')) throw Error('Invalid npm archive layout.')
      const part = cleanPath(header.name.slice(8))
      if (part.endsWith('.node')) throw Error('Native add-ons are not supported by the portable runtime.')
      add(base + '/' + name + '/' + part, data)
    }
    for (const [dep, version] of Object.entries(record.dependencies || {})) await getNpm(dep, version)
  }
  async function getPython(name, version) {
    if (!pythonName.test(name) || (version && !/^[a-z0-9._+!-]{1,80}$/i.test(version)))
      throw Error('Use a PyPI package name or name==version.')
    name = normalizePy(name)
    if (packages.has(name)) {
      if (version && packages.get(name) !== version) throw Error('Conflicting versions requested for ' + name)
      return
    }
    if (packages.size >= 40) throw Error('Too many Python dependencies.')
    const meta = await download(
      'https://pypi.org/pypi/' + name + (version ? '/' + version : '') + '/json',
      signal,
    )
    const dist = meta.urls.find(r => !r.yanked && /(?:py3|py2\.py3)-none-any\.whl$/i.test(r.filename))
    if (!dist)
      throw Error(name + ' has no compatible pure Python wheel. Native extensions need a different runtime.')
    packages.set(name, meta.info.version)
    const bytes = await download(dist.url, signal, 'sha256-' + dist.digests.sha256)
    for (const [file, data] of checkWheel(bytes)) {
      if (file.endsWith('.pth') || file.includes('.data/scripts/')) continue
      add(base + '/' + cleanPath(file.replace(/^[^/]+\.data\/purelib\//, '')), data)
    }
    for (const request of meta.info.requires_dist || []) {
      if (
        /;\s*.*\bextra\s*(?:==|in)/i.test(request) ||
        /sys_platform\s*==\s*['"](win32|darwin|linux)/i.test(request)
      )
        continue
      const dep = request.match(/^([A-Za-z0-9_.-]+)/)?.[1]
      if (!dep || request.includes('@')) throw Error('Unsupported direct Python dependency.')
      const pinned = request.match(/(?<![<>!])==\s*([a-z\d._+-]+)/i)?.[1]
      await getPython(dep, pinned)
    }
  }
  if (kind === 'npm') {
    if (!specs.length) {
      const manifest = JSON.parse(
        (await project.read(folder, [cwd, 'package.json'].filter(Boolean).join('/'))).text,
      )
      for (const [name, range] of Object.entries(manifest.dependencies || {})) await getNpm(name, range)
    }
    for (const spec of specs) {
      const pos = spec.lastIndexOf('@')
      await getNpm(pos > 0 ? spec.slice(0, pos) : spec, pos > 0 ? spec.slice(pos + 1) : 'latest')
    }
  } else if (kind === 'pip' && specs.length) {
    for (const spec of specs) {
      if (spec.split('==').length > 2) throw Error('Invalid package version.')
      await getPython(...spec.split('=='))
    }
  } else throw Error('Use pip install name[==version] or npm install [name@version].')
  for (const [file, bytes] of planned) {
    const dir = file.slice(0, file.lastIndexOf('/'))
    if (!dirs.has(dir)) {
      await project.request(folder, 'mkdir', [dir, { recursive: true }], signal)
      dirs.add(dir)
    }
    await project.request(folder, 'writeFile', [file, bytes], signal)
  }
  return `Installed ${[...packages].map(([name, v]) => name + '@' + v).join(', ') || '0 packages'} in /work/${folder}/${base} (no install scripts).`
}
