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

## Is it safe?

- **100% local:** runs only on your computer, zero internet calls
- **Zero dependencies:** tiny Node 18+ script, nothing bloated installed
- **No login or tracking:** open source and free forever

---

## If something goes wrong

| What happened | Quick fix |
| --- | --- |
| `npx: command not found` | Install Node.js 18+ from [nodejs.org](https://nodejs.org) and restart your terminal |
| `Permission denied` / `Access denied` | Run `sudo npx github:FunkyBeatz/port-killer` (Mac/Linux) or open terminal as Admin (Windows) |
| Port is still stuck after killing | Force kill it with `npx github:FunkyBeatz/port-killer 3000 --force` |
| My port is not showing up | Press `a` in the list (or run `npx github:FunkyBeatz/port-killer -l -a`) to show all ports |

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
