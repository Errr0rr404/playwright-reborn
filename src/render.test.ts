import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildReport, type BuildInput } from './serialize';
import type { ReportAttachment } from './model';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { embedFontUrls, MAX_INLINE_VIDEO_BYTES, pageTitle, renderHtml, writeReport } from './render';
import { readReportData } from './history';

describe('embedFontUrls', () => {
  it('turns font files into data URIs', () => {
    const css = embedFontUrls('@font-face { src: url("fonts/geist.woff2"); }', () => 'data:font/woff2;base64,QQ');
    assert.equal(css.includes('fonts/geist.woff2'), false);
    assert.equal(css.includes('data:font/woff2;base64,QQ'), true);
  });
});

describe('renderHtml', () => {
  it('inlines the stylesheet and the page script', () => {
    const html = renderHtml('{}', { css: 'body{}', js: 'var ready = true;' });
    assert.equal(html.includes('assets/report.css'), false);
    assert.equal(html.includes('<style>body{}</style>'), true);
    assert.equal(html.includes('<script>var ready = true;</script>'), true);
  });

  it('escapes the page title', () => {
    const title = pageTitle({ brandName: 'Acme <Labs>', company: 'Example & "QA"' });
    assert.equal(title, 'Acme <Labs> · Example & "QA"');
    assert.ok(renderHtml('{}', undefined, title).includes('<title>Acme &lt;Labs&gt; · Example &amp; &quot;QA&quot;</title>'));
    assert.equal(pageTitle({ brandName: 'Acme', company: 'Acme' }), 'Acme');
  });
});

