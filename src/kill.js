import { platform } from 'node:os';
import { kill as nodeKill } from 'node:process';
import { runCommand, sleep } from './platform/shared.js';

/**
 * Kill a process by PID.
 * @param {number} pid
 * @param {{ force?: boolean }} [opts]
 * @returns {Promise<{ ok: boolean, pid: number, forced: boolean, error?: string }>}
 */
export async function killPid(pid, { force = false } = {}) {
  const id = Number(pid);
  if (!Number.isFinite(id) || id <= 0) {
    return { ok: false, pid: id, forced: false, error: 'invalid pid' };
  }

  if (platform() === 'win32') {
    return killWindows(id, force);
  }
  return killUnix(id, force);
}

async function killWindows(pid, force) {
  // First attempt without /F unless force requested; then escalate.
  const attempts = force
    ? [['/PID', String(pid), '/T', '/F']]
    : [
        ['/PID', String(pid), '/T'],
        ['/PID', String(pid), '/T', '/F'],
      ];

  let lastError = '';
  for (let i = 0; i < attempts.length; i++) {
    const forced = attempts[i].includes('/F');
    try {
      await runCommand('taskkill', attempts[i], { soft: false });
      return { ok: true, pid, forced };
    } catch (err) {
      lastError = normalizeWinError(err);
      // Already exited
      if (/not found|no running|not exist|not found\./i.test(lastError)) {
        return { ok: true, pid, forced, error: 'already exited' };
      }
      // Access denied — don't crash
      if (/access is denied|access denied|eperm/i.test(lastError)) {
        return { ok: false, pid, forced, error: 'permission denied' };
      }
      // If first non-force failed for other reasons, try force next
      if (!forced) continue;
      return { ok: false, pid, forced, error: lastError || 'taskkill failed' };
    }
  }
  return { ok: false, pid, forced: force, error: lastError || 'taskkill failed' };
}

function normalizeWinError(err) {
  const parts = [
    err && err.message,
    err && err.stderr,
    err && err.stdout,
  ].filter(Boolean);
  return parts.join(' ').trim();
}

async function killUnix(pid, force) {
  const exists = () => {
    try {
      nodeKill(pid, 0);
      return true;
    } catch (err) {
      if (err && err.code === 'ESRCH') return false;
      if (err && (err.code === 'EPERM' || err.code === 'EACCES')) return true;
      return false;
    }
  };

  const send = (signal) => {
    try {
      nodeKill(pid, signal);
      return { sent: true };
    } catch (err) {
      if (err && err.code === 'ESRCH') return { sent: false, gone: true };
      if (err && (err.code === 'EPERM' || err.code === 'EACCES')) {
        return { sent: false, error: 'permission denied' };
      }
      return { sent: false, error: err.message || String(err) };
    }
  };

  if (force) {
    const r = send('SIGKILL');
    if (r.gone) return { ok: true, pid, forced: true, error: 'already exited' };
    if (r.error) return { ok: false, pid, forced: true, error: r.error };
    return { ok: true, pid, forced: true };
  }

  // SIGTERM then brief wait, then SIGKILL
  const term = send('SIGTERM');
  if (term.gone) return { ok: true, pid, forced: false, error: 'already exited' };
  if (term.error) return { ok: false, pid, forced: false, error: term.error };

  await sleep(400);
  if (!exists()) return { ok: true, pid, forced: false };

  const kill = send('SIGKILL');
  if (kill.gone) return { ok: true, pid, forced: true, error: 'already exited' };
  if (kill.error) return { ok: false, pid, forced: true, error: kill.error };
  return { ok: true, pid, forced: true };
}

/**
 * Kill all listeners matching the given ports (may be multiple PIDs per port).
 */
export async function killPorts(ports, { force = false } = {}) {
  const { findListenersByPorts } = await import('./discover.js');
  const listeners = await findListenersByPorts(ports);
  if (listeners.length === 0) {
    return { listeners: [], results: [], missing: ports.map(Number) };
  }

  const foundPorts = new Set(listeners.map((l) => l.port));
  const missing = ports.map(Number).filter((p) => !foundPorts.has(p));

  // Unique PIDs to avoid double-killing
  const byPid = new Map();
  for (const l of listeners) {
    if (!byPid.has(l.pid)) byPid.set(l.pid, l);
  }

  const results = [];
  for (const [pid, listener] of byPid) {
    const result = await killPid(pid, { force });
    results.push({ ...result, port: listener.port, processName: listener.processName });
  }

  return { listeners, results, missing };
}
