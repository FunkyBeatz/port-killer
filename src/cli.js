import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HELP = `port-killer - list and kill stuck local development ports

Usage:
  npx github:FunkyBeatz/port-killer                  Interactive TUI (TTY)
  npx github:FunkyBeatz/port-killer <port> [ports...] Kill one or more ports
  npx github:FunkyBeatz/port-killer -l               List listening ports and exit

Options:
  -l, --list       Print active listening ports as a table and exit
      --json       Machine-readable JSON (use with --list)
  -a, --all        Include all listening TCP ports (not only common dev ports)
  -f, --force      Force-kill immediately (SIGKILL / taskkill /F)
  -h, --help       Show help
  -v, --version    Show version

Keybindings (interactive):
  ↑/↓ or j/k       Move selection
  Enter or x       Kill highlighted port
  Space            Toggle multi-select
  /                Live-filter by port or process name
  r                Refresh
  a                Toggle common-dev vs all ports
  q / Esc / Ctrl+C Exit
`;

export function parseArgs(argv) {
  const options = {
    help: false,
    version: false,
    list: false,
    json: false,
    all: false,
    force: false,
    ports: [],
    unknown: [],
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      options.help = true;
      continue;
    }
    if (arg === '-v' || arg === '--version') {
      options.version = true;
      continue;
    }
    if (arg === '-l' || arg === '--list') {
      options.list = true;
      continue;
    }
    if (arg === '--json') {
      options.json = true;
      continue;
    }
    if (arg === '-a' || arg === '--all') {
      options.all = true;
      continue;
    }
    if (arg === '-f' || arg === '--force') {
      options.force = true;
      continue;
    }
    if (arg.startsWith('-')) {
      options.unknown.push(arg);
      continue;
    }
    const port = Number(arg);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      options.unknown.push(arg);
      continue;
    }
    options.ports.push(port);
  }

  return options;
}

export function getHelpText() {
  return HELP;
}

export function getVersion() {
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    const pkg = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8'));
    return pkg.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}
