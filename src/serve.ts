import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { findReportFile } from './paths';

export const DEFAULT_PORT = 9330;
export const HOST = '127.0.0.1';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.zip': 'application/zip',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8',
  '.xml': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

// Turns a request path into a file path inside `root`, or '' when it could
// leave the folder. Takes `pathImpl` so Windows rules can be tested anywhere.
export function resolveRequestPath(root: string, requestPath: string, pathImpl: typeof path = path): string {
  if (typeof requestPath !== 'string' || !requestPath.startsWith('/')) return '';
  let decoded: string;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch {
    return '';
  }
  // Backslashes and colons are separators or drive letters on Windows; NUL ends paths.
  if (/[\\:\0]/.test(decoded)) return '';
  const segments = decoded.split('/').filter((segment) => segment !== '');
  // No `.`/`..` segments and no hidden files such as staging folders.
  if (segments.some((segment) => segment.startsWith('.'))) return '';
  const base = pathImpl.resolve(root);
  const target = pathImpl.resolve(base, ...segments);
  if (!isInside(base, target, pathImpl)) return '';
  return target;
}

export function isInside(root: string, target: string, pathImpl: typeof path = path): boolean {
  const relative = pathImpl.relative(root, target);
  if (relative === '') return true;
  return relative !== '..' && !relative.startsWith(`..${pathImpl.sep}`) && !pathImpl.isAbsolute(relative);
}

// DNS rebinding: a page on another site must not reach the report through a
// name that resolves to 127.0.0.1.
export function allowedHost(host: string | undefined, port: number): boolean {
  if (!host) return false;
  const names = [`${HOST}:${port}`, `localhost:${port}`];
  // Browsers leave the default port out of the Host header.
  if (port === 80) names.push(HOST, 'localhost');
  return names.includes(host.toLowerCase());
}

export type ServeOptions = {
  folder: string;
  // When this port is busy the server takes any free one.
  port?: number;
  log?: (line: string) => void;
};

export type RunningServer = {
  url: string;
  port: number;
  root: string;
  reportFile: string;
  close: () => Promise<void>;
};

export async function reportRoot(folder: string): Promise<{ root: string; reportFile: string }> {
  let target = path.resolve(folder);
  let stat = await fs.promises.stat(target).catch(() => undefined);
  if (stat?.isFile() && target.endsWith('.html')) {
    target = path.dirname(target);
    stat = await fs.promises.stat(target).catch(() => undefined);
  }
  if (!stat?.isDirectory()) throw new Error(`Report folder ${target} was not found.`);
  const root = await fs.promises.realpath(target);
  const reportFile = await findReportFile(root);
  if (!reportFile) throw new Error(`${target} does not hold a Reborn report.`);
  return { root, reportFile };
}

export function createHandler(root: string, reportFile: string, port: () => number): http.RequestListener {
  return (request, response) => {
    const send = (status: number, text: string, headers: Record<string, string> = {}) => {
      response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', ...headers });
      response.end(request.method === 'HEAD' ? undefined : text);
    };
    if (request.method !== 'GET' && request.method !== 'HEAD') return send(405, 'Method not allowed', { Allow: 'GET, HEAD' });
    if (!allowedHost(request.headers.host, port())) return send(403, 'Forbidden');
    const raw = request.url || '/';
    const pathname = raw.split(/[?#]/)[0];
    if (pathname === '/' || pathname === '') return send(302, '', { Location: `/${encodeURIComponent(reportFile)}` });
    const target = resolveRequestPath(root, pathname);
    if (!target) return send(404, 'Not found');
    serveFile(root, target, pathname, request.method === 'HEAD', response, send).catch(() => {
      if (!response.headersSent) send(500, 'Could not read the file');
      else response.destroy();
    });
  };
}

async function serveFile(
  root: string,
  target: string,
  pathname: string,
  head: boolean,
  response: http.ServerResponse,
  send: (status: number, text: string, headers?: Record<string, string>) => void,
): Promise<void> {
  let real: string;
  try {
    real = await fs.promises.realpath(target);
  } catch {
    return send(404, 'Not found');
  }
  // A symbolic link may not lead out of the report folder.
  if (!isInside(root, real)) return send(404, 'Not found');
  let stat = await fs.promises.stat(real);
  if (stat.isDirectory()) {
    // One leading slash, so `//host/dir` can never become a link to another site.
    if (!pathname.endsWith('/')) return send(301, '', { Location: `/${pathname.replace(/^\/+/, '')}/` });
    try {
      real = await fs.promises.realpath(path.join(real, 'index.html'));
    } catch {
      return send(404, 'Not found');
    }
    if (!isInside(root, real)) return send(404, 'Not found');
    stat = await fs.promises.stat(real);
  }
  if (!stat.isFile()) return send(404, 'Not found');
  const type = TYPES[path.extname(real).toLowerCase()] || 'application/octet-stream';
  response.writeHead(200, {
    'Content-Type': type,
    'Content-Length': String(stat.size),
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  if (head) {
    response.end();
    return;
  }
  const stream = fs.createReadStream(real);
  stream.on('error', () => response.destroy());
  stream.pipe(response);
}

function listen(server: http.Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve((server.address() as AddressInfo).port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, HOST);
  });
}

export async function startServer(options: ServeOptions): Promise<RunningServer> {
  const { root, reportFile } = await reportRoot(options.folder);
  let port = 0;
  const server = http.createServer(createHandler(root, reportFile, () => port));
  const wanted = options.port ?? DEFAULT_PORT;
  try {
    port = await listen(server, wanted);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'EADDRINUSE' && code !== 'EACCES') throw error;
    options.log?.(`Port ${wanted} is busy. Using a free port instead.`);
    port = await listen(server, 0);
  }
  const sockets = new Set<import('node:net').Socket>();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  return {
    url: `http://${HOST}:${port}/${reportFile}`,
    port,
    root,
    reportFile,
    close: () => new Promise<void>((resolve) => {
      for (const socket of sockets) socket.destroy();
      server.close(() => resolve());
    }),
  };
}
