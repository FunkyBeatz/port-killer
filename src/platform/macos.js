import { runCommand, parseAddressPort, dedupeListeners } from './shared.js';

/**
 * Parse `lsof -nP -iTCP -sTCP:LISTEN` output.
 * Columns (default): COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME
 *
 * NAME examples:
 *   *:3000 (LISTEN)
 *   127.0.0.1:5173 (LISTEN)
 *   [::1]:8080 (LISTEN)
 *
 * @param {string} output
 */
export function parseLsofListen(output) {
  const lines = String(output).split(/\r?\n/);
  const results = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^COMMAND\b/i.test(trimmed)) continue;

    // Split carefully: NAME can contain spaces before "(LISTEN)"
    const parts = trimmed.split(/\s+/);
    if (parts.length < 9) continue;

    const processName = parts[0];
    const pid = Number(parts[1]);
    if (!Number.isFinite(pid) || pid <= 0) continue;

    // NAME is typically the last field(s). Join from index 8 onward.
    const nameField = parts.slice(8).join(' ');
    const listenMatch = nameField.match(/^(.*?)\s*\(LISTEN\)\s*$/i);
    const addrRaw = listenMatch ? listenMatch[1] : nameField;
    const parsed = parseAddressPort(addrRaw);
    if (!parsed) continue;

    results.push({
      port: parsed.port,
      pid,
      address: parsed.address,
      processName,
      command: '',
      protocol: 'tcp',
    });
  }

  return results;
}

/**
 * Best-effort command line via `ps -p <pids> -o pid=,command=`
 * @param {string} output
 * @returns {Map<number, string>}
 */
export function parsePsCommands(output) {
  /** @type {Map<number, string>} */
  const map = new Map();
  for (const line of String(output).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^(\d+)\s+(.*)$/);
    if (!m) continue;
    map.set(Number(m[1]), m[2]);
  }
  return map;
}

export async function discoverMacos() {
  const lsofOut = await runCommand('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN'], { soft: true });
  let listeners = parseLsofListen(lsofOut);

  const pids = [...new Set(listeners.map((l) => l.pid))];
  if (pids.length > 0) {
    const psOut = await runCommand('ps', ['-p', pids.join(','), '-o', 'pid=,command='], { soft: true });
    const cmdMap = parsePsCommands(psOut);
    listeners = listeners.map((l) => ({
      ...l,
      command: cmdMap.get(l.pid) || l.command || '',
    }));
  }

  return dedupeListeners(listeners);
}
