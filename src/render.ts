import fs from 'node:fs/promises';
import path from 'node:path';
import { baseType, embedJson } from './format';
import type { PendingFile, Report, ReportAttachment } from './model';
import { archivePrevious, nextHistory, readPrevious } from './history';
import { prepareOutput } from './paths';
import type { TraceViewerConfig } from './options';
import { copyTraceViewer, warnTraceViewerOnce } from './trace';

export type WriteOutput = {
  inline: boolean;
  // With inline, also embed videos up to the caps below. Defaults to true.
  inlineVideos?: boolean;
  reportFileName: string;
  history?: number;
  traceViewer?: TraceViewerConfig;
  // Where to look for playwright-core when traceViewer is "local".
  searchPaths?: string[];
};

export function embedFontUrls(css: string, dataUri: (file: string) => string): string {
  return css.replace(/url\("fonts\/([^"]+)"\)/g, (_match, file: string) => `url("${dataUri(file)}")`);
}

function escapeStyle(css: string): string {
  return css.replace(/<\/style/gi, '<\\/style');
}

function escapeScript(source: string): string {
  return source.replace(/<\/script/gi, '<\\/script');
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] as string);
}

// The script adds the run summary once the page loads.
export function pageTitle(report: Pick<Report, 'brandName' | 'company'>): string {
  const names = [report.brandName, report.company].map((name) => (name || '').trim()).filter(Boolean);
  return [...new Set(names)].join(' · ') || 'Report';
}

