import path from 'node:path';
import { createHash } from 'node:crypto';
import type { TestError } from '@playwright/test/reporter';
import {
  attachmentKind,
  capText,
  extensionFor,
  joinChunks,
  parseShotName,
  safeFileName,
  stripAnsi,
} from './format';
import type { Accent, Attempt, ChartStyle, InfoRow, PendingFile, Report, ReportAttachment, ReportError, RunStatus, ShotMode, Step, StepDetail } from './model';
import { relativePosix } from './paths';
import { countTests, displayStatus, isExpectedFailure, outcomeWord, summaryLine } from './status';

export type SourceSuite = {
  title: string;
  type: 'root' | 'project' | 'file' | 'describe';
  parent?: SourceSuite;
  location?: { file: string; line: number; column: number };
};

export type SourceStep = {
  title: string;
  subtitle?: string;
  category: string;
  duration: number;
  error?: TestError;
  location?: { file: string; line: number; column: number };
  attachments?: SourceAttachment[];
  steps?: SourceStep[];
};

export type SourceAttachment = {
  name: string;
  contentType: string;
  path?: string;
  body?: Buffer;
};

export type SourceResult = {
  retry: number;
  status: Attempt['status'];
  duration: number;
  startTime: Date;
  workerIndex: number;
  error?: TestError;
  errors?: TestError[];
  stdout?: Array<string | Buffer>;
  stderr?: Array<string | Buffer>;
  steps?: SourceStep[];
  attachments?: SourceAttachment[];
};

export type SourceTest = {
  id: string;
  title: string;
  location: { file: string; line: number; column: number };
  parent: SourceSuite;
  annotations: { type: string; description?: string }[];
  tags: string[];
  outcome(): 'skipped' | 'expected' | 'unexpected' | 'flaky';
  expectedStatus?: Attempt['status'];
  results: SourceResult[];
};

export type BuildInput = {
  tests: SourceTest[];
  rootDir: string;
  playwrightVersion: string;
  projectName: string;
  projects: string[];
  workers: number;
  shard: string | null;
  status: RunStatus;
  startTime: Date;
  duration: number;
  generatedAt: string;
  errors: ReportError[];
  screenshots?: ShotMode;
  stepDetail?: StepDetail;
  company?: string;
  accent?: Accent;
  showLogs?: boolean;
  showFiles?: boolean;
  overview?: 'chart' | 'timeline';
  info?: InfoRow[];
  chartStyle?: ChartStyle;
  productSubtitle?: string;
  brandName?: string;
  brandCaption?: string;
  dashboardTitle?: string;
  showCredit?: boolean;
  showPlaywrightVersion?: boolean;
  showProjects?: boolean;
  showProjectFilter?: boolean;
  ignoreTags?: string;
};

function walkSuites(test: SourceTest): SourceSuite[] {
  const chain: SourceSuite[] = [];
  let suite: SourceSuite | undefined = test.parent;
  while (suite) {
    chain.unshift(suite);
    suite = suite.parent;
  }
  return chain;
}

function projectOf(test: SourceTest): string {
  for (const suite of walkSuites(test)) {
    if (suite.type === 'project') return suite.title;
  }
  return '';
}

function visibleTags(tags: string[], pattern: string): string[] {
  if (!pattern) return tags.slice(0, 20);
  let expression: RegExp;
  try {
    expression = new RegExp(pattern, 'i');
  } catch {
    return tags.slice(0, 20);
  }
  return tags.filter((tag) => !expression.test(tag)).slice(0, 20);
}

function groupOf(test: SourceTest): string[] {
  return walkSuites(test)
    .filter((suite) => suite.type === 'describe' && suite.title)
    .map((suite) => suite.title);
}

function stepLocation(rootDir: string, step: SourceStep): string | undefined {
  if (!step.location) return undefined;
  const file = relativePosix(rootDir, step.location.file);
  if (file.includes('node_modules')) return undefined;
  return `${file}:${step.location.line}`;
}

