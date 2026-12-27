import { parseArgs, getHelpText, getVersion } from './cli.js';
import { discoverListeners } from './discover.js';
import { killPorts } from './kill.js';
import { formatTable, formatJson } from './table.js';
import { runTui } from './tui.js';

export async function run(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);

  if (opts.unknown.length) {
    process.stderr.write(`Unknown argument(s): ${opts.unknown.join(', ')}\n\n${getHelpText()}`);
    process.exitCode = 1;
    return;
  }

  if (opts.help) {
    process.stdout.write(getHelpText());
    return;
  }

  if (opts.version) {
    process.stdout.write(`${getVersion()}\n`);
    return;
  }

  // Direct kill by port numbers
  if (opts.ports.length > 0) {
    const { results, missing } = await killPorts(opts.ports, { force: opts.force });

    for (const m of missing) {
      process.stderr.write(`No process listening on port ${m}\n`);
    }

    let failed = missing.length > 0;
    for (const r of results) {
      if (r.ok) {
        const forced = r.forced ? ' (forced)' : '';
        process.stdout.write(`Killed PID ${r.pid} on port ${r.port}${r.processName ? ` (${r.processName})` : ''}${forced}\n`);
      } else {
        failed = true;
        process.stderr.write(`Failed to kill PID ${r.pid} on port ${r.port}: ${r.error || 'unknown error'}\n`);
      }
    }

    if (failed) process.exitCode = 1;
    return;
  }

  // List mode
  if (opts.list || opts.json || !process.stdin.isTTY || !process.stdout.isTTY) {
    // --json implies list; non-TTY defaults to list
    const listeners = await discoverListeners({ all: opts.all });
    if (opts.json) {
      process.stdout.write(`${formatJson(listeners)}\n`);
    } else {
      const useColor = Boolean(process.stdout.isTTY);
      process.stdout.write(`${formatTable(listeners, { color: useColor })}\n`);
    }
    return;
  }

  // Interactive TUI
  await runTui({ all: opts.all, force: opts.force });
}

export { parseArgs, discoverListeners, killPorts };
