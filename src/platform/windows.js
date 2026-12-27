import { runCommand, parseAddressPort, dedupeListeners } from './shared.js';

/**
 * Detect listening rows in netstat output across locales.
 * English: LISTENING; German: ABHÖREN; French: ÉCOUTE; Spanish: ESCUCHANDO; Italian: IN ASCOLTO.
 */
const LISTEN_RE = /listen|abh[oö]ren|écoute|ecoute|escuchando|in ascolto/i;
const NON_LISTEN_RE = /estab|time_wait|close_wait|fin_wait|syn_|last_ack|closing|bound/i;

/**
 * Parse `netstat -ano -p tcp` output into listeners (without process names).
 * @param {string} output
 */
export function parseNetstatWindows(output) {
  const lines = String(output).split(/\r?\n/);
  const results = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^Proto\b/i.test(trimmed) || /^Active\b/i.test(trimmed)) continue;

    const parts = trimmed.split(/\s+/);
    if (parts.length < 4) continue;

    const proto = parts[0];
    // Windows uses TCP for IPv4; TCPv6 (or still TCP) for IPv6 rows from -p tcpv6 / -ano
    if (!/^TCP(v6)?$/i.test(proto)) continue;

    const local = parts[1];
    const foreign = parts[2];
    const pid = Number(parts[parts.length - 1]);
    if (!Number.isFinite(pid) || pid < 0) continue;

    // State may be multi-word in some locales (e.g. Italian "IN ASCOLTO")
    const state = parts.length >= 5 ? parts.slice(3, -1).join(' ') : '';

    const isListen = LISTEN_RE.test(state);
    const isNonListen = NON_LISTEN_RE.test(state);
    const foreignUnbound = /^\*:\*$|^0\.0\.0\.0:0$|^\[::\]:0$|^:::\*$|^:::\s*0$/i.test(foreign);

    if (isNonListen) continue;
    if (!isListen) {
      // Locale-unknown: accept only when foreign looks unbound and we have 5 columns
      if (!(foreignUnbound && parts.length >= 5 && state && !isNonListen)) continue;
      // If state is present but matched neither listen nor non-listen, treat unbound foreign as listen
      if (!foreignUnbound) continue;
    }

    const parsed = parseAddressPort(local);
    if (!parsed) continue;

    results.push({
      port: parsed.port,
      pid,
      address: parsed.address,
      protocol: 'tcp',
      processName: '',
      command: '',
    });
  }

  return results;
}

/**
 * Parse `tasklist /FO CSV /NH` into a pid -> image name map.
 * @param {string} output
 * @returns {Map<number, string>}
 */
export function parseTasklistCsv(output) {
  /** @type {Map<number, string>} */
  const map = new Map();

  for (const line of String(output).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const cols = parseCsvLine(trimmed);
    if (cols.length < 2) continue;
    const name = cols[0].replace(/\.exe$/i, '');
    const pid = Number(cols[1]);
    if (!Number.isFinite(pid)) continue;
    map.set(pid, name || cols[0]);
  }

  return map;
}

function parseCsvLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === ',' && !inQuotes) {
      result.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  result.push(current);
  return result;
}

export function attachProcessNames(listeners, nameMap) {
  return listeners.map((l) => ({
    ...l,
    processName: nameMap.get(l.pid) || l.processName || '',
  }));
}

export async function discoverWindows() {
  // -p tcp is IPv4-only; -p tcpv6 covers IPv6 listeners ([::]/3000, [::1]:5173, …)
  const [tcpOut, tcpv6Out] = await Promise.all([
    runCommand('netstat', ['-ano', '-p', 'tcp'], { soft: true }),
    runCommand('netstat', ['-ano', '-p', 'tcpv6'], { soft: true }),
  ]);
  let listeners = parseNetstatWindows(`${tcpOut}\n${tcpv6Out}`);

  let nameMap = new Map();
  const tasklistOut = await runCommand('tasklist', ['/FO', 'CSV', '/NH'], { soft: true });
  if (tasklistOut) {
    nameMap = parseTasklistCsv(tasklistOut);
  } else {
    const wmicOut = await runCommand('wmic', ['process', 'get', 'ProcessId,Name', '/FORMAT:CSV'], { soft: true });
    if (wmicOut) nameMap = parseWmicProcessCsv(wmicOut);
  }

  listeners = attachProcessNames(listeners, nameMap);
  return dedupeListeners(listeners);
}

function parseWmicProcessCsv(output) {
  /** @type {Map<number, string>} */
  const map = new Map();
  const lines = String(output).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return map;

  const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const nameIdx = header.findIndex((h) => h === 'name');
  const pidIdx = header.findIndex((h) => h === 'processid');
  if (nameIdx === -1 || pidIdx === -1) return map;

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const pid = Number(cols[pidIdx]);
    if (!Number.isFinite(pid)) continue;
    const name = String(cols[nameIdx] || '').replace(/\.exe$/i, '');
    map.set(pid, name);
  }
  return map;
}
