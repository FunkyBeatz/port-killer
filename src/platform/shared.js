import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * @typedef {object} Listener
 * @property {number} port
 * @property {number} pid
 * @property {string} processName
 * @property {string} address
 * @property {string} [command]
 * @property {string} [protocol]
 */

/**
 * Run a command and return stdout (stderr ignored unless exit fails hard).
 * Returns empty string on failure when `soft` is true.
 */
export async function runCommand(file, args = [], { soft = false, timeout = 15_000, maxBuffer = 8 * 1024 * 1024, env } = {}) {
  try {
    const { stdout } = await execFileAsync(file, args, {
      encoding: 'utf8',
      timeout,
      maxBuffer,
      windowsHide: true,
      env: env ? { ...process.env, ...env } : process.env,
    });
    return stdout ?? '';
  } catch (err) {
    if (soft) {
      // Some tools (ss/lsof/netstat) write useful output even on non-zero exit.
      if (err && typeof err.stdout === 'string' && err.stdout.length > 0) {
        return err.stdout;
      }
      return '';
    }
    throw err;
  }
}

/**
 * Parse host:port from an address string.
 * Handles IPv6 forms like [::1]:3000 and *:8080 and 0.0.0.0:3000.
 */
export function parseAddressPort(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return null;

  // IPv6 bracket form: [addr]:port
  if (value.startsWith('[')) {
    const close = value.indexOf(']');
    if (close === -1) return null;
    const address = value.slice(1, close);
    const portPart = value.slice(close + 1);
    const m = portPart.match(/^:(\d+)$/);
    if (!m) return null;
    return { address, port: Number(m[1]) };
  }

  // host:port (last colon separates port)
  const lastColon = value.lastIndexOf(':');
  if (lastColon === -1) return null;
  const address = value.slice(0, lastColon) || '*';
  const port = Number(value.slice(lastColon + 1));
  if (!Number.isFinite(port) || port <= 0 || port > 65535) return null;
  return { address, port };
}

/**
 * Deduplicate dual-stack IPv4/IPv6 listeners for the same PID + port.
 * Prefers IPv4-looking addresses, then more specific addresses over wildcards.
 */
export function dedupeListeners(listeners) {
  /** @type {Map<string, Listener>} */
  const map = new Map();

  for (const item of listeners) {
    if (!item || !Number.isFinite(item.port) || !Number.isFinite(item.pid)) continue;
    if (item.pid <= 0 || item.port <= 0) continue;

    const key = `${item.pid}:${item.port}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, normalizeListener(item));
      continue;
    }
    map.set(key, preferListener(existing, normalizeListener(item)));
  }

  return [...map.values()];
}

function normalizeListener(item) {
  return {
    port: Number(item.port),
    pid: Number(item.pid),
    processName: item.processName ? String(item.processName) : '',
    address: item.address != null ? String(item.address) : '*',
    command: item.command ? String(item.command) : '',
    protocol: item.protocol ? String(item.protocol) : 'tcp',
  };
}

function addressScore(address) {
  const a = String(address);
  if (a === '*' || a === '0.0.0.0' || a === '::' || a === '[::]') return 0;
  if (a.includes(':') || a.startsWith('[')) return 1; // IPv6
  return 2; // IPv4 / hostname
}

function preferListener(a, b) {
  const scoreDiff = addressScore(b.address) - addressScore(a.address);
  if (scoreDiff !== 0) return scoreDiff > 0 ? b : a;

  // Prefer richer metadata
  const aMeta = (a.processName ? 1 : 0) + (a.command ? 1 : 0);
  const bMeta = (b.processName ? 1 : 0) + (b.command ? 1 : 0);
  if (bMeta !== aMeta) return bMeta > aMeta ? b : a;
  return a;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