function errorMessage(error: TestError): string {
  const main = error.message || error.value || '';
  const cause = error.cause ? error.cause.message || error.cause.value || '' : '';
  const combined = cause && !main.includes(cause) ? `${main}\n${cause}` : main;
  const text = capText(stripAnsi(combined), 20_000).trim();
  return text || 'The test failed.';
}

function simplifyError(error: TestError, rootDir: string): ReportError {
  const simplified: ReportError = { message: errorMessage(error) };
  if (error.stack) simplified.stack = capText(stripAnsi(error.stack), 20_000);
  if (error.snippet) simplified.snippet = capText(stripAnsi(error.snippet), 20_000);
  if (error.location) {
    simplified.location = `${relativePosix(rootDir, error.location.file)}:${error.location.line}`;
  }
  return simplified;
}

// Playwright records these around the steps a person would follow.
const PLAYWRIGHT_STEP = new Set(['pw:api', 'fixture', 'expect', 'test.attach']);

function mapSteps(
  steps: SourceStep[] | undefined,
  rootDir: string,
  depth: number,
  detail: StepDetail,
  links?: Map<SourceStep, Step>,
): Step[] {
  if (!steps || depth > 12) return [];
  const mapped: Step[] = [];
  for (const step of steps) {
    const kids = mapSteps(step.steps, rootDir, depth + 1, detail, links);
    const hide = detail === 'user' && PLAYWRIGHT_STEP.has(step.category);
    const quietHook = detail === 'user' && step.category === 'hook' && !step.error;
    if (hide || quietHook) {
      mapped.push(...kids);
      continue;
    }
    const next: Step = {
      title: step.title,
      category: step.category,
      duration: step.duration,
      steps: kids,
    };
    if (step.subtitle && step.subtitle !== step.title) next.subtitle = step.subtitle;
    const location = stepLocation(rootDir, step);
    if (location) next.location = location;
    if (step.error) {
      const message = errorMessage(step.error);
      if (message) next.error = message;
    }
    links?.set(step, next);
    mapped.push(next);
  }
  return mapped;
}

function attachmentKey(attachment: SourceAttachment): string {
  const source = attachment.path || (attachment.body ? createHash('sha256').update(attachment.body).digest('hex') : 'empty');
  return `${attachment.name}:${attachment.contentType}:${source}`;
}

// Where each attachment sits in the step tree: the nearest test.step around
// it. A step's own attachments (step.attach) and those of its "Attach" child
// (testInfo.attach inside the step) both belong to it.
function attachmentOwners(steps: SourceStep[] | undefined): Map<string, SourceStep[]> {
  const owners = new Map<string, SourceStep[]>();
  const visit = (list: SourceStep[] | undefined, owner: SourceStep | undefined, depth: number) => {
    if (!list || depth > 12) return;
    for (const step of list) {
      const own = step.category === 'test.step' ? step : owner;
      if (own) {
        for (const attachment of step.attachments || []) {
          const key = attachmentKey(attachment);
          const found = owners.get(key) || [];
          found.push(own);
          owners.set(key, found);
        }
      }
      visit(step.steps, own, depth + 1);
    }
  };
  visit(steps, undefined, 0);
  return owners;
}

function userSteps(steps: SourceStep[] | undefined, depth = 0, found: SourceStep[] = []): SourceStep[] {
  if (!steps || depth > 12) return found;
  for (const step of steps) {
    if (step.category === 'test.step') found.push(step);
    userSteps(step.steps, depth + 1, found);
  }
  return found;
}

