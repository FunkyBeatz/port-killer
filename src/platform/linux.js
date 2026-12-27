import { runCommand, parseAddressPort, dedupeListeners } from './shared.js';
import { parseLsofListen, parsePsCommands } from './macos.js';

/**
 * Parse `ss -lptn` output.
 *
 * Example:
 *   State  Recv-Q Send-Q Local Address:Port Peer Address:Port Process
 *   LISTEN 0      511          0.0.0.0:3000      0.0.0.0:*    users:(("node",pid=1234,fd=23))
 *
 * @param {string} output
 */
export function parseSsListen(output) {
  const lines = String(output).split(/\r?\n/);
  const results = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^State\b/i.test(trimmed) || /^Netid\b/i.test(trimmed)) continue;
    if (!/\bLISTEN\b/i.test(trimmed)) continue;

    // Extract process users:(("name",pid=N,fd=N)) — may be absent without privileges
    let processName = '';
    let pid = 0;
    let command = '';

    const usersMatch = trimmed.match(/users:\(\((.*)\)\)\s*$/);
    const withoutUsers = usersMatch
      ? trimmed.slice(0, usersMatch.index).trim()
      : trimmed;

    if (usersMatch) {
      // May contain multiple processes; take the first
      const first = usersMatch[1].split('),(')[0];
      const nameMatch = first.match(/^"([^"]+)"/);
      const pidMatch = first.match(/pid=(\d+)/);
      if (nameMatch) processName = nameMatch[1];
      if (pidMatch) pid = Number(pidMatch[1]);
    }

    // Columns after removing users blob: State Recv-Q Send-Q Local Peer
    const parts = withoutUsers.split(/\s+/);
    // Find Local Address:Port — typically the 4th column (index 3) for `ss -lptn`
    // But ss formats can vary; search for a token that parses as address:port
    let local = null;
    for (let i = 3; i < parts.length; i++) {
      const candidate = parseAddressPort(parts[i]);
      if (candidate) {
        local = candidate;
        break;
      }
    }
    if (!local) continue;
    if (!Number.isFinite(pid) || pid <= 0) {
      // Still record with pid 0? Skip — we cannot kill without a pid
      continue;
    }

    results.push({
      port: local.port,
      pid,
      address: local.address,
      processName,
      command,
      protocol: 'tcp',
    });
  }

  return results;
}

/**
 * Parse `netstat -tulpn` listen lines.
 * Example:
 *   tcp  0  0  0.0.0.0:8080  0.0.0.0:*  LISTEN  1234/node
 *   tcp6 0  0  :::3000       :::*       LISTEN  1234/node
 *
 * @param {string} output
 */
export function parseNetstatLinux(output) {
  const lines = String(output).split(/\r?\n/);
  const results = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^Proto\b/i.test(trimmed) || /^Active\b/i.test(trimmed)) continue;
    if (!/^tcp/i.test(trimmed)) continue;
    if (!/\bLISTEN\b/i.test(trimmed)) continue;

    const parts = trimmed.split(/\s+/);
    if (parts.length < 6) continue;

    const local = parseAddressPort(parts[3]);
    if (!local) continue;

    // Program column is usually last: "pid/name" or "-"
    const prog = parts[parts.length - 1];
    let pid = 0;
    let processName = '';
    const progMatch = prog.match(/^(\d+)\/(.+)$/);
    if (progMatch) {
      pid = Number(progMatch[1]);
      processName = progMatch[2];
    }
    if (!pid) continue;

    results.push({
      port: local.port,
      pid,
      address: local.address,
      processName,
      command: '',
      protocol: 'tcp',
    });
  }

  return results;
}

async function attachCommands(listeners) {
  const pids = [...new Set(listeners.map((l) => l.pid).filter((p) => p > 0))];
  if (pids.length === 0) return listeners;

  const psOut = await runCommand('ps', ['-p', pids.join(','), '-o', 'pid=,args='], { soft: true });
  const cmdMap = parsePsCommands(psOut);
  return listeners.map((l) => ({
    ...l,
    command: cmdMap.get(l.pid) || l.command || '',
    processName: l.processName || (cmdMap.get(l.pid) || '').split(/\s+/)[0]?.split('/').pop() || '',
  }));
}

export async function discoverLinux() {
  // Prefer ss
  const ssOut = await runCommand('ss', ['-lptn'], { soft: true });
  let listeners = parseSsListen(ssOut);

  if (listeners.length === 0) {
    const lsofOut = await runCommand('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN'], { soft: true });
    listeners = parseLsofListen(lsofOut);
  }

  if (listeners.length === 0) {
    const netstatOut = await runCommand('netstat', ['-tulpn'], { soft: true });
    listeners = parseNetstatLinux(netstatOut);
  }

  listeners = await attachCommands(listeners);
  return dedupeListeners(listeners);
}
