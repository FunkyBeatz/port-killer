import { isCommonDevPort } from './ports.js';

const COLS = [
  { key: 'port', header: 'PORT', width: 6, align: 'right' },
  { key: 'pid', header: 'PID', width: 8, align: 'right' },
  { key: 'processName', header: 'PROCESS', width: 16, align: 'left' },
  { key: 'address', header: 'ADDRESS', width: 18, align: 'left' },
  { key: 'command', header: 'COMMAND', width: 40, align: 'left' },
];

function pad(value, width, align = 'left') {
  const s = String(value ?? '');
  const clipped = s.length > width ? `${s.slice(0, Math.max(0, width - 1))}…` : s;
  if (align === 'right') return clipped.padStart(width);
  return clipped.padEnd(width);
}

export function formatTable(listeners, { color = false } = {}) {
  if (!listeners.length) return '(no listening ports found)';

  const header = COLS.map((c) => pad(c.header, c.width, c.align)).join('  ');
  const sep = COLS.map((c) => '-'.repeat(c.width)).join('  ');

  const rows = listeners.map((l) => {
    const line = COLS.map((c) => pad(l[c.key] ?? '', c.width, c.align)).join('  ');
    if (color && isCommonDevPort(l.port)) {
      return `\x1b[36m${line}\x1b[0m`;
    }
    return line;
  });

  return [header, sep, ...rows].join('\n');
}

export function formatJson(listeners) {
  return JSON.stringify(
    listeners.map((l) => ({
      port: l.port,
      pid: l.pid,
      processName: l.processName || null,
      address: l.address,
      command: l.command || null,
      protocol: l.protocol || 'tcp',
      common: isCommonDevPort(l.port),
    })),
    null,
    2,
  );
}

export { COLS };
