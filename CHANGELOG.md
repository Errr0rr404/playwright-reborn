# Changelog

## 0.5.3

- Releases now publish from GitHub Actions through npm trusted publishing, with provenance. No code changes.

## 0.5.2

- Step screenshots sit on their step. With `screenshots: 'steps'`, each row on a test's Steps tab shows a thumbnail of the picture taken after that step, and clicking it enlarges it in the same dialog as the Screenshots tab. Pictures are matched by the step they were taken in (the fixture now records a step number in each name), so steps with the same title, nested steps and steps without a picture each get the right one. Older reports and pictures named only by title fall back to the title, in order. The Screenshots tab keeps the pictures that belong to no step, such as the last and failure pictures.
- Videos on the Files page are labelled with the test name (numbered when a test has more than one) instead of the file name, and download under that name.
- A video or file that is not in the report folder now says why: "Video file missing from report folder", "File missing from report folder", "Not copied: larger than 25MB", or "Not linked: the file path is not inside the report folder". A video that is deleted after the report was written shows the same missing message instead of a blank player.
- Relative attachment paths inside the report folder are accepted by the page, so a video next to the report plays when the report is opened from disk. Paths with `..`, absolute paths and other schemes are still refused.
- New `inlineVideos` option, `true` by default. With `inline: true`, videos up to 8MB each (40MB per report) are embedded in the HTML file, so the report plays them even when it is moved on its own. Larger videos, and every video with `inlineVideos: false`, are copied into the report folder as before.
- A sample project in `tests/examples/step-shots` runs the reporter with step screenshots and video, and its `check-report.mjs` checks the result in a headless browser at 1440 and 390 wide.

## 0.5.1

- Fixed: the `playwright-reborn` command was missing from the 0.5.0 package, so `npx playwright-reborn serve` could not start. npm 11 drops a `bin` path written as `./dist/cli.js` when it publishes; the path is now `dist/cli.js`.

## 0.5.0

- New `traceViewer` option, `false` by default. `'local'` copies Playwright's Trace Viewer from the installed `playwright-core` into `trace-viewer/` beside the report and adds an Open trace link next to each trace on the Files page. Nothing is bundled; if the viewer is missing the run warns once and keeps download links. `'hosted'` links to trace.playwright.dev (the trace leaves your machine; see the README). `{ mode, baseUrl }` points at your own hosted viewer.
- New `npx playwright-reborn serve [reportFolder] [--port N] [--no-open]` command. It serves a report folder on 127.0.0.1 only, refuses paths outside the folder, takes a free port when the one asked for is busy, and stops on Ctrl+C. Opened from disk, an Open trace link tells you to run it.
- With `traceViewer` left off, reports are the same as 0.4.2 apart from the fix below.
- Fixed: a report opened directly at `#files` (a bookmarked or shared link, or a fresh load) threw "Cannot read properties of undefined (reading 'text/markdown')" and stayed blank. This has been broken since 0.4.2; every hash route now works on a fresh load, and the browser checks open each one directly.

## 0.4.2

- The Overview's Needs attention count now includes skipped tests along with failed, timed out, interrupted and flaky ones. The card lists them in that order (failed first, skipped last), the metric says "Failed, flaky or skipped", and the Problems group at the top of the Tests list holds the same set.
- A run where nothing ran still says "No tests ran" at the top of the card, above the skipped tests.

## 0.4.1

- The duration chart's ranges follow the run. A suite of quick tests used to put every test under 1 minute; now the ranges are picked from round values (50ms up to 5 minutes) so the slowest test lands in the last one. Runs with a test of 5 minutes or more keep the 1, 3 and 5 minute ranges.
- Duration bars use one blue scale from light (fast) to dark (slow) instead of an amber that looked like the flaky color.
- Run details lists custom `info` rows the same way as the built-in ones, label on the left and value on the right.
- The line between the test list and the selected test runs the full height of the taller column, and the test list shows a soft edge when more rows are above or below.
- Logs are cards like the Files page, with a count that follows the search (`2 of 6 logs`). Attempt status on the Logs and Screenshots pages is colored like everywhere else.
- The Overview result legend is capitalized like the rest of the report.

## 0.3.2

