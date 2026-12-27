# port-killer

Fast, zero-config, tiny-footprint CLI to **list and kill stuck local development ports** — Windows, macOS, and Linux.

```bash
npx port-killer
```

No native addons. No heavy dependencies. Pure Node.js (≥18) + ANSI terminal UI.

---

## Quick start

```bash
# Interactive TUI (TTY)
npx port-killer

# Kill one or more ports
npx port-killer 3000
npx port-killer 3000 5173

# List and exit
npx port-killer -l
npx port-killer -l --json
npx port-killer -l -a          # all listening TCP ports
```

Install globally (optional):

```bash
npm install -g port-killer
port-killer
```

---

## Interactive keybindings

| Key | Action |
|-----|--------|
| `↑` / `↓` or `j` / `k` | Move selection |
| `Enter` or `x` | Kill highlighted port (or selected ports) |
| `Space` | Toggle multi-select |
| `/` | Live-filter by port, PID, process, or command |
| `r` | Refresh |
| `a` | Toggle common-dev ports ↔ all listening ports |
| `q` / `Esc` / `Ctrl+C` | Exit and restore the terminal |

Common local-dev ports (3000, 5173, 8080, …) are highlighted and sorted first.

---

## Flags

| Flag | Description |
|------|-------------|
| `-l`, `--list` | Print listening ports as a table and exit |
| `--json` | Machine-readable JSON (use with `--list`) |
| `-a`, `--all` | Include all listening TCP ports |
| `-f`, `--force` | Force-kill (`SIGKILL` / `taskkill /F`) |
| `-h`, `--help` | Show help |
| `-v`, `--version` | Show version |

Non-TTY sessions (piped stdout/stdin) automatically use list mode.

---

## Cross-platform notes

| OS | Discovery | Kill |
|----|-----------|------|
| **Windows** | `netstat -ano -p tcp` + `tasklist` (locale-aware listen detection) | `taskkill /PID … /T` → `/F` |
| **macOS** | `lsof -nP -iTCP -sTCP:LISTEN` + `ps` | `SIGTERM` → `SIGKILL` |
| **Linux** | `ss -lptn`, then `lsof`, then `netstat -tulpn` | `SIGTERM` → `SIGKILL` |

Dual-stack IPv4/IPv6 listeners for the same PID + port are deduplicated. Permission errors and already-exited processes are handled without crashing.

---

## Examples

```bash
# Free a stuck Vite / Next.js port
npx port-killer 5173

# Inspect everything listening
npx port-killer -l -a

# Scriptable JSON
npx port-killer --list --json --all | jq '.[].port'
```

---

## Development

```bash
npm test
node ./bin/port-killer.js -l
```

MIT © FunkyBeatz
