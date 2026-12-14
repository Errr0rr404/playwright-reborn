# playwright-reborn

A Playwright reporter. When a run finishes, it writes one HTML file you can open or archive. The file carries its own styles, fonts, and pictures. It does not need a server.

## Install

```bash
npm install -D playwright-reborn
```

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  reporter: [
    ['list'],
    ['playwright-reborn'],
  ],
});
```

That is the whole install. Overview, Tests, and Screenshots are always in the report. Logs and Files are included unless you turn them off.

## Pages

- **Overview** shows the outcome, counts, tests that need attention (failed, flaky or skipped), and a duration chart. The pass percentage excludes skipped tests and counts flaky tests separately. Flaky means a test passed after a retry. The chart sorts tests into four duration ranges that follow the run: a quick suite gets ranges such as under 50ms, 50 to 100ms, 100 to 250ms and over 250ms, and a run with a test of 5 minutes or more uses under 1 minute, 1 to 3, 3 to 5, and over 5 minutes. The slowest test is always in the last range. **Chart** and **Timeline** switch that section. Timeline lists every test by name.
- **Tests** is the list and one test. A test has Steps, Error, Logs, Screenshots, and Files when attachments are available. **Sort** can group the list by file, or sort it slowest, fastest, or by the time it started. On small screens, selecting a test brings its details into view. A selected test outside the first 200 results is pinned above the list.
- **Screenshots** is the gallery. Filter it to every step, the last failing step, or the last step of a passing attempt.
- **Logs** is output from the whole run. It is on by default.
- **Files** is traces, video, and other files that are not pictures. Videos play in the page. Failing tests come first, then flaky ones, and a test's videos come before its other files. Each row names the file type, such as Trace, Video, JSON, or Text. It is on by default. A video row is named after its test. A video is the file Playwright recorded, copied as is, or embedded in the HTML file when `inline` and `inlineVideos` are on and it is small enough. When a file is not in the report folder the row says why, for example "Video file missing from report folder". Playwright adds a frame only when the page draws, so a test that ends on a still page within a second can leave a blank one-second clip.

`#overview`, `#tests`, `#screenshots`, `#logs`, and `#files` open those pages. `#tests/<id>` opens one test. Keys `1` onward switch the pages that are present. `/` jumps to the find field.

## Settings

Pass any of these next to the reporter. Omitted settings use the default.

```ts
['playwright-reborn', {
  company: 'Your company',
  accent: 'green',
  open: process.env.CI ? 'never' : 'on-failure',
  outputFolder: 'reborn-report/qa',
  reportFileName: 'index.html',
  inline: true,
  overview: 'chart',
  screenshots: 'failure',
  steps: 'user',
  showLogs: true,
  showFiles: true,
  suite: 'Checkout',
  environment: 'qa',
  user: 'ada',
  state: 'CA',
  defects: ['PAY-14'],
  productSubtitle: 'Test Automation',
  brandName: 'Reborn',
  brandCaption: 'Test reports',
  dashboardTitle: 'Run overview',
  history: 10,
  chartStyle: 'bar',
}]
```

