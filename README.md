# Notesnook MCP (experimental)

> **Unofficial personal project.** I am not affiliated with Notesnook or Streetwriters. This project is not endorsed, sponsored, or supported by them.

A local TypeScript MCP server that uses the Notesnook core from the `v3.4.9` app tag. Notes are synced and decrypted locally; no Notesnook credentials or note contents are sent to an AI service except when an MCP tool returns note content to its caller.

## Requirements

- macOS or Linux, and Node.js 26 (tested on macOS with Node `v26.3.0` and npm `11.16`, and built and tested on Fedora 45 x86_64 with Node `v26.12.1` and npm `11.20`; other versions and operating systems are not validated)
- Git and npm, plus Xcode Command Line Tools on macOS. On Linux x86_64 the native modules come prebuilt; a C++ compiler was not needed
- On Linux, a running Secret Service such as KWallet or GNOME Keyring. The server refuses to fall back to the kernel keyring, which loses its keys on reboot
- Access to your Notesnook sync, auth, and events endpoints

## Install and build

Run from this repository:

```sh
npm run vendor
npm ci
npm run build
```

`npm run vendor` fetches the Notesnook monorepo at `v3.4.9` into the ignored `vendor/` directory, applies the upstream core patches and a Node 26-compatible CommonJS import adjustment for Sodium, then builds the required `@notesnook/*` packages from source. The first run can take several minutes. The tag is configurable with `NOTESNOOK_TAG`, but use a version compatible with your Notesnook server and app. Vendored source is not committed.

## Log in

Run this command in your own terminal; do not send your credentials to an AI agent:

```sh
node dist/cli.js login \
  --api https://api.example.com \
  --auth https://auth.example.com \
  --sse https://events.example.com \
  --monograph https://monograph.example.com
```

Replace the example URLs with your own Notesnook server endpoints; omit `--monograph` if you do not use that service. These hosts must be reachable from your computer. This server is intended for self-hosted Notesnook and has not been validated with the hosted service.

All endpoints must use HTTPS with valid certificates, including local deployments. Use the final endpoint URLs: HTTP redirects are rejected. Once configured, a profile is bound to its saved server URLs; environment variables and login flags cannot replace them. Run `logout` before changing servers. An interrupted authentication attempt can be retried with `login` using the same saved servers.

The CLI verifies the server endpoints, then prompts locally for email, the 2FA method/code, and password. Email/SMS codes are requested interactively; authenticator-app and recovery codes are entered the same way. The password is not echoed or saved. Login derives the Notesnook encryption key and performs an initial **pull-only** sync. The sync host settings are saved in `config.json` in the data directory: `~/Library/Application Support/notesnook-mcp/` on macOS, `~/.local/share/notesnook-mcp/` on Linux (or under `$XDG_DATA_HOME`).

Other CLI commands:

```sh
node dist/cli.js status
node dist/cli.js list 20
node dist/cli.js sync                # pull-only
NOTESNOOK_MCP_ALLOW_WRITE=1 node dist/cli.js sync  # pull + push
node dist/cli.js logout              # revoke session and remove local data/keyring entries
```

Logout only removes local data after the server confirms revocation (or there is no local account/session to revoke). If the server is unreachable or rejects an expired token, the command fails and retains the local data and keys. Revoke the session through the Notesnook app's session settings if this client cannot do so; local deletion alone does not revoke a remote session.

Only one MCP or CLI process can use a profile at a time. Stop your MCP client before running CLI commands or starting another client. A second process fails with a profile-lock error instead of risking conflicting writes. After a crash or forced termination, a stale empty lock directory may remain beside the data directory (`notesnook-mcp.lock` by default). Remove it manually only after confirming no process is using the profile. Note updates within a server process are also serialized; edits from other Notesnook devices still depend on upstream sync/conflict handling.

## MCP tools

Start the stdio server with `node dist/cli.js serve`. It syncs on startup and before reads when the previous sync is stale. Read tools fall back to local data if sync is unavailable:

- `search_notes(query, limit)`
- `get_note(id, format?)` — markdown by default; can also return text or HTML
- `list_notebooks()`
- `list_tags()`
- `list_templates()`
- `sync_now()`

