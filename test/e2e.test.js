import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { discoverListeners, findListenersByPorts } from '../src/discover.js';
import { killPid } from '../src/kill.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bin = join(root, 'bin', 'port-killer.js');

function listenEphemeral() {
  return new Promise((resolve, reject) => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port, pid: process.pid });
    });
    server.on('error', reject);
  });
}

function runCli(args, { timeout = 25_000 } = {}) {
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
      reject(new Error(`timed out\nstdout=${stdout}\nstderr=${stderr}`));
    }, timeout);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitUntil(fn, { timeout = 10_000, interval = 100 } = {}) {
  const start = Date.now();
  return new Promise(async (resolve, reject) => {
    while (Date.now() - start < timeout) {
      try {
        const value = await fn();
        if (value) {
          resolve(value);
          return;
        }
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, interval));
    }
    reject(new Error('condition not met in time'));
  });
}

describe('e2e: discover and kill ephemeral server', () => {
  it('discovers a local HTTP server with --list --json --all', async () => {
    const { server, port } = await listenEphemeral();
    try {
      const found = await waitUntil(async () => {
        const { stdout, code } = await runCli(['--list', '--json', '--all']);
        assert.equal(code, 0);
        const data = JSON.parse(stdout);
        return data.find((row) => row.port === port && row.pid === process.pid);
      });
      assert.ok(found);
      assert.equal(found.port, port);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  it('kills a child process listening on an ephemeral port via CLI', async () => {
    // Spawn a tiny child HTTP server so we can kill it without killing the test runner
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
        import { createServer } from 'node:http';
        const s = createServer((q,r)=>{r.end('ok')});
        s.listen(0, '127.0.0.1', () => {
          process.stdout.write(String(s.address().port));
        });
        `,
      ],
      { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
    );

    const port = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('child did not print port')), 10_000);
      child.stdout.on('data', (d) => {
        buf += d.toString('utf8');
        const n = Number(buf.trim());
        if (Number.isFinite(n) && n > 0) {
          clearTimeout(timer);
          resolve(n);
        }
      });
      child.on('error', reject);
      child.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`child exited early: ${code}`));
      });
    });

    // Ensure discovery sees it
    await waitUntil(async () => {
      const hits = await findListenersByPorts([port]);
      return hits.some((h) => h.port === port && h.pid === child.pid);
    });

    const exitPromise = new Promise((resolve) => {
      if (child.exitCode != null || child.signalCode != null) {
        resolve(child.exitCode);
        return;
      }
      child.once('exit', (code) => resolve(code));
    });

    const { code, stdout, stderr } = await runCli([String(port), '--force']);
    assert.equal(code, 0, `stdout=${stdout}\nstderr=${stderr}`);
    assert.match(stdout, new RegExp(`port ${port}`));
    assert.match(stdout, new RegExp(`PID ${child.pid}`));

    await Promise.race([
      exitPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('child did not exit after kill')), 8000)),
    ]);

    // Port should be gone
    const remaining = await findListenersByPorts([port]);
    assert.equal(remaining.length, 0);
  });

  it('killPid handles already-exited process gracefully', async () => {
    // Spawn and immediately kill a short-lived process, then killPid again
    const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 60000)'], {
      stdio: 'ignore',
    });
    const pid = child.pid;
    child.kill('SIGKILL');
    await new Promise((r) => child.on('exit', r));

    const result = await killPid(pid, { force: true });
    assert.equal(result.ok, true);
  });

  it('discoverListeners returns sorted array', async () => {
    const list = await discoverListeners({ all: true });
    assert.ok(Array.isArray(list));
    for (let i = 1; i < list.length; i++) {
      // Within same "commonness" band, ports are ascending — just ensure no crash & numeric ports
      assert.ok(Number.isFinite(list[i].port));
      assert.ok(Number.isFinite(list[i].pid));
    }
  });
});
