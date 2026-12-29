import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Project, pickRoot } from '../lib/scope.mjs'
import { Terminal } from '../lib/terminal.mjs'
import { publicIPv4 } from '../lib/web.mjs'

function fixture(t, online = false) {
  const base = fileURLToPath(new URL('../', import.meta.url))
  const dir = fs.mkdtempSync(path.join(base, '.test-commands-'))
  const project = new Project([pickRoot(dir)])
  const term = new Terminal(project, () => {}, online)
  t.after(() => {
    term.close()
    assert.equal(path.dirname(dir), path.resolve(base))
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const run = async (command, ok = true) => {
    const r = await term.run({ command })
    if (ok) assert.equal(r.exit, 0, command + ' ' + r.err)
    else assert.notEqual(r.exit, 0, command)
    return (r.out + r.err).trim()
  }
  return { dir, project, term, run }
}

test('the virtual shell gives useful system facts without a host shell', async t => {
  const { run } = fixture(t)
  assert.equal(await run('whoami'), 'orion')
  assert.match(await run('systeminfo'), /processors/)
  assert.equal(await run('date +%Y'), String(new Date().getFullYear()))
  assert.equal(await run('echo "hello world" | tr a-z A-Z'), 'HELLO WORLD')
  assert.match(await run('help'), /Orion/)
  assert.equal(await run('pwd'), '/work/1')
  await run('sh -c "pwd"', false)
})

test('Orion Python implements classes, functions, JSON, comprehensions, with, and exception handling', async t => {
  const { project, run } = fixture(t)
  await project.change(1, 'demo.py', 'create_file', {
    content: `from pathlib import Path
import json, sys
class Acc:
    def __init__(self, start=1):
        self.value = start
    def add(self, n):
        self.value += n
        return self.value
a = Acc(2)
v = [a.add(i) for i in range(5) if i % 2 == 0]
with open("test.json","w") as f:
    json.dump({"v":v},f)
try:
    Path("../nope").write_text("outside")
except PermissionError:
    print("blocked")
print(f"{sys.argv[1]} {sum(json.loads(Path('test.json').read_text())['v'])}")
`,
  })
  assert.equal(await run('python demo.py hello'), 'blocked\nhello 14')
  assert.deepEqual(JSON.parse((await project.read(1, 'test.json')).text), { v: [2, 4, 8] })
  await run('python -c "import subprocess"', false)
  await run('python -c "import os; os.system(\'dir\')"', false)
  assert.match(await run('python -c "print(2+3)"'), /5/)
  await run('python -c "print(open(\'/etc/passwd\').read())"', false)
})

test('writes cannot fall through to the in-memory base outside a selected folder', async t => {
  const { run } = fixture(t)
  for (const cmd of [
    'mkdir /tmp/orion-test',
    'touch ../sibling',
    'mkdir /work/2',
    'echo data > /outside',
    'touch /bin/fake',
  ])
    await run(cmd, false)
  await run('mkdir -p nested/a')
  assert.equal(
    await run(
      'python -c "from pathlib import Path; print((Path.cwd() / \'nested/a/test.txt\').parent.relative_to(Path.cwd()))"',
    ),
    'nested/a',
  )
  await run('python -c "from pathlib import Path; Path.cwd().parent.joinpath(\'oops\').touch()"', false)
})

test('Python traverses project folders, works with CSV, and handles regular expressions', async t => {
  const { project, run } = fixture(t)
  await project.change(1, 'records/old/files.csv', 'create_file', {
    content: 'name,body\r\none,"red, blue"\r\ntwo,blue\r\n',
  })
  const program = `from pathlib import Path
from collections import Counter
import os, re, csv
words = []
for p in Path('.').rglob('*.csv'):
    print(p.name)
    with p.open() as f:
        for row in csv.DictReader(f):
            words.extend(re.findall(r'\\w+', row['body']))
print(Counter(words).most_common(1)[0][0])
print(re.sub('BLUE', 'black', 'blue blue', flags=re.I))
print(len(list(os.walk('records'))))
with open('summary.csv','w') as f:
    writer = csv.writer(f)
    writer.writerow(['name', 'color'])
    writer.writerow(['test', 'blue,red'])
x = "NL"
print(x)
`
  await project.change(1, 'script.py', 'create_file', { content: program })
  assert.equal(await run('python script.py'), 'files.csv\nblue\nblack black\n2\nNL')
  assert.equal((await project.read(1, 'summary.csv')).text, 'name,color\r\ntest,"blue,red"\r\n')
})

test('Offline rejects servers, HTTP, Python network access, and registry requests', async t => {
  const { run, term } = fixture(t)
  for (const command of [
    'curl https://example.com',
    'npm install dayjs',
    'pip install six',
    'python -m http.server',
    'serve',
    'python -c "import requests; requests.get(\'https://example.com\')"',
  ])
    assert.match(await run(command, false), /offline/i)
  assert.deepEqual(term.servers.list(), [])
})

test('preview directories are isolated and stop on mode change', async t => {
  const { run, term, project } = fixture(t, true)
  await project.change(1, 'web/index.html', 'create_file', { content: '<h1>project</h1>' })
  await project.change(1, 'web/.hidden.txt', 'create_file', { content: 'private' })
  await project.change(1, 'sibling.txt', 'create_file', { content: 'other' })
  await run('python -m http.server 0 --directory web')
  const { url, port } = term.servers.list()[0]
  const res = await fetch(url)
  assert.equal(await res.text(), '<h1>project</h1>')
  for (const tail of [
    '../sibling.txt',
    '%2e%2e%2fsibling.txt',
    '.hidden.txt',
    '%2Ehidden.txt',
    '..%5csibling.txt',
    '%2Fetc%2Fpasswd',
    'sibling.txt',
  ])
    assert.equal((await fetch(url + tail)).status, 404)
  assert.equal((await fetch(url, { method: 'POST' })).status, 405)
  assert.equal((await fetch(new URL(url).origin)).status, 404)
  assert.equal(await run('curl ' + url), '<h1>project</h1>')
  assert.match(await run('serve list'), new RegExp(String(port)))
  await run('serve stop ' + port)
  await assert.rejects(fetch(url))
  await run('serve web')
  const url2 = term.servers.list()[0].url
  term.setOnline(false)
  await assert.rejects(fetch(url2))
  await run('serve web', false)
})
test('online HTTP still denies unrelated local services', async t => {
  const { run } = fixture(t, true)
  for (const ip of [
    '127.0.0.1',
    '192.168.0.2',
    '10.1.1.1',
    '169.254.169.254',
    '100.80.1.1',
    '0.0.0.0',
    '::1',
  ])
    assert.equal(publicIPv4(ip), false)
  await run('curl http://127.0.0.1:9876', false)
})
test('ES modules bundle and run in the JS guest', async t => {
  const { project, run } = fixture(t)
  await project.change(1, 'helper.js', 'create_file', { content: 'export function inc(v){return v+1}' })
  await project.change(1, 'entry.js', 'create_file', {
    content: 'import {inc} from "./helper.js"; console.log(inc(41))',
  })
  assert.equal(await run('node entry.js'), '42')
  await run('esbuild entry.js --bundle --outfile=dist/main.js')
  assert.match((await project.read(1, 'dist/main.js')).text, /console/)
})
test(
  'online registry smoke test fetches a pure Python package and a JS module',
  { skip: !process.env.ORION_NETWORK_TEST },
  async t => {
    const { run, project } = fixture(t, true)
    assert.match(await run('curl -s https://example.com'), /Example Domain/)
    await run('pip install is-even==1.0.0')
    assert.equal(await run('python -c "import is_even; print(is_even.__version__)"'), '1.0.0')
    await run('npm install is-number@7.0.0')
    assert.match((await project.read(1, 'node_modules/is-number/package.json')).text, /is-number/)
    assert.equal(await run(`node -e "const check=require('is-number');console.log(check(3))"`), 'true')
  },
)
