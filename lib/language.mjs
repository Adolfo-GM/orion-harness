// Orion shell, copyright 2026 Adolfo GM, OrionLabs. Licensed under Apache-2.0.
// This grammar produces literal argument vectors. There is no host shell path.
const operators = new Set(['&&', '||', ';', '|', '>', '>>', '<'])
export function parseCommand(source, single = false) {
  if (typeof source !== 'string' || !source.trim() || source.length > 32768 || source.includes('\0'))
    throw Error('Enter a command up to 32,768 characters.')
  const entries = []
  let entry = { words: [], op: '' },
    quote = '',
    started = false,
    token = '',
    redirect = null
  const flush = () => {
    if (!started) return
    if (redirect) {
      if (redirect === '<') entry.input = token
      else {
        entry.output = token
        entry.append = redirect === '>>'
      }
      redirect = null
    } else entry.words.push(token)
    token = ''
    started = false
  }
  function cut(op) {
    flush()
    if (redirect) throw Error('Specify a file after redirection.')
    if (!entry.words.length) {
      if (op === ';') return
      throw Error('Missing command.')
    }
    entries.push(entry)
    entry = { words: [], op }
  }
  for (let i = 0; i < source.length; i++) {
    let c = source[i]
    if (c === '\\' && quote !== "'") {
      if (++i >= source.length) throw Error('Incomplete escape.')
      if (quote && !['\\', '"', '$', '\n'].includes(source[i])) token += '\\'
      if (source[i] !== '\n') {
        token += source[i]
        started = true
      }
    } else if (quote) {
      if (c === quote) quote = ''
      else token += c
    } else if (c === '"' || c === "'") {
      quote = c
      started = true
    } else if (c === '#' && !started) {
      while (i < source.length && source[i] !== '\n') i++
      cut(';')
    } else if (c === '\n') cut(';')
    else if (/\s/.test(c)) flush()
    else if (c === '\x60' || (c === '$' && source[i + 1] === '('))
      throw Error('Command substitution is unavailable.')
    else if (';&|<>'.includes(c)) {
      if (operators.has(c + source[i + 1])) c += source[++i]
      if (!operators.has(c)) throw Error('Use the terminal background option instead of &.')
      if (c.includes('>') || c === '<') {
        flush()
        if (redirect) throw Error('Missing path.')
        redirect = c
      } else cut(c)
    } else {
      token += c
      started = true
    }
  }
  if (quote) throw Error('Unfinished quote.')
  if (entry.words.length || started || redirect) cut(';')
  else if (entry.op && entry.op !== ';') throw Error('Expected another command.')
  if (!entries.length || entries.length > 80) throw Error('Enter 1 to 80 commands.')
  if (single && entries.length !== 1) throw Error('Send each command as a separate tool call for approval.')
  return entries
}

export const utilities =
  'echo cat printf ls mkdir mktemp rmdir touch rm cp mv chmod pwd head tail wc stat grep fgrep egrep rg sed awk sort uniq comm cut paste tr rev nl fold expand unexpand strings split column join tee find basename dirname tree du printenv true false clear jq base64 diff date sleep seq expr md5sum sha1sum sha256sum file tac od gzip gunzip zcat tar yq xan sqlite3 whoami'.split(
    ' ',
  )
export const extras =
  'cd help which history serve http-server python python3 pip pip3 npm node js-exec esbuild uname systeminfo sysinfo uptime nproc free arch now curl wget'.split(
    ' ',
  )
export const commandNames = new Set([...utilities, ...extras])
export const helpText = `Orion virtual terminal   •   /work/1, /work/2, …
Files     ls  cd  pwd  mkdir  touch  cp  mv  rm  cat  tree  find  stat
Search    rg  grep  sed  awk  head  tail  wc  sort  uniq  diff  jq
Runtime   python  python3  node  js-exec  esbuild  sqlite3
System    whoami  date  now  uname  systeminfo  uptime  nproc  free
Online    curl  wget  pip install  npm install  serve  http-server
Preview   serve [folder] [--port N]  •  serve list  •  serve stop PORT
Syntax    quotes  |  &&  ||  ;  >  >>  <   •   help all for every command
Paths     Only numbered project mounts reach disk. No host executables.`