// Ties step screenshots to the step rows they were taken in. The step tree
// says it exactly; without it (Playwright before step attachments), the nth
// screenshot of a title goes to the nth step with that title, in the order the
// fixture started them.
function bindStepShots(
  result: SourceResult,
  sources: SourceAttachment[],
  attachments: ReportAttachment[],
  links: Map<SourceStep, Step>,
): void {
  const owners = attachmentOwners(result.steps);
  const used = new Set<SourceStep>();
  let nextId = 0;
  const bind = (attachment: ReportAttachment, step: SourceStep): boolean => {
    const row = links.get(step);
    if (!row) return false;
    if (!row.id) row.id = String(nextId++);
    attachment.stepId = row.id;
    used.add(step);
    return true;
  };
  const unbound: { attachment: ReportAttachment; index: number; order: number }[] = [];
  attachments.forEach((attachment, order) => {
    if (attachment.role !== 'step') return;
    const owner = owners.get(attachmentKey(sources[order]))?.shift();
    if (owner && bind(attachment, owner)) return;
    unbound.push({ attachment, index: parseShotName(sources[order].name || '').stepIndex ?? Number.MAX_SAFE_INTEGER, order });
  });
  if (!unbound.length) return;
  const candidates = userSteps(result.steps);
  unbound.sort((a, b) => a.index - b.index || a.order - b.order);
  for (const item of unbound) {
    const step = candidates.find((candidate) => !used.has(candidate) && candidate.title === item.attachment.stepTitle);
    if (step) bind(item.attachment, step);
  }
}

function collectAttachments(result: SourceResult): SourceAttachment[] {
  const found: SourceAttachment[] = [];
  const seen = new Set<string>();
  const visit = (attachments: SourceAttachment[] | undefined, primary = false) => {
    for (const attachment of attachments || []) {
      const key = attachmentKey(attachment);
      // The reporter can receive cloned buffers on both the result and the
      // step. Preserve deliberate repeats in the result, but omit step copies.
      if (!primary && seen.has(key)) continue;
      seen.add(key);
      found.push(attachment);
    }
  };
  visit(result.attachments, true);
  const visitSteps = (steps: SourceStep[] | undefined) => {
    for (const step of steps || []) {
      visit(step.attachments);
      visitSteps(step.steps);
    }
  };
  visitSteps(result.steps);
  return found;
}

