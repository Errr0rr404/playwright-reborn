import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { readReportData } from './history';
import type { ReportAttachment } from './model';
import { parseOptions, traceViewerOf } from './options';
import { writeReport } from './render';
import { buildReport, type BuildInput } from './serialize';
import { findTraceViewer, resetTraceViewerWarning, warnTraceViewerOnce } from './trace';

type Action = { href: string; message: string; command?: string } | null;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const page = require(path.join(__dirname, 'ui', 'trace.js')) as {
  traceAction: (config: unknown, href: string, pageUrl: string, windows?: boolean) => Action;
  reportFolder: (pageUrl: string, windows?: boolean) => string;
  SERVE: string;
};

const ui = path.join(__dirname, 'ui');
const TRACE = 'assets/attachments/one/000-trace.zip';

describe('traceViewer option', () => {
  it('is off by default and adds nothing to the parsed options', () => {
    assert.equal('traceViewer' in parseOptions(), false);
    assert.equal('traceViewer' in parseOptions({ traceViewer: false }), false);
  });

  it('accepts the string and object forms', () => {
    assert.deepEqual(parseOptions({ traceViewer: 'local' }).traceViewer, { mode: 'local' });
    assert.deepEqual(parseOptions({ traceViewer: 'hosted' }).traceViewer, { mode: 'hosted', viewer: 'https://trace.playwright.dev/' });
    assert.deepEqual(traceViewerOf({ mode: 'local' }), { mode: 'local' });
    assert.deepEqual(traceViewerOf({ mode: 'hosted', baseUrl: 'https://traces.example.com/viewer/' }), { mode: 'hosted', viewer: 'https://traces.example.com/viewer/' });
  });

  it('rejects anything else', () => {
    for (const bad of [true, 'on', '', null, [], { mode: 'remote' }, { mode: 'local', extra: 1 }, 1]) {
      assert.throws(() => parseOptions({ traceViewer: bad as never }), /traceViewer/, JSON.stringify(bad));
    }
    assert.throws(() => traceViewerOf({ mode: 'local', baseUrl: 'https://x.example/' }), /only for mode "hosted"/);
    for (const baseUrl of ['javascript:alert(1)', 'file:///tmp/viewer', 'not a url', 'https://x.example/?a=1', 'https://x.example/#a', 'https://user:pw@x.example/', '']) {
      assert.throws(() => traceViewerOf({ mode: 'hosted', baseUrl }), /baseUrl/, baseUrl);
    }
  });
});

