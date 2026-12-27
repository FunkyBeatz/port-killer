import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseNetstatWindows, parseTasklistCsv, attachProcessNames } from '../src/platform/windows.js';
import { parseLsofListen, parsePsCommands } from '../src/platform/macos.js';
import { parseSsListen, parseNetstatLinux } from '../src/platform/linux.js';
import { dedupeListeners, parseAddressPort } from '../src/platform/shared.js';
import { isCommonDevPort, sortListeners } from '../src/ports.js';

const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const load = (name) => readFileSync(join(fixtures, name), 'utf8');

describe('parseAddressPort', () => {
  it('parses IPv4 and wildcard', () => {
    assert.deepEqual(parseAddressPort('0.0.0.0:3000'), { address: '0.0.0.0', port: 3000 });
    assert.deepEqual(parseAddressPort('*:8080'), { address: '*', port: 8080 });
    assert.deepEqual(parseAddressPort('127.0.0.1:5173'), { address: '127.0.0.1', port: 5173 });
  });

  it('parses IPv6 bracket form', () => {
    assert.deepEqual(parseAddressPort('[::1]:8080'), { address: '::1', port: 8080 });
    assert.deepEqual(parseAddressPort('[::]:3000'), { address: '::', port: 3000 });
  });

  it('rejects invalid values', () => {
    assert.equal(parseAddressPort(''), null);
    assert.equal(parseAddressPort('no-port'), null);
    assert.equal(parseAddressPort('host:99999'), null);
  });
});

describe('Windows netstat parser', () => {
  it('parses LISTENING rows and skips ESTABLISHED', () => {
    const rows = parseNetstatWindows(load('windows-netstat.txt'));
    const ports = rows.map((r) => r.port).sort((a, b) => a - b);
    assert.deepEqual(ports, [135, 445, 3000, 3000, 4200, 5173, 8080]);
    assert.ok(rows.every((r) => r.pid > 0));
    assert.ok(!rows.some((r) => r.port === 49200));
  });

  it('handles German ABHÖREN / ABHOREN locale', () => {
    const rows = parseNetstatWindows(load('windows-netstat-de.txt'));
    assert.equal(rows.length, 2);
    assert.deepEqual(
      rows.map((r) => ({ port: r.port, pid: r.pid })).sort((a, b) => a.port - b.port),
      [
        { port: 3000, pid: 1111 },
        { port: 8080, pid: 2222 },
      ],
    );
  });

  it('attaches process names from tasklist CSV', () => {
    const rows = parseNetstatWindows(load('windows-netstat.txt'));
    const names = parseTasklistCsv(load('windows-tasklist.txt'));
    const joined = attachProcessNames(rows, names);
    const node3000 = joined.find((r) => r.port === 3000 && r.address === '0.0.0.0');
    assert.equal(node3000.processName, 'node');
    const py = joined.find((r) => r.port === 8080);
    assert.equal(py.processName, 'python');
  });

  it('parses IPv6 listening rows from tcpv6 / TCPv6 output', () => {
    const rows = parseNetstatWindows(load('windows-netstat-tcpv6.txt'));
    assert.ok(rows.some((r) => r.port === 3000 && r.address === '::' && r.pid === 1234));
    assert.ok(rows.some((r) => r.port === 5173 && r.address === '::1' && r.pid === 5678));
    assert.ok(rows.some((r) => r.port === 8080 && r.address === '::1' && r.pid === 9012));
    assert.ok(rows.some((r) => r.port === 4200 && r.address === '::' && r.pid === 3333));
    // ESTABLISHED IPv6 connection must be skipped
    assert.equal(rows.filter((r) => r.port === 5173).length, 1);
  });

  it('handles Italian multi-word IN ASCOLTO state', () => {
    const rows = parseNetstatWindows(load('windows-netstat-it.txt'));
    assert.equal(rows.length, 2);
    assert.deepEqual(
      rows.map((r) => ({ port: r.port, pid: r.pid, address: r.address })).sort((a, b) => a.port - b.port),
      [
        { port: 3000, pid: 4444, address: '0.0.0.0' },
        { port: 5173, pid: 5555, address: '::1' },
      ],
    );
  });

  it('merges IPv4 + IPv6 netstat outputs like discoverWindows', () => {
    const merged = parseNetstatWindows(
      `${load('windows-netstat.txt')}\n${load('windows-netstat-tcpv6.txt')}`,
    );
    const deduped = dedupeListeners(merged);
    // Dual-stack 3000 (0.0.0.0 + ::) collapses to one row for same pid
    assert.equal(deduped.filter((r) => r.port === 3000 && r.pid === 1234).length, 1);
    assert.ok(deduped.some((r) => r.port === 5173));
    assert.ok(deduped.some((r) => r.port === 8080 && r.address === '::1'));
  });
});

