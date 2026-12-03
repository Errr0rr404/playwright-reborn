#!/usr/bin/env node
import { openUrl } from './open';
import { DEFAULT_PORT, startServer } from './serve';

const USAGE = `Usage: npx playwright-reborn serve [reportFolder] [--port N] [--no-open]

Serves a Reborn report on http://127.0.0.1 so "Open trace" can start
Playwright's Trace Viewer. reportFolder defaults to reborn-report.
Port ${DEFAULT_PORT} is tried first; when it is busy a free port is used.
Press Ctrl+C to stop.`;

export type ServeArgs = { folder: string; port?: number; open: boolean };

export function parseServeArgs(args: string[]): ServeArgs {
  let folder = '';
  let port: number | undefined;
  let open = true;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--no-open') {
      open = false;
    } else if (arg === '--port' || arg === '-p' || arg.startsWith('--port=')) {
      const value = arg.startsWith('--port=') ? arg.slice('--port='.length) : args[++index];
      if (value === undefined || !/^\d+$/.test(value) || Number(value) > 65535) {
        throw new Error('--port must be a whole number from 0 to 65535.');
      }
      port = Number(value);
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option ${arg}.`);
    } else if (!folder) {
      folder = arg;
    } else {
      throw new Error('Give one report folder.');
    }
  }
  return { folder: folder || 'reborn-report', port, open };
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    process.stdout.write(`${USAGE}\n`);
    return command ? 0 : 1;
  }
  if (command !== 'serve') {
    process.stderr.write(`Unknown command ${command}.\n\n${USAGE}\n`);
    return 1;
  }
  if (rest.includes('--help') || rest.includes('-h')) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  const args = parseServeArgs(rest);
  const server = await startServer({ folder: args.folder, port: args.port, log: (line) => process.stdout.write(`${line}\n`) });
  process.stdout.write(`Serving ${server.root}\nReborn report: ${server.url}\nPress Ctrl+C to stop.\n`);
  if (args.open) openUrl(server.url);
  await new Promise<void>((resolve) => {
    const stop = () => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      server.close().then(resolve, resolve);
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  });
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  }, (error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