export function buildReport(input: BuildInput): { report: Report; files: PendingFile[] } {
  const files: PendingFile[] = [];
  let fileIndex = 0;
  const seenIds = new Map<string, number>();
  const originalIds = new Set(input.tests.map((test) => test.id));
  const usedIds = new Set<string>();

  const sorted = [...input.tests].sort((a, b) => {
    const aStart = a.results[0]?.startTime ? a.results[0].startTime.getTime() : Number.POSITIVE_INFINITY;
    const bStart = b.results[0]?.startTime ? b.results[0].startTime.getTime() : Number.POSITIVE_INFINITY;
    if (aStart !== bStart) return aStart - bStart;
    return a.title.localeCompare(b.title);
  });

  const tests = sorted.map((test, order) => {
    const count = seenIds.get(test.id) || 0;
    seenIds.set(test.id, count + 1);
    let id = count === 0 ? test.id : `${test.id}-${count}`;
    while ((originalIds.has(id) && id !== test.id) || usedIds.has(id)) id += '-duplicate';
    usedIds.add(id);
    const results = test.results || [];
    const last = results[results.length - 1];
    const rawStatus = last?.status || 'skipped';
    let pwOutcome: ReturnType<SourceTest['outcome']> = 'skipped';
    try {
      pwOutcome = test.outcome();
    } catch {
      pwOutcome = 'skipped';
    }
    const attempts: Attempt[] = results.map((result) => {
      const errors = (result.errors && result.errors.length > 0 ? result.errors : result.error ? [result.error] : [])
        .map((error) => simplifyError(error, input.rootDir));
      if (result.status === 'passed' && test.expectedStatus === 'failed') {
        errors.push({ message: 'Expected to fail, but passed.' });
      }
      const sources = collectAttachments(result);
      const attachments: ReportAttachment[] = sources.map((attachment) => {
        const parsed = parseShotName(attachment.name || 'file');
        const ext = extensionFor(attachment.contentType, attachment.path);
        const targetName = safeFileName(parsed.name, fileIndex, ext);
        fileIndex += 1;
        const target = path.posix.join('assets', 'attachments', targetName);
        files.push({
          name: parsed.name,
          target,
          contentType: attachment.contentType,
          sourcePath: attachment.path,
          body: attachment.body,
        });
        const reportAttachment: ReportAttachment = {
          name: parsed.name,
          contentType: attachment.contentType,
          path: target,
          kind: attachmentKind(parsed.name, attachment.contentType, attachment.path),
        };
        if (parsed.role) reportAttachment.role = parsed.role;
        if (parsed.stepTitle) reportAttachment.stepTitle = parsed.stepTitle;
        return reportAttachment;
      });
      const links = new Map<SourceStep, Step>();
      const steps = mapSteps(result.steps, input.rootDir, 0, input.stepDetail || 'user', links);
      bindStepShots(result, sources, attachments, links);
      const stdout = joinChunks(result.stdout);
      const stderr = joinChunks(result.stderr);
      const attempt: Attempt = {
        retry: result.retry,
        status: result.status,
        duration: result.duration,
        startTime: result.startTime.toISOString(),
        workerIndex: result.workerIndex,
        errors,
        steps,
        attachments,
      };
      if (stdout) attempt.stdout = stdout;
      if (stderr) attempt.stderr = stderr;
      return attempt;
    });

    return {
      id,
      title: test.title,
      file: relativePosix(input.rootDir, test.location.file),
      line: test.location.line,
      project: projectOf(test),
      group: groupOf(test),
      tags: visibleTags(test.tags, input.ignoreTags ?? '^@?HC2T-'),
      annotations: test.annotations.slice(0, 40).map((annotation) => ({
        type: annotation.type,
        description: annotation.description ? capText(annotation.description, 500) : undefined,
      })),
      expectedFailure: isExpectedFailure(pwOutcome, rawStatus),
      status: displayStatus(pwOutcome, rawStatus),
      duration: results.reduce((sum, result) => sum + (result.duration || 0), 0),
      order,
      attempts,
    };
  });

  const counts = countTests(tests.map((test) => test.status));
  const report: Report = {
    version: 2,
    screenshots: input.screenshots || 'failure',
    steps: input.stepDetail || 'user',
    generatedAt: input.generatedAt,
    playwrightVersion: input.playwrightVersion,
    status: input.status,
    word: outcomeWord(input.status),
    company: (input.company || input.projectName || 'Report').trim() || 'Report',
    accent: input.accent || 'green',
    showLogs: input.showLogs !== false,
    showFiles: input.showFiles !== false,
    overview: input.overview === 'timeline' ? 'timeline' : 'chart',
    chartStyle: input.chartStyle === 'pie' || input.chartStyle === 'both' ? input.chartStyle : 'bar',
    productSubtitle: input.productSubtitle === undefined ? 'Test Automation' : input.productSubtitle,
    brandName: (input.brandName || '').trim() || 'Reborn',
    brandCaption: input.brandCaption === undefined ? 'Test reports' : input.brandCaption,
    dashboardTitle: (input.dashboardTitle || '').trim() || 'Run overview',
    showCredit: input.showCredit === true,
    showPlaywrightVersion: input.showPlaywrightVersion === true,
    showProjects: input.showProjects === true,
    showProjectFilter: input.showProjectFilter === true,
    ignoreTags: input.ignoreTags ?? '^@?HC2T-',
    summary: summaryLine(counts),
    startTime: input.startTime.toISOString(),
    duration: input.duration,
    projectName: input.projectName,
    info: input.info || [],
    projects: input.projects,
    workers: input.workers,
    shard: input.shard,
    counts,
    warnings: [],
    errors: input.errors,
    tests,
  };
  return { report, files };
}
