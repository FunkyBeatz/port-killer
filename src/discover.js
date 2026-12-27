import { platform } from 'node:os';
import { discoverWindows } from './platform/windows.js';
import { discoverMacos } from './platform/macos.js';
import { discoverLinux } from './platform/linux.js';
import { isCommonDevPort, sortListeners } from './ports.js';

export async function discoverListeners({ all = false } = {}) {
  const os = platform();
  let listeners;

  if (os === 'win32') {
    listeners = await discoverWindows();
  } else if (os === 'darwin') {
    listeners = await discoverMacos();
  } else {
    // linux, freebsd, etc. — try linux strategy (ss/lsof/netstat)
    listeners = await discoverLinux();
  }

  if (!all) {
    listeners = listeners.filter((l) => isCommonDevPort(l.port));
  }

  return sortListeners(listeners, { preferCommon: true });
}

export async function findListenersByPorts(ports) {
  const wanted = new Set(ports.map(Number));
  const all = await discoverListeners({ all: true });
  return all.filter((l) => wanted.has(l.port));
}
