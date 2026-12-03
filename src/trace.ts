import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

export const TRACE_VIEWER_DIR = 'trace-viewer';

const VIEWER_FILES = ['index.html', 'sw.bundle.js'];

// Finds Playwright's Trace Viewer in the playwright-core the project already
// installed. Nothing is bundled with this package.
export async function findTraceViewer(searchPaths: string[]): Promise<string> {
  const require = createRequire(__filename);
  let manifest: string;
  try {
    manifest = require.resolve('playwright-core/package.json', { paths: searchPaths });
  } catch {
    return '';
  }
  const dir = path.join(path.dirname(manifest), 'lib', 'vite', 'traceViewer');
  try {
    for (const file of VIEWER_FILES) {
      if (!(await fs.stat(path.join(dir, file))).isFile()) return '';
    }
    return await fs.realpath(dir);
  } catch {
    return '';
  }
}

let warned = false;

export function warnTraceViewerOnce(message: string, write: (text: string) => void = (text) => process.stderr.write(text)): void {
  if (warned) return;
  warned = true;
  write(`\nReborn: ${message}\n`);
}

export function resetTraceViewerWarning(): void {
  warned = false;
}

// Copies the viewer beside the report. Returns '' on success, or why it could
// not, so the report can fall back to download links.
export async function copyTraceViewer(outputDir: string, searchPaths: string[]): Promise<string> {
  const source = await findTraceViewer(searchPaths);
  if (!source) {
    return 'traceViewer is set to "local" but Playwright\'s Trace Viewer was not found in playwright-core. Traces stay as download links.';
  }
  try {
    await fs.cp(source, path.join(outputDir, TRACE_VIEWER_DIR), { recursive: true, dereference: true });
    return '';
  } catch (error) {
    await fs.rm(path.join(outputDir, TRACE_VIEWER_DIR), { recursive: true, force: true }).catch(() => undefined);
    const reason = error instanceof Error ? error.message : String(error);
    return `Could not copy Playwright's Trace Viewer (${reason}). Traces stay as download links.`;
  }
}