Writes are disabled unless `NOTESNOOK_MCP_ALLOW_WRITE=1` is set in the MCP server's environment. When enabled, `create_note(title, content, format?, notebookId?, tagIds?)` and `update_note(id, title?, content?, format?, mode?)` are available. Updates append content by default; choose `mode: "replace"` to replace it. Organization tools are also enabled: `create_notebook(title, description?, parentId?)` (nested notebooks), `create_tag(title)` and `organize_note(id, notebookIds?, tagIds?, pinned?, favorite?)` (add-only), plus `create_from_template` (see Templates). Link notes in markdown with `[text](nn://note/<noteId>)`. The write tools sync changes back to the server. There is no delete tool.

## Templates

Notesnook has no built-in note templates, so the MCP treats every note in a notebook named `Templates` (override with `NOTESNOOK_MCP_TEMPLATES_NOTEBOOK`) as a template:

- `list_templates` lists them.
- `create_from_template(templateId, title?, notebookId?, tagIds?, variables?)` (write mode) copies the template, fills `{{date}}` (YYYY-MM-DD), `{{time}}`, `{{weekday}}`, `{{title}}` and any custom `{{name}}` from `variables`, titles the note `{{date}}` by default, and files it in the notebook with the same name as the template (template "Daily Log" → notebook "Daily Log") unless `notebookId` is given.

Create templates in the Notesnook app by adding notes to the `Templates` notebook.

## Register in Copilot CLI

Merge this entry into `~/.copilot/mcp-config.json` (preserve any existing entries and replace the repository path with its absolute path):

```json
{
  "mcpServers": {
    "notesnook": {
      "command": "node",
      "args": ["/Users/you/work/notesnook-mcp/dist/cli.js", "serve"]
    }
  }
}
```

For write access, add the server environment variable explicitly:

```json
"env": {
  "NOTESNOOK_MCP_ALLOW_WRITE": "1"
}
```

Restart Copilot CLI after editing its MCP config.

## Register in Claude Desktop

Merge this into Claude Desktop's `claude_desktop_config.json`; use an absolute path for both Node and the script:

```json
{
  "mcpServers": {
    "notesnook": {
      "command": "/absolute/path/to/node",
      "args": ["/Users/you/work/notesnook-mcp/dist/cli.js", "serve"]
    }
  }
}
```

Add the same `"env"` object above only if write tools are intentionally enabled. Restart Claude Desktop after changing its config. If the log shows `Profile is locked`, see the next section.

## Share one server between Claude Desktop sessions

Claude Desktop can start the server more than once: one copy for its own chats and another for Cowork and Code sessions. Only one process can hold the profile lock, so the extra copy exits with `Profile is locked` and its sessions have no Notesnook tools.