| Setting | Default | Allowed |
|---|---|---|
| `company` | Project folder name | Any name. Shown in the workspace and header. It does not change when a run fails. |
| `accent` | `green` | `green`, `red`, `blue`, `amber`, `violet`. Colors selection and links in both themes. Failure and flaky colors stay consistent. |
| `open` | `on-failure`, or `never` in CI | `always`, `never`, `on-failure`. When to open the HTML file after the run. Use `never` when `CI` is set. |
| `outputFolder` | `reborn-report` | A dedicated folder path. Each run replaces its previous report. Existing empty folders are accepted; unrelated non-empty folders and symbolic links are refused. If you leave this unset, a sharded run writes `reborn-report-shard-1` and so on. |
| `reportFileName` | `index.html` | One `.html` file name, with no folders. Jenkins HTML Publisher can point at this file. |
| `inline` | `true` | `true` or `false`. `true` writes one HTML file with the CSS, script, and fonts inside it, and embeds screenshots. Traces and other files stay as relative links in the report folder. |
| `overview` | `chart` | `chart` or `timeline`. Which view the overview opens on. The buttons on the page can still switch it. |
| `chartStyle` | `bar` | `pie`, `bar`, or `both`. Bars are the default to keep the overview compact. |
| `productSubtitle` | `Test Automation` | The line under the overview title. An empty string hides it. |
| `brandName` | `Reborn` | Any name. The large label at the top of the sidebar, and the start of the browser tab title. It stays on one line: a long name gets a smaller font, then an ellipsis, and hovering shows it in full. |
| `brandCaption` | `Test reports` | The small line under `brandName`. An empty string hides it. |
| `dashboardTitle` | `Run overview` | Any name. The heading of the Overview page. |
| `history` | `0` | A whole number from 0 to 100. How many earlier runs to keep inside the report folder, under `history/`. The Overview lists them under Earlier runs, and an earlier run links back to the latest one. `0` keeps none, and clears `history/` on the next run. |
| `showCredit` | `false` | `true` shows “Open source by World of Z” in the footer. It is not on the overview. |
| `showPlaywrightVersion` | `false` | `true` shows the Playwright version in the header and the info grid. |
| `showProjects` | `false` | `true` shows project names in the header and the info grid. |
| `showProjectFilter` | `false` | `true` adds a Project filter on Tests. It stays off when `showProjects` is `false`. |
| `commitShort` | `true` | `true` shows the first 7 characters of the commit. `false` shows the full value. |
| `ignoreTags` | `^@?HC2T-` | A pattern for tags to hide, or `false` to keep every tag. |
| `screenshots` | `failure` | `off`, `failure`, `last`, or `steps`. When the fixture takes a picture. The reporter sets `REBORN_SCREENSHOTS` in `onBegin`. Do not set that variable yourself. The Screenshots page stays in the report either way. |
| `steps` | `user` | `user` or `all`. `user` shows the steps a person would follow. It leaves expectations, `test.attach` calls, hooks, and Playwright's own API calls out. `all` keeps those calls too. |
| `showLogs` | `true` | `true` or `false`. `false` leaves the Logs page out. |
| `showFiles` | `true` | `true` or `false`. `false` leaves the Files page out. |
| `suite` | empty | Suite name shown on the overview. |
| `user` | `USER` when set | Who ran the suite. A reporter option wins over `BUILD_USER`, `GITHUB_ACTOR`, and `USER`. |
| `environment` | `TEST_ENV` when set | For example `qa`. |
| `state` | `TEST_STATE` when set | A region or tenant, when the suite has one. |
| `defects` | empty | One defect id, or a list. Playwright `metadata.defects` and `metadata.jira` are added too. |
| `inlineVideos` | `true` | `true` or `false`. With `inline: true`, embeds videos up to 8MB each (40MB per report) in the HTML file so they play when the file is moved on its own. Larger videos, and all videos when `false`, are copied into the report folder. |
| `traceViewer` | `false` | `false`, `'local'`, `'hosted'`, or `{ mode, baseUrl? }`. Adds an Open trace link next to each trace download. See [Viewing traces](#viewing-traces). `false` leaves the report exactly as it was. |

The overview also shows base URL, git branch, commit, projects, workers, shard, and the Playwright version when those values are present. Set them with the options above or with `metadata` in `playwright.config.ts`. `metadata.baseURL` wins over the project `baseURL`. Branch and commit are read from `GITHUB_REF_NAME`, `GIT_BRANCH`, `BRANCH_NAME`, `GITHUB_SHA`, `GIT_COMMIT`, and `COMMIT_SHA`.

## Your own brand

```ts
['playwright-reborn', {
  brandName: 'Acme',
  brandCaption: 'QA reports',
  dashboardTitle: 'Nightly regression',
  company: 'Checkout team',
  productSubtitle: '',
}]
```

The browser tab reads `Acme · Checkout team · 1 failed. 10 tests.` The text is shown as plain text, never as HTML.

## Run history

Set `history` and keep `outputFolder` the same for every run. Each run moves the report it replaces into `history/<time>/`, with its traces and videos, and keeps the newest `history` runs. Open them from Earlier runs on the Overview. Archive the whole report folder to keep the links working.

```ts
['playwright-reborn', { outputFolder: 'reborn-report/qa', history: 10 }]
```

Do not put a run id in `outputFolder`, such as `reborn-report/qa/${process.env.REPORT_RUN}`. Each run then writes a new folder, the folders pile up, and there is no history to show.

The report shows the tests of the run that wrote it. Running one spec file replaces the full-suite report with that one file's tests; with `history` set, the full run stays under Earlier runs.

## Screenshots

The reporter cannot photograph the page. Import the fixture in the tests that should capture shots:

```ts
import { test, expect, step } from 'playwright-reborn/fixture';

test('receipt shows the order id', async ({ page }) => {
  await page.setContent('<p id="order">1842</p>');
  const order = await step('read the receipt', async () => {
    return page.locator('#order').textContent();
  });
  expect(order).toBe('1842');
});
```

`step` returns the value of its body, the same way `test.step` does. `test` is a normal Playwright test object, so a suite can `test.extend(...)` with its own fixtures.

The page fixture keeps each screenshot on the test that is running, including when tests run in parallel.

`failure` takes a picture of failing attempts. `last` takes one picture at the end of every attempt, for tests that use `page`; failing attempts appear under Last failing step. `steps` also takes a picture after each `step()`. A plain `test.step` is not photographed. On a test's Steps tab, each step with a picture shows a thumbnail next to its title; click it to enlarge it. Steps with the same title and nested steps each keep their own picture. The test's Screenshots tab keeps the pictures that belong to no step, such as the last and failure pictures. Turn Playwright's own `screenshot` option off if you do not want a second copy of the same picture.

Files larger than 25MB are listed and not copied.

## Viewing traces

Playwright traces are listed on the Files page as download links. Set `traceViewer` to open them in Playwright's Trace Viewer from the report too:

```ts
reporter: [['playwright-reborn', { traceViewer: 'local' }]],
use: { trace: 'retain-on-failure' },
```

`'local'` copies the Trace Viewer from the `playwright-core` your project already has installed into `<outputFolder>/trace-viewer/` when the report is written (about 1.6MB per run). Nothing is bundled with this package. If `playwright-core` or its viewer cannot be found, the run prints one warning and the traces stay as download links; the run itself does not fail.

The Trace Viewer needs a web server, because browsers do not run its service worker from `file://`. Serve the report folder with:

```bash
npx playwright-reborn serve reborn-report
npx playwright-reborn serve reborn-report --port 9330 --no-open
```

`serve` listens on `127.0.0.1` only, on port 9330 or a free port when that one is busy, and opens the report in your browser. It serves only files inside the report folder: paths that leave it (`..`, encoded dots, backslashes, symbolic links) get 404, and it answers only to `127.0.0.1` and `localhost`. Press Ctrl+C to stop it. Opened straight from disk, an Open trace link says "Run npx playwright-reborn serve to view traces" and shows the command for that folder.

`'hosted'` links to https://trace.playwright.dev instead and copies nothing. **The trace then leaves your machine**: the viewer page downloads the trace file from wherever the report is served, and that file holds screenshots, network traffic, page source, and anything typed into the page, including credentials. Use it only for reports served over http(s) whose traces you are allowed to share with that page, and not for reports opened from disk. To use your own deployment of the viewer, pass `{ mode: 'hosted', baseUrl: 'https://trace.example.com/' }`.

Links are relative, so earlier runs under `history/` keep their own `trace-viewer/` copy and their links keep working. With `inline: true` the report stays one HTML file; the viewer and traces sit in the folder beside it.

## Jenkins

Publish the report folder. The HTML Publisher index is `index.html`. The JUnit file stays separate for the JUnit plugin.

```groovy
publishHTML([
  reportDir: 'reborn-report/qa',
  reportFiles: 'index.html',
  reportName: 'Reborn Report',
])
```

`inline: true` is the default, so that HTML file opens from a Jenkins artifact or from disk without a CDN and without `assets/report.css`. Keep the report folder together if the Files page should still download traces and video. Those links are relative paths inside the folder.

When `CI` is set, automatic opening defaults to `never`. An explicit `open` option still wins.

Jenkins serves published HTML under a strict Content Security Policy that blocks the Trace Viewer's scripts and service worker. With `traceViewer: 'local'`, archive the whole report folder and run `npx playwright-reborn serve <folder>` on your machine after downloading it, or serve the folder from a web server you control. `'hosted'` needs the trace files reachable by the browser over http(s) and, for a different origin, CORS headers that allow `https://trace.playwright.dev`.

## Development and verification

Run `npm test` to build and run the unit tests plus real Playwright reporter/fixture integration tests. The integration tests stub browser I/O and check parallel screenshot isolation, return values, failures, and every screenshot mode.

`tests/examples/step-shots` is a sample project with step screenshots, nested and repeated steps, and video. After `npm run build`, run `npx playwright test` in that folder, then `node check-report.mjs` to check the report in a headless browser at 1440 and 390 wide. Set `REBORN_INLINE_VIDEOS=0` to try linked videos.

Run `npm run verify` for the full demo and browser checks. The demo deliberately includes one failed test and one flaky test. The verifier requires those exact outcomes and fails on additional failures. `REBORN_BROWSER_EXECUTABLE` selects a browser executable for both the demo and verifier; `REBORN_BROWSER_CDP_URL` can connect the verifier to an existing compatible browser.

To check an existing exported report in your normal browser without launching Playwright, run:

```bash
npm run verify:browser -- reborn-report/index.html /tmp/reborn-browser-checks.html
```

Open the generated HTML file. It runs the same interaction regressions in browser frames, including navigation, keyboard focus, filters, empty reports, pagination, and long content at 320px, 390px, and 768px widths. This verifier expects the demo report's logs and screenshots. Both reports and this verification page work from disk.

## License

Open source by World of Z. The code is MIT.

Geist and JetBrains Mono are included under the SIL Open Font License. With `inline: true`, the fonts are embedded in the HTML file. The license files are still written to `assets/fonts/` in the report folder.

Release notes are in `CHANGELOG.md`.

Releases publish from GitHub Actions with npm trusted publishing: bump the version in `package.json`, add a `CHANGELOG.md` entry, merge, then push a matching tag (`git tag v1.2.3 && git push origin v1.2.3`). The workflow runs the tests and publishes with provenance. No npm token is stored.