describe('Open trace links', () => {
  it('local mode opens the copied viewer with a path relative to it', () => {
    const action = page.traceAction({ mode: 'local' }, TRACE, 'http://127.0.0.1:9330/index.html');
    assert.deepEqual(action, { href: `trace-viewer/index.html?trace=${encodeURIComponent(`../${TRACE}`)}`, message: '' });
    // An archived run resolves the same relative link inside its own folder.
    const archived = page.traceAction({ mode: 'local' }, TRACE, 'http://127.0.0.1:9330/history/2026-10-01T15-00-00-000Z/index.html');
    assert.equal(new URL(action!.href, 'http://127.0.0.1:9330/history/2026-10-01T15-00-00-000Z/index.html').pathname, '/history/2026-10-01T15-00-00-000Z/trace-viewer/index.html');
    assert.equal(archived!.href, action!.href);
    const viewerPage = new URL(archived!.href, 'http://127.0.0.1:9330/history/run/index.html');
    assert.equal(new URL(viewerPage.searchParams.get('trace')!, viewerPage).pathname, `/history/run/${TRACE}`);
  });

  it('local mode explains how to serve the report when opened from disk', () => {
    const action = page.traceAction({ mode: 'local' }, TRACE, 'file:///Users/ada/my%20repo/reborn-report/index.html');
    assert.equal(action!.message, 'Run npx playwright-reborn serve to view traces.');
    assert.equal(action!.command, 'npx playwright-reborn serve "/Users/ada/my repo/reborn-report"');
    const windows = page.traceAction({ mode: 'local' }, TRACE, 'file:///C:/work/reborn-report/index.html', true);
    assert.equal(windows!.command, 'npx playwright-reborn serve "C:\\work\\reborn-report"');
    assert.equal(page.reportFolder('file:///D:/a/b/qa.html'), 'D:\\a\\b');
  });

  it('hosted mode passes an absolute trace address to the viewer', () => {
    const config = { mode: 'hosted', viewer: 'https://trace.playwright.dev/' };
    const action = page.traceAction(config, TRACE, 'https://ci.example.com/job/7/reborn/index.html');
    assert.equal(action!.message, '');
    const url = new URL(action!.href);
    assert.equal(url.origin, 'https://trace.playwright.dev');
    assert.equal(url.searchParams.get('trace'), `https://ci.example.com/job/7/reborn/${TRACE}`);
    const fromDisk = page.traceAction(config, TRACE, 'file:///tmp/reborn/index.html');
    assert.match(fromDisk!.message, /over http/);
  });

  it('makes no link for unsafe or unknown input', () => {
    assert.equal(page.traceAction({ mode: 'local' }, 'assets/attachments/../../secret.zip', 'http://127.0.0.1/index.html'), null);
    assert.equal(page.traceAction({ mode: 'local' }, 'https://evil.example/t.zip', 'http://127.0.0.1/index.html'), null);
    assert.equal(page.traceAction({ mode: 'local' }, 'assets\\attachments\\t.zip', 'http://127.0.0.1/index.html'), null);
    assert.equal(page.traceAction({ mode: 'hosted', viewer: 'javascript:alert(1)' }, TRACE, 'http://127.0.0.1/index.html'), null);
    assert.equal(page.traceAction(undefined, TRACE, 'http://127.0.0.1/index.html'), null);
  });
});