- The sidebar brand stays on one line. A name such as `Acme QA Suite` used to wrap at 1440px. A long name now gets a smaller font, then an ellipsis, and hovering shows the full name and caption.
- The README shows a fixed `outputFolder` with `history`, says why a run id in the folder name leaves no history, and explains blank one-second videos.

## 0.3.1

- `brandName` and `brandCaption` replace the fixed `Reborn` / `Test reports` sidebar label. The browser tab title starts with `brandName`, also before the page script runs. `dashboardTitle` sets the Overview heading.
- `history` keeps earlier runs in `history/` inside the report folder. The Overview lists them under Earlier runs, and an earlier run links back to the latest report.
- Files lists failing tests first, then flaky ones, and a test's videos before its other files. Rows name the file type (JSON, Text, Markdown, and so on), say why a file was not copied, and offer a video download. A video attached without a content type still plays.
- The chart falls back to bars, matching the server default, when a report has no `chartStyle`.
- The demo and the verifier draw with the Mac GPU, and the verifier no longer expects one particular clone folder name.

## 0.2.5

- Put tests needing attention first and simplify the overview, typography, status explanations, and duration charts; use bars by default while preserving pie and combined options.
- Exclude skipped tests from the pass percentage and explain retries, skipped-only runs, and runner errors.
- Open attention links on the error, clear stale filters when following overview links, and keep selected tests visible in large reports.
- Bring selected test details into view on mobile, retain keyboard focus during pagination, and include a test's files with its other evidence.
- Consolidate the stylesheet, honor all accent colors in both themes, and support printing without clipped scroll panels.

## 0.2.4

- Refresh the report UI with a persistent sidebar, dashboard overview, and clearer test exploration.
- Add Tags and Sort dropdowns, remembered light and dark themes, improved filter controls, and responsive long-name handling.

## 0.2.3

- `steps: 'user'` leaves expectations and `test.attach` calls out of the step tree.
- Protect unrelated output folders, symbolic links, and project ancestors; custom report filenames can be replaced on later runs.
- Build reports in a temporary folder before replacing the previous report, preserving attachment sources and the last report when assets are missing.
- Keep interrupted outcomes separate from skipped tests and explain unexpected passes on tests marked to fail.
- Remove duplicate step attachments, normalize embedded image MIME types, and preserve UTF-8 across log chunks.
- Capture failing final attempts consistently in `last` mode; automatic opening defaults to `never` in CI.
- Fix hash navigation, browser back, malformed IDs, pending searches, log links, and keyboard focus; add filter reset and useful empty states.
- Improve status colors, run status, contrast, spacing, mobile navigation, long content, chart sizing, and screenshot presentation.
- Bound test and timeline rendering to batches of 200 and support prototype-like filenames and a project named `all`.
- Add reporter/fixture integration coverage and reusable browser regression checks; stop verification when the build or demo outcomes are wrong.

## 0.2.2

- The company name has a subtitle. The default is Test Automation.
- The overview no longer shows the open-source credit, the Playwright version, or project names unless you turn those on.
- The commit is the first 7 characters. Projects are off the info grid unless `showProjects` is true.
- The Tests page keeps the tag filter and hides the project filter unless `showProjectFilter` is true.
- Tags that look like `HC2T-` ids are hidden. Set `ignoreTags` to `false` to keep them.
- The duration view is a pie chart and a bar chart. `chartStyle` can be `pie`, `bar`, or `both`.

## 0.2.1

- The Timeline view no longer keeps the duration chart on screen.
- Run info lines up to the left.
- A file row names the kind once and links the file.
- Font license files are written to `assets/fonts/` even when the HTML file is self-contained.

## 0.2.0

- `step()` returns the value of its body.
- Screenshots stay on the test that took them when tests run in parallel.
- The report is one HTML file by default. CSS, the page script, fonts, and screenshots are inside it.
- The overview lists run metadata: suite, user, environment, state, defects, base URL, branch, commit, projects, workers, shard, and Playwright version.
- Tests can be filtered by tag and by project.
- `steps: 'user'` leaves hooks and Playwright's own API calls out of the step tree.
- The company title is the name you pass. If you omit it, the title is the project folder name.
- `showLogs` and `showFiles` still default to on. Set either to `false` to leave that page out.

## 0.1.0

- First npm release of the end-of-run HTML reporter.
