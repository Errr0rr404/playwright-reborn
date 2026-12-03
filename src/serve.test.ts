import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { parseServeArgs } from './cli';
import { DATA_TAG } from './paths';
import { allowedHost, resolveRequestPath, startServer, type RunningServer } from './serve';

describe('resolveRequestPath', () => {
  it('keeps posix paths inside the folder', () => {
    const root = '/srv/report';
    assert.equal(resolveRequestPath(root, '/index.html', path.posix), '/srv/report/index.html');
    assert.equal(resolveRequestPath(root, '/trace-viewer/sw.bundle.js', path.posix), '/srv/report/trace-viewer/sw.bundle.js');
    assert.equal(resolveRequestPath(root, '/assets/attachments/a%20b.zip', path.posix), '/srv/report/assets/attachments/a b.zip');
    for (const bad of [
      '/../etc/passwd', '/assets/../../etc/passwd', '/%2e%2e/etc/passwd', '/%2E%2E%2Fetc%2Fpasswd', '/.%2e/x', '/..%2f..%2fetc',
      '/assets/%2e%2e/%2e%2e/x', '/..\\x', '/%5c..%5cx', '/a%00.html', '/%E0%A4%A', '/.git/config', '/.reborn-staging-x/index.html',
      'index.html', '/C:/Windows/win.ini',
    ]) {
      assert.equal(resolveRequestPath(root, bad, path.posix), '', bad);
    }
  });

  it('keeps Windows paths inside the folder', () => {
    const root = 'C:\\work\\reborn-report';
    assert.equal(resolveRequestPath(root, '/trace-viewer/index.html', path.win32), 'C:\\work\\reborn-report\\trace-viewer\\index.html');
    assert.equal(resolveRequestPath(root, '/assets/attachments/one/000-trace.zip', path.win32), 'C:\\work\\reborn-report\\assets\\attachments\\one\\000-trace.zip');
    for (const bad of [
      '/..\\..\\Windows\\win.ini', '/%5c..%5c..%5cWindows', '/assets\\..\\..\\x', '/%2e%2e%5cx', '/C:/Windows/win.ini', '/C%3A%5CWindows',
      '/\\\\server\\share\\x', '/%5C%5Cserver%5Cshare', '/index.html::$DATA', '/../x', '/%2e%2e/x',
    ]) {
      assert.equal(resolveRequestPath(root, bad, path.win32), '', bad);
    }
  });
});

describe('allowedHost', () => {
  it('only answers to 127.0.0.1 and localhost on its own port', () => {
    assert.equal(allowedHost('127.0.0.1:9330', 9330), true);
    assert.equal(allowedHost('localhost:9330', 9330), true);
    assert.equal(allowedHost('evil.example:9330', 9330), false);
    assert.equal(allowedHost('127.0.0.1:9331', 9330), false);
    assert.equal(allowedHost(undefined, 9330), false);
    assert.equal(allowedHost('127.0.0.1', 9330), false);
    assert.equal(allowedHost('127.0.0.1', 80), true);
    assert.equal(allowedHost('LOCALHOST:9330', 9330), true);
  });
});

describe('parseServeArgs', () => {
  it('reads the folder, port and --no-open', () => {
    assert.deepEqual(parseServeArgs([]), { folder: 'reborn-report', port: undefined, open: true });
    assert.deepEqual(parseServeArgs(['out/qa', '--port', '8080', '--no-open']), { folder: 'out/qa', port: 8080, open: false });
    assert.deepEqual(parseServeArgs(['--port=0']), { folder: 'reborn-report', port: 0, open: true });
    assert.throws(() => parseServeArgs(['--port', 'abc']), /--port/);
    assert.throws(() => parseServeArgs(['--port', '70000']), /--port/);
    assert.throws(() => parseServeArgs(['--port']), /--port/);
    assert.throws(() => parseServeArgs(['--host', '0.0.0.0']), /Unknown option/);
    assert.throws(() => parseServeArgs(['a', 'b']), /one report folder/);
  });
});