To avoid this, run a single server behind [mcp-proxy](https://github.com/sparfenyuk/mcp-proxy) and have every session connect to it with [mcp-remote](https://github.com/geelen/mcp-remote). The proxy must share one child process between clients. In our testing, supergateway started one per session and hit the same lock.

The proxy has no authentication in this setup. Any program running on the computer can reach your decrypted notes through the port, so keep it bound to `127.0.0.1`.

Install [uv](https://docs.astral.sh/uv/) for the `uvx` command, build this project and run `login` first. Then quit Claude Desktop so that it releases the profile. The examples below are read-only and assume the repository is in `~/Projects/notesnook-mcp`; adjust the paths to match your system.

### Linux (systemd user service)

Save as `~/.config/systemd/user/notesnook-mcp-proxy.service`:

```ini
[Unit]
Description=Shared Notesnook MCP server (mcp-proxy, localhost only)
After=graphical-session.target
PartOf=graphical-session.target
StartLimitIntervalSec=0

[Service]
WorkingDirectory=%h/Projects/notesnook-mcp
ExecStart=%h/.local/bin/uvx mcp-proxy@0.15.2 --host 127.0.0.1 --port 8765 -e DBUS_SESSION_BUS_ADDRESS unix:path=%t/bus -- /usr/bin/node %h/Projects/notesnook-mcp/dist/cli.js serve
Restart=always
RestartSec=10

[Install]
WantedBy=graphical-session.target
```

It starts with the desktop session because the server needs an unlocked keyring. Enable it and check the log:

```sh
systemctl --user daemon-reload
systemctl --user enable --now notesnook-mcp-proxy
journalctl --user -u notesnook-mcp-proxy -n 20 --no-pager
```

### macOS (LaunchAgent)

Save as `~/Library/LaunchAgents/com.example.notesnook-mcp-proxy.plist`. LaunchAgents need absolute paths, so replace `/Users/you` throughout:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.example.notesnook-mcp-proxy</string>
  <key>ProgramArguments</key>
  <array>
    <string>/Users/you/.local/bin/uvx</string>
    <string>mcp-proxy@0.15.2</string>
    <string>--host</string>
    <string>127.0.0.1</string>
    <string>--port</string>
    <string>8765</string>
    <string>--</string>
    <string>/opt/homebrew/bin/node</string>
    <string>/Users/you/Projects/notesnook-mcp/dist/cli.js</string>
    <string>serve</string>
  </array>
  <key>WorkingDirectory</key>
  <string>/Users/you/Projects/notesnook-mcp</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/Users/you/.local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>StandardOutPath</key>
  <string>/Users/you/Library/Logs/notesnook-mcp-proxy.log</string>
  <key>StandardErrorPath</key>
  <string>/Users/you/Library/Logs/notesnook-mcp-proxy.log</string>
</dict>
</plist>
```

Load it and check the log. If macOS shows a Keychain prompt, choose "Always Allow":

```sh
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.example.notesnook-mcp-proxy.plist
tail -n 20 ~/Library/Logs/notesnook-mcp-proxy.log
```

### Point Claude Desktop at the proxy

Use this entry in `claude_desktop_config.json` in place of the one above, with the absolute path to `npx`, then reopen Claude Desktop:

```json
{
  "mcpServers": {
    "notesnook": {
      "command": "/absolute/path/to/npx",
      "args": ["-y", "mcp-remote@0.19.0", "http://127.0.0.1:8765/sse", "--transport", "sse-only"]
    }
  }
}
```

### Allow writes

The proxy does not pass its own environment to the server, so an `"env"` object in the Claude Desktop config has no effect here. Add `-e NOTESNOOK_MCP_ALLOW_WRITE 1` before the `--` in the service instead. In the LaunchAgent, that is three separate `<string>` entries.

### Troubleshooting

- **`Profile is locked` repeats in the log:** stop the service, confirm that no `dist/cli.js` process is running, remove the empty lock directory with `rmdir`, and start the service again.
- **CLI commands:** stop the service before running `login`, `logout`, `sync`, `status` or `list`, because they need the same lock.
- **`Could not connect to the Sync server` after a password change:** the saved session may no longer be valid. `login` will not replace an existing session, and `logout` keeps the profile if the server rejects the old one. In that case, stop the service, rename the data directory as a backup, run `login` with your server URLs, and start the service again. Delete the backup once syncing works.

To stop the service, use `systemctl --user stop notesnook-mcp-proxy` on Linux, or `launchctl bootout gui/$(id -u)/com.example.notesnook-mcp-proxy` on macOS.

## Local data and security

- Local data is stored under `~/Library/Application Support/notesnook-mcp/` on macOS or `~/.local/share/notesnook-mcp/` on Linux; the directory is mode `0700`, and its config/SQLite files are mode `0600`.
- The local SQLite database is encrypted with a random key. The system keyring (macOS Keychain, or the Secret Service on Linux) stores that database key and the derived Notesnook decryption key. The Notesnook core stores session/access and refresh tokens inside the encrypted SQLite database. The user's password is never persisted.
- Together, the keyring entries and local encrypted database grant full access to the account's locally synced notes. Protect your user account and keyring; use `logout` to revoke the Notesnook session and wipe this local data.
- MCP tool output contains note contents. Any agent/client connected to this MCP server can read those contents; only connect it to clients you trust.
- Write tools are off by default. Enable them only for clients you trust. The server never offers note deletion.
- Attachments and vault-locked note contents are not supported by this prototype. Notes remain end-to-end encrypted in transit and on the Notesnook server; decryption happens locally.
- Server URLs and email are saved locally; no credentials or note contents are written into this repository.

## Validation

```sh
npm test
```

The automated tests cover crypto initialization, markdown/text conversion, templates, sync modes, endpoint validation, profile locking, revocation failures, and concurrent note updates. A real account login and server sync require the user to run `login` interactively.

Account login, MFA and authenticated sync have not yet been exercised end-to-end. Before relying on this server with your account, run `login` and `status`, then verify that `list` and an MCP `get_note` return the expected contents. Leave write mode disabled until you have also tested writes on notes you can afford to restore.

## License

GPL-3.0-or-later; see [LICENSE](LICENSE). Notesnook source is fetched separately into the ignored `vendor/` directory and remains subject to its own licenses.
