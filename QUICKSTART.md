# Orion Harness · Quick start

**1.0.0 · Adolfo GM, OrionLabs · Apache 2.0**

Orion starts in **Offline** and **Ask for approval**. The installer includes the desktop runtime, llama.cpp, the virtual terminal, and Orion Python. You supply the model or a provider connection. There are no bundled model weights.

## Install

Get the [1.0.0 installers and SHA-256 checksums](https://github.com/Adolfo-GM/orion-harness/releases/tag/v1.0.0). Choose the file for your computer. The two automatic source archives are for [building the app yourself](README.md#develop).

| Computer | How to install |
| --- | --- |
| Windows x64 | Open `Orion-Harness-1.0.0-Windows-x64-Setup.exe`. Choose a folder. Desktop and Start menu shortcuts are checked by default. |
| MacBook with Apple silicon | Extract the entire `macOS-Apple-Silicon.zip`. In **Orion Harness Setup**, open **Install Orion Harness.command** with **Orion.payload** beside it. |
| Intel MacBook | Follow the same steps with `macOS-Intel.zip`. Both Mac versions require macOS 13.3 or later. |
| Linux x64 | Open a terminal in the download folder and run `sh ./Orion-Harness-1.0.0-Linux-x64.run`. Press Enter for a desktop shortcut. |

The Windows setup has no publisher signature. The Mac installer applies a local ad hoc signature. There is no Apple notarization. Only run a build you trust. Your device management policy may require an administrator's approval. Checksums are in `SHA256SUMS.txt`.

The Mac installer defaults to **Install + Desktop**. Use **Install only** to skip the shortcut. On Linux use `--no-shortcut` to skip the shortcut or `--yes` for unattended defaults. The Linux desktop may ask you to mark the shortcut as trusted. A modern graphical distribution with standard Electron libraries, OpenSSL 3, OpenMP and working Chromium sandbox support is recommended. The Linux package was tested on Debian 13 x64.

## Open a project

1. Click **Add project**. Pick one or more folders using **Add folders**. Choose a project name and save.
2. Each folder gets a number. The first appears as `/work/1` in the virtual terminal, the second as `/work/2`, and so on. File tools use the folder number and a relative path.
3. Use the project’s **+** or **New chat** to start another conversation. Use the project menu to edit its folders. Each chat has its own history, approval mode, sandbox setting, terminal, and previews.
4. Click the upper-right files button to browse, create and edit files. Save with Ctrl+S or Command+S. Use **+** in the composer to reference an existing project file.

Selecting a folder gives the agent access to files underneath it, including configuration files. Pick only the folders you intend to share. Keep backups before enabling unattended writes. Removing a project from Orion removes its local chats and leaves the folder contents in place.

## Connect a model

- **GGUF on disk** — Click **Select model**, then **Add GGUF**. Pick a trusted, instruction-tuned file. Orion loads it from its current location during the first request. Adjust the context size or unload it in **Models & APIs → llama.cpp**.
- **LM Studio, Ollama or another local service** — Start the existing service. In **Models & APIs** choose the matching connection, verify its loopback URL, enable it and select **Save & refresh models**. Use **Local API** for another compatible process running locally.
- **Hosted model** — Change the sandbox below the input to **Online**. In **Models & APIs**, choose a provider, enter its key and select **Save & refresh models**. Account access determines which IDs actually work. You can also enter an exact model ID manually.
- **Other providers** — **Custom API** accepts a compatible HTTPS endpoint and a key. Select Chat Completions, Responses, or Anthropic Messages as appropriate. Disabled entries stay visible so you can see which connections need setup.

Click the model name in the input to switch. The reasoning slider appears for recognized models and configured effort profiles. **Auto** lets the provider choose. Use the connection’s **Tool calling** selector to choose native functions, the Orion prompt format, or chat only. Tool ability and answer quality depend on the selected model.

## Choose permissions

| Approval | What happens before an agent action |
| --- | --- |
| **Ask for approval** | Inspect the file, command, or request. Expand **Exact arguments** for the full input. Approve once or deny. |
| **Approve for me** | A separate request to the selected model evaluates the proposed action without tool access. Missing or invalid verdicts block the action. This can add cost. |
| **Full access** | Allowed tools run immediately inside the chosen project folders. This includes file deletion. The sandbox setting still applies. |

**Offline** allows project files, virtual commands, and local inference. It blocks hosted models, web searches, HTTP tools, package downloads, and previews. Switching a chat offline stops its previews and active run. Another chat can have its own Online setting. A separate local model server may have its own cloud features. For local inference fully managed by Orion, choose a GGUF.

**Online** adds public HTTP and HTTPS, web search, portable package installs, and project-only localhost previews. Search uses [Purili](https://puri.li/developer) by default. An optional [Brave Search](https://api-dashboard.search.brave.com/documentation/services/web-search) key in **Settings → Web search** selects Brave. Expand **Web results** in chat to inspect sources.

Online queries go to the search provider. Cloud inference sends conversation content and tool results to the provider you selected. Online tools can send project data over the network. Use manual approval for sensitive work.

## Try it

Try asking Orion to do this in a new empty project.

> Create a one-page HTML star map in a new folder named sky. Use local CSS. Verify the saved files, then start a preview and share its URL.

Use **Online** to serve the page. You can also use the terminal directly, even before connecting a model.

```sh
help
help all
pwd
ls
systeminfo
date
python -c "from pathlib import Path; print(Path.cwd())"
mkdir demo
echo '<h1>Hello, Orion</h1>' > demo/index.html
serve demo
serve list
```

Use the preview strip to open, copy, or stop the server. The URL includes a random path. Use relative links such as `./style.css` in HTML. To stop a server by hand, run `serve stop 8000` with the actual port number.

## What runs inside the project

The virtual shell supports literal arguments, quotes, pipes, redirects and a fixed command list. It never forwards the command to PowerShell, a host shell, native Python, or native Node. An approved script can perform multiple project operations. Review its contents before approving execution.

Orion Python is an independent subset with functions, classes, comprehensions, exceptions, project imports and modules such as `os`, `pathlib`, `json`, `csv`, `math`, `datetime`, `re` and a limited `requests` interface. JavaScript uses a QuickJS guest. Package support covers portable JavaScript and pure Python wheels. Host executables, native extensions, post-install scripts, and full CPython or Node compatibility are outside this version.

**Local records** include chats and tool outputs. API keys use the OS credential protection available through Electron. If secure storage is unavailable, keys last only for the session. File contents and chat history can still contain sensitive material. The application stores them locally without separate chat encryption.

On Windows, uninstall from **Installed apps**. On a Mac, remove **Orion Harness.app** from your personal Applications folder and its Desktop link. On Linux, remove the Orion files listed in the project README. Uninstalling leaves your projects, models, and conversation data in place.