describe('startServer', () => {
  let root: string;
  let report: string;
  let server: RunningServer;

  before(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'reborn-serve-'));
    report = path.join(root, 'report');
    await fs.mkdir(path.join(report, 'assets', 'attachments'), { recursive: true });
    await fs.mkdir(path.join(report, 'trace-viewer'), { recursive: true });
    await fs.writeFile(path.join(report, 'index.html'), `<html>${DATA_TAG}{}</script></html>`);
    await fs.writeFile(path.join(report, 'trace-viewer', 'index.html'), 'viewer');
    await fs.writeFile(path.join(report, 'trace-viewer', 'sw.bundle.js'), 'self.x = 1;');
    await fs.writeFile(path.join(report, 'assets', 'attachments', 'trace.zip'), 'PK');
    await fs.writeFile(path.join(root, 'secret.txt'), 'outside');
    await fs.symlink(path.join(root, 'secret.txt'), path.join(report, 'assets', 'link.txt'));
    await fs.symlink(root, path.join(report, 'assets', 'up'), 'dir');
    server = await startServer({ folder: report, port: 0 });
  });

  after(async () => {
    await server.close();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('binds to 127.0.0.1 only and serves the report', async () => {
    assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+\/index\.html$/);
    const page = await get(server.port, '/index.html');
    assert.equal(page.status, 200);
    assert.match(page.type, /^text\/html/);
    const sw = await get(server.port, '/trace-viewer/sw.bundle.js');
    assert.equal(sw.status, 200);
    assert.match(sw.type, /^text\/javascript/);
    assert.equal((await get(server.port, '/assets/attachments/trace.zip')).type, 'application/zip');
    assert.equal((await get(server.port, '/trace-viewer/index.html?trace=..%2Fassets%2Fattachments%2Ftrace.zip')).body, 'viewer');
    const home = await get(server.port, '/');
    assert.equal(home.status, 302);
    assert.equal(home.location, '/index.html');
    assert.equal((await get(server.port, '/trace-viewer')).status, 301);
    assert.equal((await get(server.port, '/trace-viewer/')).body, 'viewer');
    const doubled = await get(server.port, '//trace-viewer');
    assert.equal(doubled.status, 301);
    assert.equal(doubled.location, '/trace-viewer/');
    const reachable = await canConnect(firstExternalAddress(), server.port);
    assert.equal(reachable, false);
  });

  it('blocks traversal, encoded dots, backslashes and symbolic links out of the folder', async () => {
    for (const bad of [
      '/../secret.txt', '/%2e%2e/secret.txt', '/%2E%2E%2Fsecret.txt', '/assets/%2e%2e/%2e%2e/secret.txt', '/..%5csecret.txt',
      '/assets%5c..%5c..%5csecret.txt', '/assets/link.txt', '/assets/up/secret.txt', '/missing.html', '/a%00b',
    ]) {
      const response = await get(server.port, bad);
      assert.equal(response.status, 404, bad);
      assert.equal(response.body.includes('outside'), false, bad);
    }
  });

  it('refuses other hosts and methods', async () => {
    assert.equal((await get(server.port, '/index.html', { Host: `evil.example:${server.port}` })).status, 403);
    assert.equal((await get(server.port, '/index.html', {}, 'POST')).status, 405);
    assert.equal((await get(server.port, '/index.html', { Host: `localhost:${server.port}` })).status, 200);
  });

  it('takes a free port when the one asked for is busy', async () => {
    const lines: string[] = [];
    const second = await startServer({ folder: report, port: server.port, log: (line) => lines.push(line) });
    try {
      assert.notEqual(second.port, server.port);
      assert.match(lines[0], /busy/);
      assert.equal((await get(second.port, '/index.html')).status, 200);
    } finally {
      await second.close();
    }
  });

  it('refuses folders without a Reborn report', async () => {
    await assert.rejects(startServer({ folder: root, port: 0 }), /does not hold a Reborn report/);
    await assert.rejects(startServer({ folder: path.join(root, 'nope'), port: 0 }), /was not found/);
  });
});

function get(port: number, target: string, headers: Record<string, string> = {}, method = 'GET'): Promise<{ status: number; type: string; body: string; location: string }> {
  return new Promise((resolve, reject) => {
    // Raw paths: http.request would not normalize them, the same as a hostile client.
    const request = http.request({ host: '127.0.0.1', port, path: target, method, headers: { Host: `127.0.0.1:${port}`, ...headers } }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({
        status: response.statusCode || 0,
        type: String(response.headers['content-type'] || ''),
        body,
        location: String(response.headers.location || ''),
      }));
    });
    request.on('error', reject);
    request.end();
  });
}

function firstExternalAddress(): string {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list || []) {
      if (item.family === 'IPv4' && !item.internal) return item.address;
    }
  }
  return '';
}

function canConnect(host: string, port: number): Promise<boolean> {
  if (!host) return Promise.resolve(false);
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    socket.setTimeout(1000);
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
    socket.once('timeout', () => { socket.destroy(); resolve(false); });
  });
}
