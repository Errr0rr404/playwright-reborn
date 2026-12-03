// Adds "Open trace" next to every trace download. It is only in reports
// written with the traceViewer option; report.js knows nothing about it.
(function () {
  var SERVE = 'Run npx playwright-reborn serve to view traces.';

  // Same rule as report.js: only files the report copied into its own folder.
  function safeTrace(value) {
    if (typeof value !== 'string' || !value.startsWith('assets/attachments/')) return '';
    if (value.indexOf('..') !== -1 || value.indexOf('\\') !== -1 || value.indexOf('://') !== -1) return '';
    return value;
  }

  // The folder a file:// report is in, written the way the user's shell wants it.
  function reportFolder(pageUrl, windows) {
    var url;
    try { url = new URL(pageUrl); } catch (error) { return ''; }
    if (url.protocol !== 'file:') return '';
    var folder = decodeURIComponent(url.pathname).replace(/\/[^/]*$/, '');
    if (windows || /^\/[A-Za-z]:\//.test(folder)) return folder.replace(/^\/(?=[A-Za-z]:)/, '').replace(/\//g, '\\');
    return folder;
  }

  // Where "Open trace" goes for one trace file. `message` is set when the link
  // cannot work from this page and the row should say why instead.
  function traceAction(config, href, pageUrl, windows) {
    var file = safeTrace(href);
    if (!config || !file) return null;
    var url;
    try { url = new URL(pageUrl); } catch (error) { return null; }
    var served = url.protocol === 'http:' || url.protocol === 'https:';
    if (config.mode === 'local') {
      // The viewer sits in trace-viewer/ beside this page, so the trace is one folder up.
      var link = 'trace-viewer/index.html?trace=' + encodeURIComponent('../' + file);
      if (served) return { href: link, message: '' };
      var folder = reportFolder(pageUrl, windows);
      return { href: link, message: SERVE, command: 'npx playwright-reborn serve' + (folder ? ' "' + folder + '"' : '') };
    }
    if (config.mode === 'hosted' && typeof config.viewer === 'string' && /^https?:\/\//.test(config.viewer)) {
      var viewer = config.viewer + '?trace=' + encodeURIComponent(new URL(file, url).href);
      if (served) return { href: viewer, message: '' };
      return { href: viewer, message: 'Open this report over http to view traces on ' + new URL(config.viewer).host + '.', command: '' };
    }
    return null;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { traceAction: traceAction, reportFolder: reportFolder, SERVE: SERVE };
    return;
  }

  var raw = document.getElementById('reborn-data');
  var app = document.getElementById('app');
  var data;
  try { data = JSON.parse(raw.textContent); } catch (error) { return; }
  var config = data && data.traceViewer;
  if (!app || !config) return;
  var windows = /Win/.test(navigator.platform || '');

  var style = document.createElement('style');
  style.textContent = '.trace-note{flex-basis:100%;margin:2px 0 0;color:var(--subtle);font-size:13px}.trace-note code{user-select:all}';
  document.head.appendChild(style);

  function enhance(row) {
    if (row.hasAttribute('data-trace-open')) return;
    var kind = row.querySelector('.file-kind');
    var download = row.querySelector('a.file-link[href]');
    if (!kind || kind.textContent !== 'Trace' || !download) return;
    row.setAttribute('data-trace-open', '');
    var action = traceAction(config, download.getAttribute('href'), location.href, windows);
    if (!action) return;
    var open = document.createElement('a');
    open.className = 'file-link trace-open';
    open.href = action.href;
    open.target = '_blank';
    open.rel = config.mode === 'hosted' ? 'noopener noreferrer' : 'noopener';
    open.textContent = 'Open trace';
    if (action.message) {
      open.addEventListener('click', function (event) {
        event.preventDefault();
        if (row.querySelector('.trace-note')) return;
        var note = document.createElement('p');
        note.className = 'trace-note';
        note.setAttribute('role', 'status');
        note.append(action.message);
        if (action.command) {
          var code = document.createElement('code');
          code.textContent = action.command;
          note.append(' ', code);
        }
        open.after(note);
      });
    }
    download.after(open);
  }

  function scan() {
    app.querySelectorAll('.file-row:not([data-trace-open])').forEach(enhance);
  }

  scan();
  new MutationObserver(scan).observe(app, { childList: true, subtree: true });
})();
