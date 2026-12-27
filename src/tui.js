import { discoverListeners } from './discover.js';
import { killPid } from './kill.js';
import { isCommonDevPort } from './ports.js';
import { COLS } from './table.js';

const ESC = '\x1b';
const CSI = `${ESC}[`;

const style = {
  reset: `${CSI}0m`,
  bold: `${CSI}1m`,
  dim: `${CSI}2m`,
  invert: `${CSI}7m`,
  cyan: `${CSI}36m`,
  yellow: `${CSI}33m`,
  red: `${CSI}31m`,
  green: `${CSI}32m`,
  hideCursor: `${CSI}?25l`,
  showCursor: `${CSI}?25h`,
  clear: `${ESC}c`,
  home: `${CSI}H`,
  clearScreen: `${CSI}2J${CSI}H`,
  clearLine: `${CSI}2K`,
};

function pad(value, width, align = 'left') {
  const s = String(value ?? '');
  const clipped = s.length > width ? `${s.slice(0, Math.max(0, width - 1))}…` : s;
  return align === 'right' ? clipped.padStart(width) : clipped.padEnd(width);
}

/**
 * Interactive TUI. Returns a promise that resolves when the user exits.
 */
export async function runTui({ all = false, force = false, stdin = process.stdin, stdout = process.stdout } = {}) {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error('Interactive mode requires a TTY. Use --list or pass port numbers.');
  }

  let showAll = all;
  let filter = '';
  let filterMode = false;
  let cursor = 0;
  /** @type {Set<string>} */
  const selected = new Set();
  /** @type {import('./platform/shared.js').Listener[]} */
  let listeners = [];
  let status = '';
  let statusKind = 'info';
  let running = true;
  let dirty = true;

  const write = (s) => stdout.write(s);

  const refresh = async () => {
    status = 'Refreshing…';
    statusKind = 'info';
    dirty = true;
    render();
    try {
      listeners = await discoverListeners({ all: showAll });
      status = `${listeners.length} port${listeners.length === 1 ? '' : 's'}${showAll ? ' (all)' : ' (dev)'}`;
      statusKind = 'info';
    } catch (err) {
      status = err.message || String(err);
      statusKind = 'error';
      listeners = [];
    }
    cursor = Math.min(cursor, Math.max(0, filtered().length - 1));
    dirty = true;
    render();
  };

  const filtered = () => {
    const q = filter.trim().toLowerCase();
    if (!q) return listeners;
    return listeners.filter((l) => {
      return (
        String(l.port).includes(q) ||
        String(l.processName).toLowerCase().includes(q) ||
        String(l.command).toLowerCase().includes(q) ||
        String(l.address).toLowerCase().includes(q) ||
        String(l.pid).includes(q)
      );
    });
  };

  const keyOf = (l) => `${l.pid}:${l.port}`;

  const killTargets = async (targets) => {
    if (!targets.length) {
      status = 'Nothing to kill';
      statusKind = 'info';
      dirty = true;
      return;
    }

    const uniquePids = [...new Map(targets.map((t) => [t.pid, t])).values()];
    const outcomes = [];
    for (const t of uniquePids) {
      const result = await killPid(t.pid, { force });
      outcomes.push({ ...result, port: t.port, processName: t.processName });
      selected.delete(keyOf(t));
    }

    const ok = outcomes.filter((o) => o.ok).length;
    const fail = outcomes.length - ok;
    if (fail === 0) {
      status = `Killed ${ok} process${ok === 1 ? '' : 'es'}`;
      statusKind = 'ok';
    } else {
      status = `Killed ${ok}, failed ${fail}: ${outcomes.filter((o) => !o.ok).map((o) => o.error).join('; ')}`;
      statusKind = 'error';
    }

    // Refresh list after kill
    await sleep(150);
    listeners = await discoverListeners({ all: showAll });
    cursor = Math.min(cursor, Math.max(0, filtered().length - 1));
    dirty = true;
  };

  const render = () => {
    if (!dirty) return;
    dirty = false;
    const rows = filtered();
    const cols = Math.max(stdout.columns || 80, 60);
    const lines = [];

    lines.push(`${style.bold}port-killer${style.reset} ${style.dim}↑↓/jk move · ⏎/x kill · space select · / filter · r refresh · a all · q quit${style.reset}`);
    lines.push('');

    const header = COLS.map((c) => pad(c.header, c.width, c.align)).join('  ');
    lines.push(`${style.dim}${header}${style.reset}`);

    if (rows.length === 0) {
      lines.push(`${style.dim}  (no matching listening ports)${style.reset}`);
    } else {
      rows.forEach((l, i) => {
        const mark = selected.has(keyOf(l)) ? '●' : ' ';
        const cells = COLS.map((c) => pad(l[c.key] ?? '', c.width, c.align)).join('  ');
        let row = `${mark} ${cells}`;
        if (row.length > cols - 1) row = `${row.slice(0, cols - 2)}…`;

        const common = isCommonDevPort(l.port);
        if (i === cursor) {
          lines.push(`${style.invert} ${row} ${style.reset}`);
        } else if (common) {
          lines.push(` ${style.cyan}${row}${style.reset}`);
        } else {
          lines.push(` ${row}`);
        }
      });
    }

    lines.push('');
    if (filterMode) {
      lines.push(`${style.yellow}/${style.reset}${filter}${style.dim}█${style.reset}  ${style.dim}(Enter apply · Esc cancel)${style.reset}`);
    } else if (filter) {
      lines.push(`${style.dim}filter:${style.reset} ${filter}`);
    }

    const color =
      statusKind === 'error' ? style.red : statusKind === 'ok' ? style.green : style.dim;
    if (status) lines.push(`${color}${status}${style.reset}`);

    write(style.clearScreen + lines.join('\n') + '\n');
  };

  const cleanup = () => {
    try {
      stdin.setRawMode?.(false);
    } catch {
      // ignore
    }
    stdin.pause();
    stdin.removeListener('data', onData);
    write(style.showCursor + style.reset);
  };

  const exit = () => {
    running = false;
    cleanup();
  };

  let pending = '';

  const onData = (buf) => {
    if (!running) return;
    const str = pending + buf.toString('utf8');
    pending = '';

    // Handle multi-byte escape sequences that may arrive split
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      const code = str.charCodeAt(i);

      if (filterMode) {
        if (ch === '\x1b') {
          // Esc — leave filter mode; peek for arrow keys
          const rest = str.slice(i);
          if (rest.startsWith('\x1b[A') || rest.startsWith('\x1b[B') || rest.startsWith('\x1b[C') || rest.startsWith('\x1b[D')) {
            // treat as cancel filter then process key on next iteration — for simplicity cancel
            filterMode = false;
            dirty = true;
            render();
            // consume escape sequence
            if (rest.length >= 3) i += 2;
            continue;
          }
          filterMode = false;
          dirty = true;
          render();
          continue;
        }
        if (ch === '\r' || ch === '\n') {
          filterMode = false;
          cursor = 0;
          dirty = true;
          render();
          continue;
        }
        if (ch === '\x7f' || ch === '\b') {
          filter = filter.slice(0, -1);
          cursor = 0;
          dirty = true;
          render();
          continue;
        }
        if (code >= 32 && code < 127) {
          filter += ch;
          cursor = 0;
          dirty = true;
          render();
        }
        continue;
      }

      // Ctrl+C
      if (ch === '\x03') {
        exit();
        return;
      }

      // Esc alone or Esc sequences
      if (ch === '\x1b') {
        const rest = str.slice(i);
        if (rest === '\x1b') {
          // May be incomplete sequence — wait if more bytes might come
          if (i === str.length - 1) {
            pending = '\x1b';
            return;
          }
          exit();
          return;
        }
        if (rest.startsWith('\x1b[A')) {
          // up
          cursor = Math.max(0, cursor - 1);
          dirty = true;
          render();
          i += 2;
          continue;
        }
        if (rest.startsWith('\x1b[B')) {
          cursor = Math.min(Math.max(0, filtered().length - 1), cursor + 1);
          dirty = true;
          render();
          i += 2;
          continue;
        }
        if (rest.startsWith('\x1b[')) {
          // ignore other CSI
          i += Math.min(2, rest.length - 1);
          continue;
        }
        // bare Esc
        exit();
        return;
      }

      if (ch === 'q' || ch === 'Q') {
        exit();
        return;
      }

      if (ch === 'j') {
        cursor = Math.min(Math.max(0, filtered().length - 1), cursor + 1);
        dirty = true;
        render();
        continue;
      }
      if (ch === 'k') {
        cursor = Math.max(0, cursor - 1);
        dirty = true;
        render();
        continue;
      }

      if (ch === '/') {
        filterMode = true;
        dirty = true;
        render();
        continue;
      }

      if (ch === 'r' || ch === 'R') {
        refresh();
        continue;
      }

      if (ch === 'a' || ch === 'A') {
        showAll = !showAll;
        refresh();
        continue;
      }

      if (ch === ' ') {
        const rows = filtered();
        const row = rows[cursor];
        if (row) {
          const k = keyOf(row);
          if (selected.has(k)) selected.delete(k);
          else selected.add(k);
          dirty = true;
          render();
        }
        continue;
      }

      if (ch === '\r' || ch === '\n' || ch === 'x' || ch === 'X') {
        const rows = filtered();
        const targets = selected.size > 0
          ? rows.filter((r) => selected.has(keyOf(r)))
          : rows[cursor]
            ? [rows[cursor]]
            : [];
        killTargets(targets).then(() => render());
        continue;
      }
    }
  };

  stdin.setRawMode?.(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  stdin.on('data', onData);
  write(style.hideCursor);

  const onSigint = () => exit();
  process.on('SIGINT', onSigint);
  process.on('SIGTERM', onSigint);

  await refresh();

  await new Promise((resolve) => {
    const tick = () => {
      if (!running) {
        process.off('SIGINT', onSigint);
        process.off('SIGTERM', onSigint);
        resolve();
        return;
      }
      setTimeout(tick, 50);
    };
    tick();
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
