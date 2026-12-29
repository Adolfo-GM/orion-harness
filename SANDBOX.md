# Orion Harness sandbox and data handling

## What the boundary covers

Orion treats model responses, web results, command arguments, package contents and project text as untrusted data. Its file and terminal tools operate through selected project folders. The approval setting controls who authorizes an action. It never expands the filesystem permissions or switches on the network.

**Full access** can still damage or remove files in any selected folder. Keep backups, review folder choices and avoid granting broad directories. Online actions can transmit project content. Choose **Ask for approval** for unfamiliar code or sensitive projects.

## Folder selection and file tools

1. The desktop folder picker issues a token for each root. A model cannot add a folder, edit a connection, or open an arbitrary native dialog through its tool set.
2. The broker records each canonical path and filesystem identity. It checks the root again on use. Drive roots, overlapping selections and folders overlapping the app's installed resources or private data are rejected.
3. A tool addresses a folder by number and a path relative to that root. The broker rejects parent traversal, drive prefixes, alternate streams, device names, links, files with multiple hard links, different-device mount points and special files. The terminal can change between numbered project mounts. Ordinary virtual parent navigation that resolves to another selected folder stays within the project.
4. All project filesystem requests go through the same broker, including terminal commands, Python, guest JavaScript, registry extraction and previews. Operations are serialized per project. Nonempty directory removal and changes to a root itself are blocked.
5. Text edits use UTF-8 and support whole-file writes, appending, one unique literal replacement, or an inclusive 1-based line range. An empty replacement deletes the range. The editor checks a content digest on save so it can warn about concurrent changes. The per-file tool limit is 4 MiB.

Orion checks the paths presented by the agent. It is an application-level boundary. It has not been independently audited. It cannot guarantee protection against a compromised OS, compromised native runtime, unusual filesystems, same-device bind mounts or a separate local program racing the folder checks. Keep selected folders on trusted local storage. Do not run generated scripts through an external terminal or configure an external watcher to execute new files automatically unless you trust them.

## Command execution and Python

The command grammar accepts a fixed command set and literal argument arrays. No user-supplied command is sent to a host shell. Selected utility implementations come from just-bash. Synthetic system files and virtual user information are separate from the host. `whoami` returns `orion`. The date, timezone, OS family, release, architecture, processor information, memory totals and uptime are available as read-only system facts. Environment variables and credentials from the desktop process are not forwarded to the terminal worker.

Orion Python parses source into its own syntax tree and evaluates it using an explicit set of values, functions and modules. It cannot call the system Python interpreter, create host subprocesses, load native extension modules or directly open OS sockets. Files and HTTP requests pass through the same project and network brokers as the other tools. Code such as `Path("../other.txt").unlink()` at the first mount’s root will fail. Python can edit files in another selected mount when the path explicitly resolves there.

Common features include loops, classes, simple imports, functions, exceptions, list comprehensions and file context managers. Library coverage is partial. Regular expressions accept a common subset of Python and JavaScript syntax. Numeric and string behavior follows the portable runtime in some cases. Some Python packages will install and still require features outside this interpreter. JavaScript uses an isolated QuickJS guest and the portable esbuild compiler. There is no general native process manager, unrestricted shell, CPython ABI or interactive TTY.

**Interactive terminal** input is a direct user action. Chat approvals govern requests from models. Ask and Approve for me accept one shell command per tool request. One Python program or guest JS command can still perform several allowed file operations. Inspect scripts and redirections as a unit. Terminal input can be supplied up front. Read the log or interrupt work with the stop button. Use `help all` for the command list.

## Network and preview behavior

| Capability | Offline | Online |
| --- | --- | --- |
| Project file tools and virtual commands | Available | Available |
| Bundled GGUF inference | Available | Available |
| Trusted loopback model endpoint | Available | Available |
| Cloud inference | Blocked | Configured providers |
| Search, web requests, registry downloads | Blocked | Available |
| Localhost preview | Blocked | Available |

The network setting applies per chat. Switching offline cancels the run, interrupts its terminal and stops its preview servers. It does not erase past results or disable other chats. Orion's own local GGUF engine uses an authenticated transient loopback port and starts with offline inference enabled. A loopback service that you configure independently could itself contact remote servers. Orion cannot govern that program’s outbound traffic.

Search uses a 400-character query limit and returns up to ten results. Purili is the keyless default. A user-supplied Brave Search token switches the backend. The web tool permits public HTTP and HTTPS on default ports through a validated IPv4 address. Private network targets and unrelated localhost services are blocked. The chat’s own tokenized preview URLs are the only local web-tool exception. Downloads are bounded and no browser cookies or provider keys are injected into generic web requests.

Static previews bind to `127.0.0.1` and use a random URL path. Keep this URL private. Only GET and HEAD are accepted. The server reads supported static file types beneath the selected preview directory. It has no directory listing, upload route or native server-side execution. Dotfiles, hidden path segments and links are rejected. A restrictive content policy limits external resources. Use relative URLs and local assets. Always inspect HTML from unknown sources before opening it in your browser.

Portable npm and PyPI installation uses fixed HTTPS registries and verifies archive digests. Files are written beneath the current project directory in `node_modules` or `.orion/python`. No lifecycle scripts or native extensions are executed. Version resolution is intentionally limited. The installer handles ordinary registry names and pinned versions, with limits on total dependency count and expanded size.

## Approval and model data

- Ask shows a readable preview plus an expandable argument record before every agent tool. Rejection stops the run.
- Approve for me uses a fresh request to the selected model with an independent reviewer prompt, the user’s task, folder names, recent action summaries and the proposed arguments. The reviewer has no tools. A valid JSON decision with a boolean and reason is required. Reviewer errors block the action. Model review can make mistakes and may incur extra API charges.
- Full access skips these prompts. Arguments and the network and filesystem restrictions are still checked.
- Incomplete provider streams never cause partial tool calls to run. Runs have limits on turns and action count. The Stop button can interrupt a run. Completed changes are retained.

Provider requests include the active conversation, project folder names and relevant tool results. A model can request access to sensitive files under the selected roots. Chat history and tool output are stored locally in ordinary JSON and can include sensitive data. Provider and search credentials are protected with [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) when secure OS encryption is available. Otherwise new keys are held in memory for that session. Never paste credentials into chat messages or terminal commands.