describe('macOS lsof parser', () => {
  it('parses LISTEN rows with process names', () => {
    const rows = parseLsofListen(load('macos-lsof.txt'));
    assert.ok(rows.length >= 5);
    const p3000 = rows.filter((r) => r.port === 3000);
    assert.equal(p3000.length, 2);
    assert.equal(p3000[0].processName, 'node');
    assert.equal(p3000[0].pid, 1234);
  });

  it('parses ps command map', () => {
    const map = parsePsCommands(' 1234 node server.js\n 5678 node /app/vite\n');
    assert.equal(map.get(1234), 'node server.js');
    assert.equal(map.get(5678), 'node /app/vite');
  });
});

describe('Linux ss / netstat parsers', () => {
  it('parses ss -lptn with users pid/name', () => {
    const rows = parseSsListen(load('linux-ss.txt'));
    assert.ok(rows.some((r) => r.port === 3000 && r.pid === 1234 && r.processName === 'node'));
    assert.ok(rows.some((r) => r.port === 5173 && r.pid === 5678));
    assert.ok(rows.some((r) => r.port === 22 && r.processName === 'sshd'));
  });

  it('parses netstat -tulpn including tcp6', () => {
    const rows = parseNetstatLinux(load('linux-netstat.txt'));
    const ports = new Set(rows.map((r) => r.port));
    assert.ok(ports.has(3000));
    assert.ok(ports.has(5173));
    assert.ok(ports.has(8080));
    assert.ok(ports.has(22));
    const dual = rows.filter((r) => r.port === 3000);
    assert.equal(dual.length, 2);
    assert.equal(dual[0].processName, 'node');
  });
});

describe('dedupeListeners', () => {
  it('collapses dual-stack same pid+port', () => {
    const input = [
      { port: 3000, pid: 1234, address: '::', processName: 'node', command: '' },
      { port: 3000, pid: 1234, address: '0.0.0.0', processName: 'node', command: 'node server.js' },
      { port: 5173, pid: 5678, address: '127.0.0.1', processName: 'node', command: '' },
    ];
    const out = dedupeListeners(input);
    assert.equal(out.length, 2);
    const p3000 = out.find((r) => r.port === 3000);
    assert.equal(p3000.address, '0.0.0.0');
    assert.equal(p3000.command, 'node server.js');
  });

  it('keeps different pids on same port', () => {
    const out = dedupeListeners([
      { port: 3000, pid: 1, address: '127.0.0.1', processName: 'a' },
      { port: 3000, pid: 2, address: '127.0.0.1', processName: 'b' },
    ]);
    assert.equal(out.length, 2);
  });

  it('drops invalid rows', () => {
    const out = dedupeListeners([
      { port: 3000, pid: 0, address: '*' },
      { port: -1, pid: 5, address: '*' },
      null,
    ]);
    assert.equal(out.length, 0);
  });
});

describe('common ports + sort', () => {
  it('recognizes common dev ports', () => {
    assert.equal(isCommonDevPort(3000), true);
    assert.equal(isCommonDevPort(5173), true);
    assert.equal(isCommonDevPort(22), false);
  });

  it('sorts common ports before others', () => {
    const sorted = sortListeners([
      { port: 22, pid: 1, address: '*' },
      { port: 8080, pid: 2, address: '*' },
      { port: 3000, pid: 3, address: '*' },
      { port: 135, pid: 4, address: '*' },
    ]);
    assert.deepEqual(
      sorted.map((r) => r.port),
      [3000, 8080, 22, 135],
    );
  });
});

describe('end-to-end fixture pipeline', () => {
  it('windows fixture -> dedupe -> expected set', () => {
    const rows = attachProcessNames(
      parseNetstatWindows(load('windows-netstat.txt')),
      parseTasklistCsv(load('windows-tasklist.txt')),
    );
    const deduped = dedupeListeners(rows);
    const byPort = Object.fromEntries(deduped.map((r) => [r.port, r]));
    assert.equal(byPort[3000].pid, 1234);
    assert.equal(byPort[3000].processName, 'node');
    assert.equal(byPort[5173].processName, 'node');
    assert.equal(byPort[8080].processName, 'python');
    // dual-stack 3000 collapsed
    assert.equal(deduped.filter((r) => r.port === 3000).length, 1);
  });

  it('macos fixture -> dedupe', () => {
    const deduped = dedupeListeners(parseLsofListen(load('macos-lsof.txt')));
    assert.equal(deduped.filter((r) => r.port === 3000).length, 1);
    assert.ok(deduped.some((r) => r.port === 80 && r.processName === 'nginx'));
  });

  it('linux ss fixture -> dedupe', () => {
    const deduped = dedupeListeners(parseSsListen(load('linux-ss.txt')));
    assert.equal(deduped.filter((r) => r.port === 3000).length, 1);
    assert.equal(deduped.find((r) => r.port === 3000).processName, 'node');
  });
});