// `traceJs` is the trace viewer add-on. It is left out entirely when the
// option is off, so those reports stay byte for byte what they were.
export function renderHtml(json: string, assets?: { css: string; js: string; traceJs?: string }, title = 'Report', traceScript = false): string {
  const style = assets
    ? `<style>${escapeStyle(assets.css)}</style>`
    : '<link rel="stylesheet" href="assets/report.css">';
  let script = assets
    ? `<script>${escapeScript(assets.js)}</script>`
    : '<script src="assets/report.js"></script>';
  if (traceScript) {
    script += assets && assets.traceJs !== undefined
      ? `\n<script>${escapeScript(assets.traceJs)}</script>`
      : '\n<script src="assets/trace.js"></script>';
  }
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
${style}
</head>
<body>
<div class="light"></div>
<a class="skip" href="#tests">Skip to tests</a>
<main class="page" id="app"></main>
<noscript><p style="padding:24px">Enable JavaScript to view this report.</p></noscript>
<script id="reborn-data" type="application/json">${json}</script>
${script}
</body>
</html>
`;
}

function removeAttachment(report: Report, target: string): void {
  for (const test of report.tests) {
    for (const attempt of test.attempts) {
      attempt.attachments = attempt.attachments.filter((attachment) => attachment.path !== target);
    }
  }
}

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
// Embedded videos make the HTML file bigger by a third more than the video, so
// only short clips go inside it. Larger ones stay as files beside the report.
export const MAX_INLINE_VIDEO_BYTES = 8 * 1024 * 1024;
export const MAX_INLINE_VIDEO_TOTAL = 40 * 1024 * 1024;
const VIDEO_TYPES = new Set(['video/webm', 'video/mp4', 'video/ogg']);

async function sourceSize(file: PendingFile): Promise<number | null> {
  if (file.body) return file.body.length;
  if (!file.sourcePath) return null;
  try {
    return (await fs.stat(file.sourcePath)).size;
  } catch {
    return null;
  }
}

function videoTypeOf(file: PendingFile): string {
  const type = baseType(file.contentType || '');
  if (VIDEO_TYPES.has(type)) return type;
  if (/\.webm$/i.test(file.target)) return 'video/webm';
  if (/\.(mp4|m4v)$/i.test(file.target)) return 'video/mp4';
  return type;
}

function markMissing(attachments: ReportAttachment[]): void {
  for (const attachment of attachments) {
    attachment.missing = true;
    attachment.path = '';
  }
}

async function tooLarge(file: PendingFile): Promise<boolean> {
  if (file.body && file.body.length > MAX_ATTACHMENT_BYTES) return true;
  if (!file.sourcePath) return false;
  try {
    const stat = await fs.stat(file.sourcePath);
    return stat.size > MAX_ATTACHMENT_BYTES;
  } catch {
    return false;
  }
}

function markOmitted(attachments: ReportAttachment[]): void {
  for (const attachment of attachments) {
    attachment.omitted = true;
    attachment.path = '';
  }
}

async function writePending(outputDir: string, file: PendingFile): Promise<void> {
  const destination = path.join(outputDir, ...file.target.split('/'));
  await fs.mkdir(path.dirname(destination), { recursive: true });
  if (file.sourcePath) {
    await fs.copyFile(file.sourcePath, destination);
    return;
  }
  if (file.body) {
    await fs.writeFile(destination, file.body);
    return;
  }
  throw new Error('Attachment had no file and no body.');
}

async function fileBody(file: PendingFile): Promise<Buffer> {
  if (file.body) return file.body;
  if (file.sourcePath) return fs.readFile(file.sourcePath);
  throw new Error('Attachment had no file and no body.');
}

function replacePath(attachments: ReportAttachment[], next: string): void {
  for (const attachment of attachments) attachment.path = next;
}

function isImage(file: PendingFile): boolean {
  return (file.contentType || '').toLowerCase().startsWith('image/');
}

async function inlineDocument(uiDir: string, withTrace: boolean): Promise<{ css: string; js: string; traceJs?: string }> {
  const css = await fs.readFile(path.join(uiDir, 'report.css'), 'utf8');
  const js = await fs.readFile(path.join(uiDir, 'report.js'), 'utf8');
  const document: { css: string; js: string; traceJs?: string } = { css: await replaceFontFiles(css, path.join(uiDir, 'fonts')), js };
  if (withTrace) document.traceJs = await fs.readFile(path.join(uiDir, 'trace.js'), 'utf8');
  return document;
}

// Turns the option into what the page gets, or nothing when the viewer cannot
// be used. A missing viewer never fails the run: traces stay downloads.
async function prepareTraceViewer(outputDir: string, report: Report, uiDir: string, output: WriteOutput): Promise<boolean> {
  const config = output.traceViewer;
  if (!config) return false;
  try {
    await fs.access(path.join(uiDir, 'trace.js'));
    if (config.mode === 'local') {
      const problem = await copyTraceViewer(outputDir, output.searchPaths || [process.cwd()]);
      if (problem) {
        warnTraceViewerOnce(problem);
        report.warnings.push(problem);
        return false;
      }
    }
    if (!output.inline) await fs.copyFile(path.join(uiDir, 'trace.js'), path.join(outputDir, 'assets', 'trace.js'));
  } catch (error) {
    const problem = `Could not add the trace viewer (${error instanceof Error ? error.message : String(error)}). Traces stay as download links.`;
    warnTraceViewerOnce(problem);
    report.warnings.push(problem);
    return false;
  }
  report.traceViewer = config.mode === 'local' ? { mode: 'local' } : { mode: 'hosted', viewer: config.viewer };
  return true;
}

async function replaceFontFiles(css: string, fontDir: string): Promise<string> {
  const names = new Set<string>();
  for (const match of css.matchAll(/url\("fonts\/([^"]+)"\)/g)) names.add(match[1]);
  const uris = new Map<string, string>();
  for (const name of names) {
    const body = await fs.readFile(path.join(fontDir, name));
    uris.set(name, `data:font/woff2;base64,${body.toString('base64')}`);
  }
  return embedFontUrls(css, (file) => uris.get(file) || `fonts/${file}`);
}

async function writeReportContents(
  outputDir: string,
  report: Report,
  files: PendingFile[],
  uiDir: string,
  output: WriteOutput = { inline: true, reportFileName: 'index.html' },
): Promise<string> {
  const stylesheet = path.join(uiDir, 'report.css');
  const script = path.join(uiDir, 'report.js');
  try {
    await fs.access(stylesheet);
    await fs.access(script);
  } catch {
    throw new Error('Reborn UI assets are missing. Build the package before running tests.');
  }

  const assets = path.join(outputDir, 'assets');
  await fs.mkdir(path.join(assets, 'attachments'), { recursive: true });
  await fs.mkdir(path.join(assets, 'fonts'), { recursive: true });
  for (const license of ['Geist-OFL.txt', 'JetBrainsMono-OFL.txt']) {
    await fs.copyFile(path.join(uiDir, 'fonts', license), path.join(assets, 'fonts', license));
  }
  if (!output.inline) {
    await fs.copyFile(stylesheet, path.join(assets, 'report.css'));
    await fs.copyFile(script, path.join(assets, 'report.js'));
    await fs.cp(path.join(uiDir, 'fonts'), path.join(assets, 'fonts'), { recursive: true });
  }

  const attachmentIndex = new Map<string, ReportAttachment[]>();
  for (const test of report.tests) {
    for (const attempt of test.attempts) {
      for (const attachment of attempt.attachments) {
        const entries = attachmentIndex.get(attachment.path) || [];
        entries.push(attachment);
        attachmentIndex.set(attachment.path, entries);
      }
    }
  }
  let inlinedVideoBytes = 0;
  for (const file of files) {
    const attachments = attachmentIndex.get(file.target) || [];
    const isVideo = attachments.some((attachment) => attachment.kind === 'video');
    const size = await sourceSize(file);
    if (isVideo && size === null) {
      // Keep the row so the page can say the video is gone, rather than
      // dropping it without a trace.
      markMissing(attachments);
      report.warnings.push(`Could not find the video for ${file.name}; it was missing when the report was written.`);
      continue;
    }
    if (await tooLarge(file)) {
      markOmitted(attachments);
      report.warnings.push(`Did not copy ${file.name} because it is larger than 25MB.`);
      continue;
    }
    try {
      const videoType = videoTypeOf(file);
      if (output.inline && output.inlineVideos !== false && isVideo && VIDEO_TYPES.has(videoType) && size !== null
        && size <= MAX_INLINE_VIDEO_BYTES && inlinedVideoBytes + size <= MAX_INLINE_VIDEO_TOTAL) {
        const body = await fileBody(file);
        inlinedVideoBytes += body.length;
        replacePath(attachments, `data:${videoType};base64,${body.toString('base64')}`);
        continue;
      }
      if (output.inline && isImage(file)) {
        const body = await fileBody(file);
        const type = baseType(file.contentType || 'image/png');
        replacePath(attachments, `data:${type};base64,${body.toString('base64')}`);
        continue;
      }
      await writePending(outputDir, file);
    } catch {
      report.warnings.push(`Could not save attachment ${file.name}.`);
      removeAttachment(report, file.target);
    }
  }

  const withTrace = await prepareTraceViewer(outputDir, report, uiDir, output);
  const indexPath = path.join(outputDir, output.reportFileName);
  const json = embedJson(report);
  if (!output.inline) {
    await fs.writeFile(indexPath, renderHtml(json, undefined, pageTitle(report), withTrace), 'utf8');
    return indexPath;
  }
  const documentAssets = await inlineDocument(uiDir, withTrace);
  await fs.writeFile(indexPath, renderHtml(json, documentAssets, pageTitle(report), withTrace), 'utf8');
  return indexPath;
}

export async function writeReport(
  outputDir: string,
  report: Report,
  files: PendingFile[],
  uiDir: string,
  output: WriteOutput = { inline: true, reportFileName: 'index.html' },
): Promise<string> {
  if (!/^[A-Za-z0-9._-]+\.html$/.test(output.reportFileName)) {
    throw new Error('Reborn reportFileName must be a single .html file name.');
  }
  // Build before replacing the old report: attachments may live inside it, and
  // missing assets should leave the last successful report available.
  await fs.mkdir(path.dirname(outputDir), { recursive: true });
  const staging = await fs.mkdtemp(path.join(path.dirname(outputDir), '.reborn-staging-'));
  try {
    const keep = output.history || 0;
    if (keep > 0) report.history = nextHistory(await readPrevious(outputDir), keep, output.reportFileName);
    await writeReportContents(staging, report, files, uiDir, output);
    if (report.history) await archivePrevious(outputDir, staging, report.history);
    await prepareOutput(outputDir);
    await fs.rmdir(outputDir);
    await fs.rename(staging, outputDir);
    return path.join(outputDir, output.reportFileName);
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}
