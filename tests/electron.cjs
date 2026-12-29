// Run after npm run bundle, with Playwright available and an Electron runtime.
const { _electron: electron } = require('playwright')
const { createServer } = require('node:http')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const env = process.env,
  source = path.resolve(__dirname, '..')
const base = path.resolve(env.ORION_TEST_DIR || path.join(source, '..'))
const tmp = fs.mkdtempSync(path.join(base, 'orion-ui-'))
const projectA = path.join(tmp, 'Nightfall'),
  projectB = path.join(tmp, 'Docs'),
  profile = path.join(tmp, 'profile')
fs.mkdirSync(projectA)
fs.mkdirSync(projectB)
fs.writeFileSync(path.join(projectA, 'index.html'), '<h1>Orion preview</h1>')
fs.writeFileSync(path.join(projectB, 'notes.md'), '# Release notes\n')
const exe = env.ORION_EXE || path.join(base, 'win', 'electron.exe')
let app,
  page,
  server,
  port,
  errors = [],
  warnings = [],
  reviewed = 0,
  requests = 0
const runArgs = [...(env.ORION_EXE ? [] : [source]), '--user-data-dir=' + profile]
function mock() {
  server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/v1/models')
      return res.end(JSON.stringify({ data: [{ id: 'gpt-6.3-astra' }, { id: 'test-scope' }] }))
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    requests++
    assert.equal(req.headers.authorization, 'Bearer orion-TEST-ONLY')
    const reply = value => res.end(JSON.stringify({ output: [value] }))
    const text = s =>
      reply({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: s }] })
    if (body.instructions.includes('independent permission reviewer')) {
      reviewed++
      return text('{"allow":true,"reason":"Scoped to the user request."}')
    }
    const latest = body.input.at(-1)
    if (latest.call_id === 'online-search') {
      assert.match(latest.output, /Purili/)
      assert.match(latest.output, /https?:/)
      return text('Search verified.')
    }
    if (latest.content?.includes('constellation')) {
      assert.ok(body.tools.some(t => t.name === 'web_search'))
      return reply({
        type: 'function_call',
        call_id: 'online-search',
        name: 'web_search',
        arguments: JSON.stringify({ query: 'Orion constellation', count: 2 }),
      })
    }
    if (latest.type === 'function_call_output')
      return text('Created **release.md** in your documentation folder.\n\n\`\`\`text\nVerified\n\`\`\`')
    if (latest.content.includes('review'))
      return reply({
        type: 'function_call',
        call_id: 'two',
        name: 'read_file',
        arguments: JSON.stringify({ folder: 2, path: 'release.md' }),
      })
    if (latest.content.includes('full'))
      return reply({
        type: 'function_call',
        call_id: 'three',
        name: 'terminal_run',
        arguments: JSON.stringify({ command: 'python -c "print(42)"' }),
      })
    return reply({
      type: 'function_call',
      call_id: 'one',
      name: 'create_file',
      arguments: JSON.stringify({ folder: 2, path: 'release.md', content: '# Orion\nVerified.' }),
    })
  })
  return new Promise(resolve =>
    server.listen(0, '127.0.0.1', () => {
      port = server.address().port
      resolve()
    }),
  )
}
async function launch() {
  app = await electron.launch({
    executablePath: exe,
    args: runArgs,
    cwd: base,
    timeout: 30000,
    env: { ...env, ORION_LLAMA_DIR: env.ORION_TEST_BIN || path.join(base, 'bin', 'win32-x64') },
  })
  app.process().stderr.on('data', chunk => {
    const s = String(chunk)
    if (!/Debugger|help, see|experimental|stripTypeScriptTypes|security warning|DevTools listening/i.test(s))
      warnings.push(s.slice(0, 350))
  })
  page = await app.firstWindow({ timeout: 25000 })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200))
  })
  page.setDefaultTimeout(8500)
  await page.waitForSelector('#network:has-text("Offline"), #network:has-text("Online")')
  await app.evaluate(
    ({ dialog }, [a, b, m]) => {
      dialog.showOpenDialog = async (_win, options) => ({
        canceled: false,
        filePaths: options.filters ? [m] : [a, b],
      })
    },
    [projectA, projectB, env.ORION_TEST_GGUF],
  )
}
const click = s => page.locator(s).first().click()
const action = name => click('[data-do="' + name + '"]')
const wait = s => page.waitForSelector(s)
const fill = (s, text) => page.locator(s).fill(text)
async function snap(name) {
  if (!env.ORION_SCREENSHOTS) return
  await page.waitForTimeout(200)
  await page.screenshot({ path: path.join(base, name + '.png'), scale: 'css' })
}
async function prompt(text) {
  await fill('#prompt', text)
  await page.keyboard.press('Enter')
}
async function terminal(command, needle) {
  await fill('#cmd', command)
  await page.keyboard.press('Enter')
  await wait('#tty:has-text("' + needle + '")')
  await page.waitForFunction(() => !document.querySelector('#cmd').readOnly)
}
async function finish() {
  await page.waitForFunction(
    () =>
      !document.querySelector('#submit').classList.contains('busy') &&
      !document.querySelector('#promptBox').hidden,
    null,
    { timeout: 30000 },
  )
}
async function suite() {
  await mock()
  await launch()
  await snap('Orion')
  await action('project-new')
  await action('add-folders')
  await wait('.folder-row:has-text("Docs")')
  await snap('two-folders')
  await action('save-project')
  await wait('#folders:has-text("Nightfall")')
  assert.match(await page.locator('#mode').textContent(), /Ask for approval/)
  await click('#filesButton')
  await click('.tree-item.file')
  await fill('#source', '<h1>Verified</h1>')
  await page.keyboard.press('Control+s')
  await wait('#toast:has-text("Saved")')
  assert.equal(fs.readFileSync(path.join(projectA, 'index.html'), 'utf8'), '<h1>Verified</h1>')
  await click('#terminalButton')
  await terminal('mkdir src && ls', 'index.html')
  await terminal('python -c "print(6*7)"', '42')
  await terminal('serve', 'Networking and servers are disabled')
  await click('#network')
  await click('[data-do="set-network"][data-value="online"]')
  await wait('#network:has-text("Online")')
  await terminal('serve', 'Serving')
  await snap('terminal-editor')
  const url = await page.locator('#servers [data-do="server-open"]').getAttribute('title')
  assert.equal(await fetch(url).then(r => r.text()), '<h1>Verified</h1>')
  await action('server-stop')
  await page.waitForSelector('.serving', { state: 'hidden' })
  await assert.rejects(fetch(url))
  await click('#filesButton')
  await click('#terminalButton')
  await action('providers')
  await click('[data-do="settings-view"][data-value="openai"]')
  await fill('#apiUrl', 'http://127.0.0.1:' + port + '/v1')
  await fill('#apiKey', 'orion-TEST-ONLY')
  await action('refresh-models')
  await wait('#settingsPage:has-text("2 discovered")')
  assert.ok(!fs.readFileSync(path.join(profile, 'orion-state.json'), 'utf8').includes('orion-TEST-ONLY'))
  await page.keyboard.press('Escape')
  await click('#chooseModel')
  await snap('models-connected')
  await click('.model-item:has-text("GPT-6.3 Astra")')
  await click('#effort')
  await page.locator('#reason').focus()
  await page.keyboard.press('End')
  await wait('#effort:has-text("Max")')
  await snap('effort')
  await click('h1')
  await prompt('Create release.md in the Docs folder.')
  await wait('#approval [data-do=allow]')
  assert.ok(!fs.existsSync(path.join(projectB, 'release.md')))
  assert.match(await page.locator('.action-path').innerText(), /release.md/)
  assert.match(await page.locator('#approval').innerText(), /Verified/)
  await snap('approval')
  await action('allow')
  await wait('.assistant .markdown')
  await finish()
  assert.equal(fs.readFileSync(path.join(projectB, 'release.md'), 'utf8'), '# Orion\nVerified.')
  assert.ok(!fs.existsSync(path.join(projectA, 'release.md')))
  if (env.ORION_NETWORK_TEST) {
    await prompt('Search for the Orion constellation.')
    await wait('#approval:has-text("Orion constellation")')
    await action('allow')
    await page.waitForSelector('.assistant .markdown:has-text("Search verified.")', { timeout: 32000 })
    await finish()
    await click('.log.done:has-text("Web results") summary')
    await wait('.web-results button.web-title')
    assert.match(await page.locator('.web-title').first().getAttribute('data-value'), /^https?:/)
    await snap('web-search')
    await click('.log.done:has-text("Web results") summary')
    console.log('Verified live web search through manual tool approval.')
  }
  await click('#mode')
  await click('[data-do="set-mode"][data-value="review"]')
  await wait('#mode:has-text("Approve for me")')
  await prompt('Please review release.md.')
  await wait('.log.done:has-text("Read file")')
  await finish()
  assert.equal(reviewed, 1)
  await click('#mode')
  await click('[data-do="set-mode"][data-value="full"]')
  await action('confirm')
  await wait('#mode:has-text("Full access")')
  await click('#terminalButton')
  await prompt('Use full access to calculate 6 times 7.')
  await wait('.log.done:has-text("Run command")')
  await finish()
  await page.waitForFunction(() => !document.querySelector('#cmd').readOnly)
  await wait('#tty:has-text("42")')
  await snap('conversation')
  await click('#terminalButton')
  await action('new')
  await wait('#welcome')
  assert.equal(await page.locator('.chat-row').count(), 2)
  await click('#network')
  await click('[data-do="set-network"][data-value="offline"]')
  await wait('#network:has-text("Offline")')
  if (env.ORION_TEST_GGUF) {
    await click('#chooseModel')
    await action('pick-gguf')
    await wait('#chooseModel:has-text("Qwen")')
    await action('providers')
    await click('[data-do="settings-view"][data-value="llama"]')
    await page.selectOption('#toolMode', 'chat')
    await action('account-save')
    await wait('#toast:has-text("Settings saved")')
    await page.keyboard.press('Escape')
    await prompt('Answer using one digit only. 2 plus 2 equals')
    await page.waitForSelector('.assistant .markdown', { timeout: 45000 })
    await finish()
    console.log('Live local answer:', (await page.locator('.markdown').first().innerText()).slice(0, 75))
    await snap('local-inference')
  }
  await action('search')
  await fill('#query', 'release.md')
  await click('#matches button')
  await wait('.log.done:has-text("Run command")')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 640))
  await click('#filesButton')
  await click('#terminalButton')
  await snap('small')
  await app.close()
  app = null
  await launch()
  await wait('.log.done:has-text("Run command")')
  assert.equal(await page.locator('.chat-row').count(), 2)
  assert.equal(await page.locator('#mode').textContent(), 'Full access')
  assert.ok((await page.locator('#chooseModel').innerText()).includes('GPT-6.3'))
  await prompt('Please review the file again.')
  await page.waitForFunction(
    n => document.querySelectorAll('.log.done').length === n,
    env.ORION_NETWORK_TEST ? 5 : 4,
  )
  await finish()
  assert.equal(errors.length, 0, errors.join('\n'))
  console.log(
    'PASSED: native app, two folders, editor, shell, server, network switch, protected key, model selection, effort, all approval modes, model tools, chat search and restart. Requests:',
    requests,
  )
}
suite()
  .catch(async e => {
    console.error(e.stack)
    if (page && !page.isClosed()) {
      console.log((await page.locator('body').innerText()).slice(-1150))
      await snap('failed')
    }
    process.exitCode = 1
  })
  .finally(async () => {
    if (warnings.length || errors.length) console.log({ warnings, errors })
    if (app) {
      try {
        await app.evaluate(({ dialog }) => {
          dialog.showMessageBox = async () => ({ response: 1 })
        })
        await app.close()
      } catch {}
    }
    server?.closeAllConnections()
    server?.close()
    if (path.dirname(tmp) === base && path.basename(tmp).startsWith('orion-ui-'))
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 4, retryDelay: 500 })
  })
