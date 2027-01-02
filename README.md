# port-killer

![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat)
![Node 18+](https://img.shields.io/badge/node-%3E%3D18-brightgreen?style=flat)
![Zero Deps](https://img.shields.io/badge/dependencies-0-success?style=flat)

**Fix "Port 3000 is already in use" in 2 seconds.**

Stop Googling terminal commands or restarting your computer. One command lists every running local server and kills the stuck one. Works on Mac, Windows, and Linux.

---

## Paste this in your terminal

No install needed:

```bash
npx github:FunkyBeatz/port-killer
```

Already know the stuck port? Kill it directly:

```bash
npx github:FunkyBeatz/port-killer 3000
```

---

## When you need this

- Your app throws `EADDRINUSE: address already in use :::3000`
- You closed your editor, but the dev server stayed running
- Vite bumped you to port `5174` and broke your login redirect

---

## What you need

- **Node.js 18+** (check with `node -v`). That install includes `npx`.
- Works on **macOS**, **Linux**, and **Windows** (PowerShell, CMD, Windows Terminal, or Git Bash).
- Run it from **any terminal, in any folder**. Nothing to install or clone beforehand.
- **Internet on the first run** so `npx` can fetch this repo from GitHub. Later runs reuse the cache.
- Under the hood (no setup needed from you):
  - **Windows:** `netstat` + `tasklist`, kill with `taskkill`
  - **macOS:** `lsof`
  - **Linux:** `ss`, then `lsof`, then `netstat`

---

## What you will see

```text
  PORT   APP        PID     COMMAND
> 3000   node       48210   next dev
  5173   node       51092   vite

  [Up/Down] Pick   [Enter] Kill   [q] Quit
```

Pick the stuck server, press `Enter`, done.

---

## The only 3 commands you need

| What you want | Command |
| --- | --- |
| Pick from a live list | `npx github:FunkyBeatz/port-killer` |
| Kill port 3000 right now | `npx github:FunkyBeatz/port-killer 3000` |
| Kill multiple ports at once | `npx github:FunkyBeatz/port-killer 3000 5173` |

---

## Try it in 30 seconds

1. Start a throwaway server (any terminal):

```bash
node -e "require('http').createServer().listen(3999)"
```

Leave that terminal open. In a second terminal:

2. List listening ports (you should see `3999`):

```bash
npx github:FunkyBeatz/port-killer -l -a
```

Sample output:

```text
  PORT       PID  PROCESS           ADDRESS             COMMAND
------  --------  ----------------  ------------------  ----------------------------------------
  3999     12345  node              127.0.0.1           node -e require('http').createServer().…
```

3. Kill it:

```bash
npx github:FunkyBeatz/port-killer 3999
```

Sample output:

```text
Killed PID 12345 on port 3999 (node)
```

The throwaway server exits and port `3999` is free again.

---

## Is it safe?

- **100% local:** after the first `npx` download, it only talks to your OS to list and kill processes
- **Zero dependencies:** tiny Node 18+ script, nothing bloated installed
- **No login or tracking:** open source and free forever

---

## If something goes wrong

| What happened | Quick fix |
| --- | --- |
| `npm error could not determine executable to run`, or `npx port-killer` prints `No port provided. Exiting...` / `Unable to find a process running on port ...` | You hit a **different** package on the public npm registry, not this repo. Always use `npx github:FunkyBeatz/port-killer`. |
| `npx: command not found` or `'npx' is not recognized` | Install Node.js 18+ from [nodejs.org](https://nodejs.org) and **restart** your terminal. Confirm with `node -v`. |
| PowerShell: `npx.ps1 cannot be loaded because running scripts is disabled` | Run `npx.cmd github:FunkyBeatz/port-killer`, or allow scripts with `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`. |
| `EACCES` / `Permission denied` / `Access is denied` while killing | That process is owned by another user or the system. On Mac/Linux try `sudo npx github:FunkyBeatz/port-killer`. On Windows open an Admin terminal. |
| Port is still stuck after killing | Force kill: `npx github:FunkyBeatz/port-killer 3000 --force` |
| My port is not showing up | Press `a` in the list, or run `npx github:FunkyBeatz/port-killer -l -a` to show all listening TCP ports (not only common dev ports). |
| First run is slow or seems stuck | `npx` is cloning from GitHub. Wait it out, or check your network / that `git` works. |

---

<details>
<summary><strong>Power user flags &amp; shortcuts (click to expand)</strong></summary>

- `-l, --list` : print listening ports and exit
- `--json` : machine-readable JSON output
- `-a, --all` : show all listening TCP ports
- `-f, --force` : force kill (`SIGKILL` / `taskkill /F`)
- Keys: `Space` multi-select, `/` search, `r` refresh, `a` toggle all

</details>

---

MIT © FunkyBeatz
