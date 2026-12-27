/** Common local development ports, sorted ascending. */
export const COMMON_DEV_PORTS = Object.freeze([
  3000, 3001, 3002, 3003,
  4000, 4001, 4173, 4200, 4321, 4567,
  5000, 5001, 5173, 5174, 5432, 5500, 5555, 5678,
  6006, 6379, 6789,
  7000, 7001, 7070, 7474, 7687, 7777,
  8000, 8001, 8080, 8081, 8443, 8501, 8787, 8888, 8983,
  9000, 9001, 9090, 9200, 9229, 9300, 9411, 9418, 9876,
  10000, 10443, 11211, 15672, 27017, 28015, 33060,
]);

const COMMON_SET = new Set(COMMON_DEV_PORTS);

export function isCommonDevPort(port) {
  return COMMON_SET.has(Number(port));
}

/**
 * Sort listeners: common/dev ports first (by port), then others (by port).
 * Stable secondary key: pid, then address.
 */
export function sortListeners(listeners, { preferCommon = true } = {}) {
  return [...listeners].sort((a, b) => {
    if (preferCommon) {
      const aCommon = isCommonDevPort(a.port) ? 0 : 1;
      const bCommon = isCommonDevPort(b.port) ? 0 : 1;
      if (aCommon !== bCommon) return aCommon - bCommon;
    }
    if (a.port !== b.port) return a.port - b.port;
    if (a.pid !== b.pid) return a.pid - b.pid;
    return String(a.address).localeCompare(String(b.address));
  });
}
