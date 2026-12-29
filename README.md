# Orion Harness

A desktop coding agent for Windows, Linux and macOS. Pick the folders it can work in, connect a local or hosted model, and decide which actions need your approval. Created by **Adolfo GM, OrionLabs** under the [Apache License 2.0](LICENSE).

**[Download Orion Harness](https://github.com/Adolfo-GM/orion-harness/releases/latest)** · [Quick start](QUICKSTART.md) · [Sandbox and data handling](SANDBOX.md) · [Build from source](#develop)

![Orion Harness showing the project sidebar, model picker, and default Ask for approval and Offline controls](assets/workspace.png)

## Get started

1. Download the [installer for your platform](https://github.com/Adolfo-GM/orion-harness/releases/tag/v1.0.0). Windows x64, Linux x64, Apple silicon and Intel Mac builds are available. See the [installation instructions](QUICKSTART.md#install) for signing information and requirements.
2. Add a project and select one or more folders. For your first run, start with an empty folder.
3. Choose **Select model → Add GGUF** for a trusted local model, connect a loopback service, or switch to **Online** and configure a hosted provider under **Models & APIs**.
4. Try asking *“Create a one-page star map in sky/index.html using only local assets. Check the saved file.”* You can inspect each proposed action in **Ask for approval**.

Orion starts **Offline**. An Online chat can search the web, download supported packages and preview the page with `serve sky` in the virtual terminal. **Full access** removes approval prompts and can delete project files. The same folder checks still apply. Review the [limits of the sandbox](SANDBOX.md) before using it.

## Screenshots

In the **Star Atlas** example, we asked Orion to read `stars.txt`, write a short Python script, and sort five names. The local demo supplies scripted model replies. The app performs the file operations and runs the script in the virtual terminal. Open any screenshot to see it at full size.

| Review a proposed file before it is written | Choose network access for this chat |
| --- | --- |
| [![Approval prompt showing the full contents and destination of atlas.py](assets/approval.png)](assets/approval.png) | [![Sandbox menu showing Offline and Online options](assets/sandbox.png)](assets/sandbox.png) |

**After approval**, the chat shows each tool call, the editor shows `atlas.py` and the terminal prints the sorted list.

[![Star Atlas project with two folders, two chats, the Python file and its terminal output](assets/editor.png)](assets/editor.png)

## What ships

- A black, borderless workspace with an original neon crescent, pixel illustrations, local fonts, file tree and editor, a terminal, and searchable project chats.
- Bundled llama.cpp for trusted GGUF files. The app reads each file in place. No model downloads, separate inference service, host Python or system Node are needed to run a packaged build.
- OpenAI Responses, Anthropic Messages, and Chat Completions adapters with streaming, native tools, prompt-based tools and chat-only mode. Presets cover OpenAI, Anthropic, xAI, Google DeepMind, OpenRouter, DeepSeek, Alibaba Cloud, LM Studio, Ollama, and other compatible services. Model discovery and manual IDs let the picker follow the provider account.
- Per-chat approval mode and network settings. The agent can use file tools, the virtual terminal, online web search, HTTP and static loopback previews. The same project boundary applies to all approval modes.
- Local application state and OS-backed credential storage where available. No analytics, remote UI assets or automatic model downloads are included.

## Project layout

| Path | Role |
| --- | --- |
| `main.cjs` and `preload.cjs` | Electron startup, local asset protocol, sandboxed renderer, OS pickers and IPC |
| `client/`, `ui/`, `assets/` | Project navigation, chat, approval prompts, settings, editor, terminal and icons |
| `shared/catalog.mjs` | Connection presets, display names and reasoning profiles |
| `lib/workspace.mjs` and `lib/store.mjs` | Project and chat lifecycle, pending approvals, local records and keys |
| `lib/agent.mjs` | Tool declarations, validation, review policy and execution loop |
| `lib/providers.mjs` and `lib/llama.mjs` | API protocols and bundled inference process |
| `lib/scope.mjs` | Project root validation, relative path checks, file operations and precise edits |
| `lib/language.mjs`, `lib/shell-worker.mjs` and `lib/commands.mjs` | Orion command grammar, isolated command worker and allowed utilities |
| `lib/python/` | Orion Python lexer, parser, evaluator, values and library |
| `lib/preview.mjs`, `lib/web.mjs` and `lib/search.mjs` | Static previews, scoped HTTP client and web search |
| `lib/packages.mjs` and `lib/bundler.mjs` | Registry downloads and virtual filesystem builds |
| `build/` | Pixel art generation, pinned runtimes, staging, branding and installers |
| `tests/` | Regression, provider protocol, installer, desktop and optional live tests |

## Develop

Use Node.js 24 LTS with npm. The development launcher downloads release binaries on its first run, checks them against `build/runtimes.json`, and keeps them in `build-out/cache`. Use trusted downloads when overriding any path. On macOS or Linux, `unzip` and `tar` are needed for development. On Windows, the desktop developer build uses the x64 Visual C++ runtime.

```sh
git clone https://github.com/Adolfo-GM/orion-harness.git
cd orion-harness
npm ci
npm test
npm start
```

`npm start -- --prepare-only` prepares the runtime and UI without opening a window. `npm run bundle` regenerates the original art, icon family, local fonts and browser bundle. The delivered source includes assets so the design can be inspected immediately. `npm run format` formats the JavaScript and CSS. Build from this directory.

## Produce installers

Use Python 3.11 or later for Unix packaging. This is a build-time tool. The virtual terminal uses Orion Python, which is implemented in JavaScript and ships in the application.

```sh
npm run dist -- win32-x64
npm run dist -- linux-x64
npm run dist -- darwin-arm64
npm run dist -- darwin-x64
```

The default destination is `dist/`. The optional `linux-arm64` target is also pinned for source builds. The public artifacts for this release target x64 Windows, x64 Linux, and both Intel and Apple silicon Mac computers.

Windows packaging requires a Windows build host and the redistributable CRT files from a licensed Visual Studio installation. Set `ORION_CRT` to an x64 `Microsoft.VC*.CRT` folder if auto-detection fails. NSIS is fetched and verified by the builder. Windows installs per user into `%LOCALAPPDATA%\Programs\Orion Harness` by default. `/PORTABLE` is available to test extraction without creating shortcuts or uninstall records.

Unix packaging preserves library links and macOS bundle metadata. The Mac setup verifies its payload, signs nested application helpers and the app locally, and offers a Desktop link. Version 1.0.0 has no Windows publisher signature or Apple notarization. No signing keys are included.

| Environment variable | Purpose |
| --- | --- |
| `ORION_CACHE` | Runtime archive cache and scratch build location |
| `ORION_OUT` | Installer destination |
| `ORION_ELECTRON_ZIP` | Existing matching Electron release archive |
| `ORION_LLAMA_ARCHIVE` | Existing matching llama.cpp release archive |
| `PYTHON` | Python executable used to build Unix archives |
| `ORION_KEEP_STAGE=1` | Preserve the staging tree for inspection |

## Tests

The default suite uses disposable project folders and loopback fixtures. It covers path traversal, hard links, directory redirection, stale edits, terminal interruption, scripted attempts outside the project, tool approvals, API formats and incomplete streams. Tests with external dependencies require explicit opt-in.

| Setting or command | Additional coverage |
| --- | --- |
| `ORION_NETWORK_TEST=1` | Live public search, HTTP, and two small registry packages |
| `ORION_TEST_BIN` | Directory containing the corresponding llama-server binary and libraries |
| `ORION_TEST_GGUF` | Optional local GGUF loading, rejected bad token and real inference |
| `ORION_AGENT_GGUF` | Optional tool-capable instruction model, asked to create only a temporary file |
| `ORION_AGENT_FORMAT=native` | Use native function calling in the optional agent test |
| `ORION_STAGED_APP` | Run portable utility checks against an installed `resources/app` tree |
| `python tests/packages.py dist` | Check Unix checksums, executable bits, in-archive links, CPU types, macOS plists, required libraries and absence of weights |

The desktop integration fixture uses Playwright 1.62.1. Install it separately with `npm install --no-save --package-lock=false playwright@1.62.1`, set `ORION_EXE` to a packaged Windows executable, and run `node tests/electron.cjs`. It uses fresh profiles and a simulated API on loopback. Set `ORION_SCREENSHOTS=1` to capture UI states and `ORION_TEST_DIR` to an existing test directory. `tests/installer.ps1` accepts `-Setup` and `-TestRoot` to test the Windows wizard.

## Storage and removal

Chats, project references and tool outputs are local. The default user-data locations are `%APPDATA%\Orion Harness` on Windows, `~/Library/Application Support/Orion Harness` on macOS, and `$XDG_CONFIG_HOME/Orion Harness` or `~/.config/Orion Harness` on Linux. The data file is `orion-state.json`. Uninstall does not delete this file or the project and model folders.

The Linux installer writes versioned builds under `~/.local/opt/orion-harness`, a launcher at `$XDG_DATA_HOME/applications/orion-harness.desktop` and an icon at `$XDG_DATA_HOME/icons/hicolor/512x512/apps/orion-harness.png`. The default data directory is `~/.local/share`. A Desktop shortcut is optional. Remove these application files to uninstall. New Mac installations preserve an existing Orion app as a dated backup in the user’s Applications folder.

## Compatibility and boundaries

Read [Sandbox and data handling](SANDBOX.md) before using unattended mode. The model catalog is a starting point. Provider authorization, exact IDs, available effort levels, tool compatibility and quota can vary. Use the refresh action and test your chosen model. The app does not ship any paid account credentials.

The API adapters follow the [OpenAI function calling specification](https://developers.openai.com/api/docs/guides/function-calling), [Claude Messages and effort settings](https://platform.claude.com/docs/en/build-with-claude/effort), and [Gemini’s compatibility interface](https://ai.google.dev/gemini-api/docs/openai). The corresponding local interfaces are described by [LM Studio](https://lmstudio.ai/docs/developer/openai-compat) and [Ollama](https://docs.ollama.com/api/openai-compatibility).

Orion’s original code and artwork are covered by [LICENSE](LICENSE) and [NOTICE](NOTICE). Third-party components retain their own terms. The installers include Electron and Chromium notices, [llama.cpp’s license](LLAMA-LICENSE), and `THIRD-PARTY-NOTICES.txt` in the application resources. Runtime versions and SHA-256 digests are pinned in the build directory.