describe('writeReport', () => {
  it('writes custom filenames repeatedly, preserves attachment sources, and reports missing and oversized files', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'reborn-render-'));
    try {
      const ui = path.join(__dirname, 'ui');
      const output = path.join(root, 'custom');
      const initial = buildReport(input()).report;
      await writeReport(output, initial, [], ui, { inline: true, reportFileName: 'qa.html' });
      const source = path.join(output, 'source.txt');
      await fs.writeFile(source, 'keep this attachment');
      const attachments: ReportAttachment[] = [
        { name: 'note', path: 'assets/attachments/note.txt', kind: 'file', contentType: 'text/plain' },
        { name: 'shot', path: 'assets/attachments/shot.png', kind: 'image', contentType: 'image/png; charset=binary' },
        { name: 'missing', path: 'assets/attachments/missing.txt', kind: 'file', contentType: 'text/plain' },
        { name: 'large', path: 'assets/attachments/large.bin', kind: 'file', contentType: 'application/octet-stream' },
      ];
      const { report } = buildReport(input());
      report.tests[0].attempts[0].attachments = attachments;
      await writeReport(output, report, [
        { name: 'note', target: attachments[0].path, sourcePath: source },
        { name: 'shot', target: attachments[1].path, body: Buffer.from('png'), contentType: attachments[1].contentType },
        { name: 'missing', target: attachments[2].path, sourcePath: path.join(root, 'missing') },
        { name: 'large', target: attachments[3].path, body: Buffer.alloc(25 * 1024 * 1024 + 1) },
      ], ui, { inline: true, reportFileName: 'qa.html' });
      assert.equal(await fs.readFile(path.join(output, 'assets/attachments/note.txt'), 'utf8'), 'keep this attachment');
      assert.equal(report.tests[0].attempts[0].attachments[1].path, 'data:image/png;base64,cG5n');
      assert.equal(report.tests[0].attempts[0].attachments.length, 3);
      assert.equal(report.tests[0].attempts[0].attachments[2].omitted, true);
      assert.equal(report.warnings.length, 2);
      assert.ok((await fs.readFile(path.join(output, 'qa.html'), 'utf8')).includes('data:font/woff2;base64,'));
      assert.ok(await fs.readFile(path.join(output, 'assets/fonts/Geist-OFL.txt'), 'utf8'));
      await writeReport(output, buildReport(input()).report, [], ui, { inline: false, reportFileName: 'renamed.html' });
      assert.ok((await fs.readFile(path.join(output, 'renamed.html'), 'utf8')).includes('assets/report.css'));
      assert.ok(await fs.readFile(path.join(output, 'assets/fonts/geist-latin-400-normal.woff2')));
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it('embeds small videos in inline reports, copies large ones, and marks missing ones', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'reborn-video-'));
    try {
      const ui = path.join(__dirname, 'ui');
      const output = path.join(root, 'report');
      const small = path.join(root, 'small.webm');
      const large = path.join(root, 'large.webm');
      await fs.writeFile(small, 'webm');
      await fs.writeFile(large, Buffer.alloc(MAX_INLINE_VIDEO_BYTES + 1));
      const videos = (): ReportAttachment[] => [
        { name: 'video', path: 'assets/attachments/000-video.webm', kind: 'video', contentType: 'video/webm' },
        { name: 'video', path: 'assets/attachments/001-video.webm', kind: 'video', contentType: 'video/webm' },
        { name: 'video', path: 'assets/attachments/002-video.webm', kind: 'video', contentType: 'video/webm' },
      ];
      const pending = (list: ReportAttachment[]) => [
        { name: 'video', target: list[0].path, sourcePath: small },
        { name: 'video', target: list[1].path, sourcePath: large },
        { name: 'video', target: list[2].path, sourcePath: path.join(root, 'gone.webm') },
      ];
      const inline = buildReport(input()).report;
      const list = inline.tests[0].attempts[0].attachments = videos();
      await writeReport(output, inline, pending(list), ui, { inline: true, reportFileName: 'index.html' });
      assert.equal(list[0].path, 'data:video/webm;base64,d2VibQ==');
      assert.equal(list[1].path, 'assets/attachments/001-video.webm');
      assert.ok(await fs.stat(path.join(output, list[1].path)));
      assert.equal(list[2].missing, true);
      assert.equal(list[2].path, '');
      assert.equal(inline.warnings.length, 1);
      assert.match(inline.warnings[0], /missing/);

      const linked = buildReport(input()).report;
      const files = linked.tests[0].attempts[0].attachments = videos();
      await writeReport(output, linked, pending(files), ui, { inline: true, inlineVideos: false, reportFileName: 'index.html' });
      assert.equal(files[0].path, 'assets/attachments/000-video.webm');
      assert.equal(await fs.readFile(path.join(output, files[0].path), 'utf8'), 'webm');
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it('keeps earlier runs in history/ and links archived pages back to the newest', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'reborn-history-'));
    try {
      const output = path.join(root, 'report');
      const ui = path.join(__dirname, 'ui');
      const run = async (minute: number) => {
        const { report } = buildReport({ ...input(), generatedAt: `2026-10-01T15:0${minute}:00.000Z` });
        await writeReport(output, report, [], ui, { inline: false, reportFileName: 'index.html', history: 2 });
        return readReportData(await fs.readFile(path.join(output, 'index.html'), 'utf8')) as { history: { runs: { href: string }[] } };
      };
      assert.deepEqual((await run(1)).history.runs, []);
      assert.equal((await run(2)).history.runs.length, 1);
      await run(3);
      const latest = await run(4);
      const hrefs = latest.history.runs.map((item) => item.href);
      assert.deepEqual(hrefs, ['history/2026-10-01T15-03-00-000Z/index.html', 'history/2026-10-01T15-02-00-000Z/index.html']);
      assert.deepEqual((await fs.readdir(path.join(output, 'history'))).sort(), ['2026-10-01T15-02-00-000Z', '2026-10-01T15-03-00-000Z']);
      const archived = readReportData(await fs.readFile(path.join(output, hrefs[0]), 'utf8')) as { history: unknown };
      assert.deepEqual(archived.history, { base: '../../', latest: 'index.html', archived: true, runs: [] });
      assert.ok(await fs.readFile(path.join(output, 'history/2026-10-01T15-03-00-000Z/assets/report.js')));
      await writeReport(output, buildReport(input()).report, [], ui);
      assert.equal(await fs.stat(path.join(output, 'history')).catch(() => null), null);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it('leaves the previous report intact when UI assets are missing', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'reborn-assets-'));
    try {
      const output = path.join(root, 'report');
      const ui = path.join(__dirname, 'ui');
      await writeReport(output, buildReport(input()).report, [], ui);
      const before = await fs.readFile(path.join(output, 'index.html'), 'utf8');
      await assert.rejects(writeReport(output, buildReport(input()).report, [], path.join(root, 'no-ui')), /assets are missing/);
      assert.equal(await fs.readFile(path.join(output, 'index.html'), 'utf8'), before);
      assert.deepEqual(await fs.readdir(root), ['report']);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
});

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
