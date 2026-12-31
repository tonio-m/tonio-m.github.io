// Admin mode for mtonio.com, loaded by site.js only after the admin token was accepted.
// Edits the Markdown under src/ through admin/server.py, which writes the file and rebuilds
// the site. Nothing here commits to git: that stays a manual step.
(function () {
  var MDIT = 'https://cdn.jsdelivr.net/npm/markdown-it@14.1.0/dist/markdown-it.min.js';
  var MDIT_SRI = 'sha384-wLhprpjsmjc/XYIcF+LpMxd8yS1gss6jhevOp6F6zhiIoFK6AmHtm4bGKtehTani';
  var token, md, dirty = false;
  try { token = localStorage.getItem('admin'); } catch (e) {}
  if (!token) return;

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'on') Object.keys(attrs.on).forEach(function (ev) { n.addEventListener(ev, attrs.on[ev]); });
      else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }

  function button(label, onClick, cls) {
    return el('button', { type: 'button', class: 'adm-btn' + (cls ? ' ' + cls : ''), text: label, on: { click: onClick } });
  }

  function lock() {
    try { localStorage.removeItem('admin'); } catch (e) {}
    dirty = false;
    location.reload();
  }

  // One call to admin/server.py. Resolves with the response; rejects with the server's message.
  function api(method, path, body, type) {
    var headers = { 'X-Admin-Token': token };
    if (body !== undefined) headers['Content-Type'] = type || 'application/json';
    if (body !== undefined && !type) body = JSON.stringify(body);
    return fetch('/admin/api/' + path, { method: method, headers: headers, body: body }).then(function (r) {
      if (r.status === 401) { lock(); throw new Error('token rejected'); }
      if (r.ok) return r;
      return r.text().then(function (t) { throw new Error(t || r.statusText); });
    });
  }

  function loadMarkdown() {
    if (md) return Promise.resolve(md);
    return new Promise(function (resolve, reject) {
      var s = el('script', { src: MDIT, integrity: MDIT_SRI, crossorigin: 'anonymous' });
      s.onload = function () { md = window.markdownit('commonmark').enable('table'); resolve(md); }; // same setup as build.py
      s.onerror = function () { reject(new Error('could not load the markdown previewer')); };
      document.head.appendChild(s);
    });
  }

  // Same rules as build.py: essays drop their front matter and shift headings down one level.
  function renderPreview(doc, text) {
    if (doc.indexOf('essays/') !== 0) return md.render(text);
    var parts = text.split('---\n');
    var meta = parts.length >= 3 ? parts[1] : '';
    var body = parts.length >= 3 ? parts.slice(2).join('---\n') : text;
    var title = (meta.match(/^title: (.*)$/m) || [])[1] || '';
    var out = md.render(body).replace(/<(\/?)h([1-5])>/g, function (_, s, n) { return '<' + s + 'h' + (+n + 1) + '>'; });
    return '<h1>' + md.utils.escapeHtml(title) + '</h1>' + out;
  }

  function insertAtCursor(area, text) {
    var a = area.selectionStart, b = area.selectionEnd;
    area.value = area.value.slice(0, a) + text + area.value.slice(b);
    area.selectionStart = area.selectionEnd = a + text.length;
    area.dispatchEvent(new Event('input'));
  }

  function uploadImages(files, area, msg) {
    Array.prototype.forEach.call(files, function (f) {
      if (!/^image\//.test(f.type)) return;
      msg.className = 'adm-msg'; msg.textContent = 'Uploading ' + (f.name || 'image') + '…';
      api('POST', 'image', f, f.type).then(function (r) { return r.json(); }).then(function (j) {
        insertAtCursor(area, '![](' + j.url + ')\n');
        msg.textContent = 'Image added.';
      }).catch(function (e) { msg.className = 'adm-msg err'; msg.textContent = 'Upload failed: ' + e.message; });
    });
  }

  function editorTabs(area, preview, doc) {
    var raw, prev;
    function show(isPreview) {
      raw.setAttribute('aria-pressed', String(!isPreview));
      prev.setAttribute('aria-pressed', String(isPreview));
      area.hidden = isPreview;
      preview.hidden = !isPreview;
      if (isPreview) preview.innerHTML = renderPreview(doc, area.value);
    }
    raw = button('RAW', function () { show(false); });
    prev = button('PREVIEW', function () { show(true); });
    show(false);
    return el('div', { class: 'adm-tabs' }, [raw, prev]);
  }

  function deleteButton(doc, msg) {
    var armed = false, b;
    b = button('DELETE', function () {
      if (!armed) { armed = true; b.textContent = 'REALLY DELETE?'; return; }
      b.disabled = true;
      api('POST', 'delete', { path: doc }).then(function () { dirty = false; location.href = '/essays'; })
        .catch(function (e) { b.disabled = false; msg.className = 'adm-msg err'; msg.textContent = e.message; });
    }, 'danger');
    return b;
  }

  function editorActions(doc, area, msg, target, ed) {
    var publish = button('PUBLISH', function () {
      publish.disabled = true; msg.className = 'adm-msg'; msg.textContent = 'Publishing…';
      api('POST', 'doc', { path: doc, text: area.value }).then(function () { dirty = false; location.reload(); })
        .catch(function (e) { publish.disabled = false; msg.className = 'adm-msg err'; msg.textContent = e.message; });
    }, 'go');
    var cancel = button('CANCEL', function () { dirty = false; ed.remove(); target.hidden = false; });
    var kids = [publish, cancel];
    if (doc.indexOf('essays/') === 0) kids.push(deleteButton(doc, msg));
    return el('div', { class: 'adm-row' }, kids);
  }

  function loadLevels() { return api('GET', 'levels').then(function (r) { return r.json(); }); }
  function names(j) { return j.levels.map(function (l) { return l.name; }); }

  // The essay's level as a dropdown. It edits the `confidence:` line, so RAW always shows what is saved.
  function levelPicker(area, levels) {
    var LINE = /^confidence: *(.*)$/m, s = select(names(levels), (area.value.match(LINE) || [])[1]);
    s.id = 'adm-level';
    s.addEventListener('change', function () {
      area.value = area.value.replace(LINE, function () { return 'confidence: ' + s.value; });
      dirty = true;
    });
    area.addEventListener('input', function () { var m = area.value.match(LINE); if (m) s.value = m[1]; });
    return el('div', { class: 'adm-row' }, [el('label', { for: 'adm-level', text: 'Confidence' }), s]);
  }

  function openLevels() {
    var main = document.querySelector('main');
    if (!main || document.querySelector('.adm-form, .adm-ed')) return;
    var form = el('form', { class: 'adm-form' }), msg = el('p', { class: 'adm-msg', role: 'status' });
    function fail(e) { msg.className = 'adm-msg err'; msg.textContent = e.message; }
    function draw(j) {
      form.textContent = '';
      j.levels.forEach(function (l) {
        var kids = [el('span', { class: 'mono ' + l['class'], text: '[' + l.name + ']' }),
          el('span', { class: 'soft', text: l.used ? l.used + (l.used > 1 ? ' essays' : ' essay') : 'not used' })];
        if (!l.used) {
          var x = button('REMOVE', function () { api('POST', 'level-delete', { name: l.name }).then(loadLevels).then(draw).catch(fail); }, 'danger');
          x.setAttribute('aria-label', 'Remove ' + l.name); kids.push(x);
        }
        form.appendChild(el('div', { class: 'adm-level' }, kids));
      });
      var name = el('input', { type: 'text', required: 'required', maxlength: '24' }), colour = select(j.colours, j.colours[0]);
      field('New level', name).concat(field('Colour', colour)).forEach(function (n) { form.appendChild(n); });
      form.appendChild(el('div', { class: 'adm-row' }, [el('button', { type: 'submit', class: 'adm-btn go', text: 'ADD' }), button('DONE', function () { location.reload(); }), msg]));
      form.onsubmit = function (e) {
        e.preventDefault();
        api('POST', 'level', { name: name.value, colour: colour.value }).then(loadLevels)
          .then(function (n) { draw(n); msg.className = 'adm-msg'; msg.textContent = 'Added.'; }).catch(fail);
      };
    }
    loadLevels().then(function (j) { draw(j); main.hidden = true; main.parentNode.insertBefore(form, main); })
      .catch(function (e) { alertBar('Could not load the levels: ' + e.message); });
  }

  function openEditor(target) {
    var doc = target.getAttribute('data-doc');
    if (document.querySelector('.adm-ed')) return;
    Promise.all([api('GET', 'doc?path=' + encodeURIComponent(doc)).then(function (r) { return r.text(); }), loadMarkdown(), loadLevels()])
      .then(function (res) {
        var area = el('textarea', { id: 'adm-text', spellcheck: 'true', 'aria-label': 'Markdown source of ' + doc });
        area.value = res[0];
        area.addEventListener('input', function () { dirty = true; });
        var preview = el('div', { class: 'prose adm-preview' });
        var msg = el('p', { class: 'adm-msg', role: 'status', text: 'Editing src/' + doc + '.md. Paste or drop an image to upload it.' });
        area.addEventListener('paste', function (e) { if (e.clipboardData.files.length) { e.preventDefault(); uploadImages(e.clipboardData.files, area, msg); } });
        area.addEventListener('drop', function (e) { if (e.dataTransfer.files.length) { e.preventDefault(); uploadImages(e.dataTransfer.files, area, msg); } });
        var ed = el('div', { class: 'adm-ed' });
        if (doc.indexOf('essays/') === 0) ed.appendChild(levelPicker(area, res[2]));
        [editorTabs(area, preview, doc), area, preview, msg].forEach(function (n) { ed.appendChild(n); });
        ed.appendChild(editorActions(doc, area, msg, target, ed));
        target.hidden = true;
        target.parentNode.insertBefore(ed, target.nextSibling);
        area.focus();
      })
      .catch(function (e) { alertBar('Could not open the editor: ' + e.message); });
  }

  function field(label, input) {
    input.id = 'adm-' + label.toLowerCase().replace(/ /g, '-');
    return [el('label', { for: input.id, text: label }), input];
  }

  function select(options, value) {
    var s = el('select');
    options.forEach(function (o) { var op = el('option', { value: o, text: o }); if (o === value) op.selected = true; s.appendChild(op); });
    return s;
  }

  function openNewEssay() {
    var main = document.querySelector('main');
    if (!main || document.querySelector('.adm-form')) return;
    loadLevels().then(function (j) { newEssayForm(main, names(j)); }).catch(function (e) { alertBar('Could not load the levels: ' + e.message); });
  }

  function newEssayForm(main, levels) {
    if (document.querySelector('.adm-form')) return;
    var title = el('input', { type: 'text', required: 'required', maxlength: '120' });
    var date = el('input', { type: 'date', value: new Date().toISOString().slice(0, 10) });
    var conf = select(levels, 'fairly confident');
    var lang = select(['en', 'pt'], 'en');
    var msg = el('p', { class: 'adm-msg', role: 'status' });
    var form = el('form', { class: 'adm-form' });
    [].concat(field('Title', title), field('Date', date), field('Confidence', conf), field('Language', lang)).forEach(function (n) { form.appendChild(n); });
    var create = el('button', { type: 'submit', class: 'adm-btn go', text: 'CREATE' });
    form.appendChild(el('div', { class: 'adm-row' }, [create, button('CANCEL', function () { form.remove(); main.hidden = false; }), msg]));
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      create.disabled = true; msg.className = 'adm-msg'; msg.textContent = 'Creating…';
      api('POST', 'essay', { title: title.value, date: date.value, confidence: conf.value, lang: lang.value })
        .then(function (r) { return r.json(); })
        .then(function (j) { location.href = '/essays/' + j.slug + '#edit'; })
        .catch(function (err) { create.disabled = false; msg.className = 'adm-msg err'; msg.textContent = err.message; });
    });
    main.hidden = true;
    main.parentNode.insertBefore(form, main);
    title.focus();
  }

  var bar, note;
  function alertBar(text) { note.textContent = text; }

  function mountBar() {
    var target = document.querySelector('[data-doc]');
    note = el('span', { class: 'who mono', text: 'admin', role: 'status' });
    var kids = [note];
    if (target) kids.push(button('EDIT', function () { openEditor(target); }));
    kids.push(button('NEW ESSAY', openNewEssay), button('LEVELS', openLevels), button('LOCK', lock));
    bar = el('div', { class: 'adm-bar', role: 'toolbar', 'aria-label': 'Admin' }, kids);
    document.body.appendChild(bar);
    if (target && location.hash === '#edit') { history.replaceState(null, '', location.pathname); openEditor(target); }
  }

  window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  mountBar();
})();
