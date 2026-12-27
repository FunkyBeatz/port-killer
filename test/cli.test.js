import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parseArgs, getHelpText, getVersion } from '../src/cli.js';
import { formatTable, formatJson } from '../src/table.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bin = join(root, 'bin', 'port-killer.js');

function runCli(args, { timeout = 20_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bin, ...args], {
      cwd: root,
      env: { ...process.env, NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`CLI timed out: ${args.join(' ')}\nstdout=${stdout}\nstderr=${stderr}`));
    }, timeout);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

describe('parseArgs', () => {
  it('parses flags and ports', () => {
    const opts = parseArgs(['-l', '--json', '-a', '-f', '3000', '5173']);
    assert.equal(opts.list, true);
    assert.equal(opts.json, true);
    assert.equal(opts.all, true);
    assert.equal(opts.force, true);
    assert.deepEqual(opts.ports, [3000, 5173]);
  });

  it('parses help and version', () => {
    assert.equal(parseArgs(['-h']).help, true);
    assert.equal(parseArgs(['--version']).version, true);
  });

  it('collects unknown args', () => {
    const opts = parseArgs(['--nope', 'notaport', '99999']);
    assert.deepEqual(opts.unknown, ['--nope', 'notaport', '99999']);
  });
});

describe('help / version output', () => {
  it('prints help via -h', async () => {
    const { code, stdout } = await runCli(['-h']);
    assert.equal(code, 0);
    assert.match(stdout, /port-killer/);
    assert.match(stdout, /--list/);
    assert.match(stdout, /Keybindings/);
  });

  it('prints version via -v', async () => {
    const { code, stdout } = await runCli(['-v']);
    assert.equal(code, 0);
    assert.equal(stdout.trim(), getVersion());
  });

  it('exits non-zero on unknown args', async () => {
    const { code, stderr } = await runCli(['--wat']);
    assert.equal(code, 1);
    assert.match(stderr, /Unknown/);
  });
});

describe('list / json modes', () => {
  it('lists ports with -l', async () => {
    const { code, stdout } = await runCli(['-l', '-a']);
    assert.equal(code, 0);
    // Either a header table or empty message
    assert.ok(/PORT|no listening ports/i.test(stdout));
  });

  it('emits JSON with --list --json', async () => {
    const { code, stdout } = await runCli(['--list', '--json', '--all']);
    assert.equal(code, 0);
    const data = JSON.parse(stdout);
    assert.ok(Array.isArray(data));
    if (data.length > 0) {
      assert.ok('port' in data[0]);
      assert.ok('pid' in data[0]);
      assert.ok('processName' in data[0]);
      assert.ok('address' in data[0]);
    }
  });

  it('reports missing ports when killing nonexistent', async () => {
    // Pick a high unlikely ephemeral port that isn't listening
    const { code, stderr } = await runCli(['65534']);
    assert.equal(code, 1);
    assert.match(stderr, /65534/);
  });
});

describe('format helpers', () => {
  it('formats a table', () => {
    const text = formatTable([
      { port: 3000, pid: 1, processName: 'node', address: '127.0.0.1', command: 'node app' },
    ]);
    assert.match(text, /PORT/);
    assert.match(text, /3000/);
    assert.match(text, /node/);
  });

  it('formats empty table', () => {
    assert.match(formatTable([]), /no listening/);
  });

  it('formats json', () => {
    const json = JSON.parse(formatJson([
      { port: 3000, pid: 1, processName: 'node', address: '*', command: '' },
    ]));
    assert.equal(json[0].port, 3000);
    assert.equal(json[0].common, true);
  });

  it('help text is non-empty', () => {
    assert.ok(getHelpText().length > 100);
  });
});
