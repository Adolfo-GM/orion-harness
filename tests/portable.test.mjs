// The same checks can run against the stripped tree inside a finished installer.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL, fileURLToPath } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
const parent = fileURLToPath(new URL('../', import.meta.url))
const source = path.resolve(process.env.ORION_STAGED_APP || parent)
const load = name => import(pathToFileURL(path.join(source, 'lib', name + '.mjs')))
const { Project, pickRoot } = await load('scope')
const { Terminal } = await load('terminal')

test('portable utilities work without a native shell or a host interpreter', async t => {
  const tmp = fs.mkdtempSync(path.join(parent, '.test-utilities-'))
  const project = new Project([pickRoot(tmp)])
  const terminal = new Terminal(project)
  t.after(() => {
    terminal.close()
    assert.equal(path.dirname(tmp), path.resolve(parent))
    fs.rmSync(tmp, { recursive: true, force: true })
  })
  const probes = [
    [
      'mkdir -p demo; cd demo; echo alpha > test.txt; cp test.txt other.txt; mv other.txt backup.txt; ls',
      /backup.txt/,
    ],
    ['rg alpha .', /alpha/],
    ["grep alpha test.txt | sed s/alpha/beta/ | awk '{print $1}'", /beta/],
    ['echo 12 | wc -c', /3/],
    ['cat test.txt | base64', /YWxwaGEK/],
    ['echo \'{"month":"December"}\' | jq -r .month', /December/],
    ['echo "answer: 42" | yq .answer', /42/],
    ['file test.txt', /text/i],
    ['python -c "import sys; print(sys.version)"', /Orion/],
    ['node -e "console.log(2+2)"', /4/],
    ['sqlite3 :memory: "select 42;"', /42/],
    ['echo abc | sha256sum', /edeaaff3/],
    ['gzip -c test.txt | gunzip -c', /alpha/],
    ['echo "Moon 🌙" | gzip -c > moon.gz; gunzip -c < moon.gz', /Moon 🌙/],
    ['echo AP+A | base64 -d > binary.dat; cat binary.dat | base64', /AP\+A/],
    ['tar -cf archive.tar test.txt; tar -tf archive.tar', /test.txt/],
    ['find . -name test.txt', /test.txt/],
    ['tree .', /backup.txt/],
    ['rm backup.txt; ls', /test.txt/],
  ]
  const failed = []
  for (const [command, expected] of probes) {
    const result = await terminal.run({ command })
    if (result.exit || !expected.test(result.out))
      failed.push([command, result.exit, result.out.slice(0, 140), result.err.slice(0, 260)])
  }
  assert.deepEqual(failed, [])
})