describe('writeReport with traceViewer', () => {
  it('leaves the report exactly as before when the option is off', async () => {
    await withTemp(async (root) => {
      const plain = path.join(root, 'plain');
      const off = path.join(root, 'off');
      await writeReport(plain, traced(), traceFiles(root), ui, { inline: true, reportFileName: 'index.html' });
      await writeReport(off, traced(), traceFiles(root), ui, { inline: true, reportFileName: 'index.html', searchPaths: [process.cwd()] });
      assert.equal(await fs.readFile(path.join(off, 'index.html'), 'utf8'), await fs.readFile(path.join(plain, 'index.html'), 'utf8'));
      const html = await fs.readFile(path.join(off, 'index.html'), 'utf8');
      assert.equal(html.includes('trace-open'), false);
      assert.equal('traceViewer' in (readReportData(html) || {}), false);
      assert.deepEqual((await fs.readdir(off)).sort(), ['assets', 'index.html']);
    });
  });

  it('local mode copies the viewer beside one HTML file and keeps it with archived runs', async () => {
    await withTemp(async (root) => {
      const output = path.join(root, 'report');
      const options = { inline: true, reportFileName: 'index.html', history: 3, traceViewer: { mode: 'local' as const }, searchPaths: [process.cwd()] };
      await writeReport(output, traced(), traceFiles(root), ui, options);
      const html = await fs.readFile(path.join(output, 'index.html'), 'utf8');
      assert.deepEqual(readReportData(html)?.traceViewer, { mode: 'local' });
      assert.ok(html.includes('trace-open'));
      assert.equal(html.includes('assets/trace.js'), false);
      assert.deepEqual((await fs.readdir(output)).sort(), ['assets', 'index.html', 'trace-viewer']);
      await fs.access(path.join(output, 'trace-viewer', 'index.html'));
      await fs.access(path.join(output, 'trace-viewer', 'sw.bundle.js'));
      await fs.access(path.join(output, TRACE));

      await writeReport(output, traced(), traceFiles(root), ui, options);
      const [run] = await fs.readdir(path.join(output, 'history'));
      await fs.access(path.join(output, 'history', run, 'trace-viewer', 'index.html'));
      await fs.access(path.join(output, 'history', run, TRACE));
      const archived = readReportData(await fs.readFile(path.join(output, 'history', run, 'index.html'), 'utf8'));
      assert.deepEqual(archived?.traceViewer, { mode: 'local' });
    });
  });

  it('hosted mode copies nothing but the page script when not inline', async () => {
    await withTemp(async (root) => {
      const output = path.join(root, 'report');
      await writeReport(output, traced(), traceFiles(root), ui, { inline: false, reportFileName: 'index.html', traceViewer: { mode: 'hosted', viewer: 'https://trace.playwright.dev/' } });
      const html = await fs.readFile(path.join(output, 'index.html'), 'utf8');
      assert.ok(html.includes('<script src="assets/trace.js"></script>'));
      await fs.access(path.join(output, 'assets', 'trace.js'));
      assert.deepEqual((await fs.readdir(output)).sort(), ['assets', 'index.html']);
    });
  });

  it('falls back to download links when playwright-core is not installed', async () => {
    await withTemp(async (root) => {
      const empty = path.join(root, 'no-playwright');
      await fs.mkdir(empty);
      assert.equal(await findTraceViewer([empty]), '');
      const writes: string[] = [];
      const write = process.stderr.write;
      resetTraceViewerWarning();
      process.stderr.write = ((text: string) => { writes.push(String(text)); return true; }) as typeof process.stderr.write;
      try {
        const output = path.join(root, 'report');
        const report = traced();
        await writeReport(output, report, traceFiles(root), ui, { inline: true, reportFileName: 'index.html', traceViewer: { mode: 'local' }, searchPaths: [empty] });
        const second = traced();
        await writeReport(output, second, traceFiles(root), ui, { inline: true, reportFileName: 'index.html', traceViewer: { mode: 'local' }, searchPaths: [empty] });
        const html = await fs.readFile(path.join(output, 'index.html'), 'utf8');
        assert.equal('traceViewer' in (readReportData(html) || {}), false);
        assert.equal(html.includes('trace-open'), false);
        assert.deepEqual((await fs.readdir(output)).sort(), ['assets', 'index.html']);
        assert.match(String(report.warnings[0]), /Trace Viewer was not found/);
        assert.equal(writes.filter((text) => text.includes('Trace Viewer')).length, 1);
      } finally {
        process.stderr.write = write;
        resetTraceViewerWarning();
      }
    });
  });

  it('warns only once per process', () => {
    resetTraceViewerWarning();
    const lines: string[] = [];
    warnTraceViewerOnce('one', (text) => lines.push(text));
    warnTraceViewerOnce('two', (text) => lines.push(text));
    assert.equal(lines.length, 1);
    resetTraceViewerWarning();
  });
});

async function withTemp(body: (root: string) => Promise<void>): Promise<void> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'reborn-trace-'));
  try {
    await body(root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

function traced() {
  const { report } = buildReport(input());
  const attachment: ReportAttachment = { name: 'trace', path: TRACE, kind: 'trace', contentType: 'application/zip' };
  report.tests[0].attempts[0].attachments = [attachment];
  return report;
}

function traceFiles(root: string) {
  return [{ name: 'trace', target: TRACE, body: Buffer.from(`zip from ${path.basename(root)}`), contentType: 'application/zip' }];
}

function input(): BuildInput {
  const startTime = new Date('2026-10-01T15:00:00Z');
  return {
    tests: [{ id: 'one', title: 'one', parent: { title: 'test', type: 'file' },
      location: { file: '/repo/test.ts', line: 1, column: 1 }, tags: [], annotations: [], outcome: () => 'expected',
      results: [{ retry: 0, status: 'passed', duration: 10, startTime, workerIndex: 0 }] }],
    rootDir: '/repo', playwrightVersion: '1.63.0', projectName: 'Example', projects: [], workers: 1,
    shard: null, status: 'passed', startTime, duration: 10, generatedAt: startTime.toISOString(), errors: [],
  };
}
