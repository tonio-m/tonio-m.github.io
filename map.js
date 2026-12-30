// /map: a top-down terrain map of the site. The terrain is value noise cut into elevation
// bands; each band is drawn lifted up the screen with a darker side under it, so the flat
// map reads as stacked layers. Click or tap to send the cursor there; essays are places,
// grouped into cities by atlas.py. Drag to pan, wheel or pinch to zoom.
(function () {
  var data = JSON.parse(document.getElementById('map-data').textContent);
  var canvas = document.getElementById('map'), ctx = canvas.getContext('2d');
  var card = document.getElementById('map-card');
  var W = data.world, CELL = 10, LEVELS = 8, SEA = 3, LIFT = 9, RES = 0.5; // terrain image is RES x world size
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var css = getComputedStyle(document.documentElement);
  var color = function (name) { return css.getPropertyValue(name).trim(); };
  var C = { bg: color('--bg'), pan: color('--pan'), ink: color('--ink'), soft: color('--soft'),
            line: color('--line'), id: color('--id'), hot: color('--hot') };

  // --- terrain -------------------------------------------------------------------------
  function hash(x, y) {
    var h = (x * 374761393 + y * 668265263 + data.seed * 2246822519) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  function noise(x, y) {
    var x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    var sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    var a = hash(x0, y0), b = hash(x0 + 1, y0), c = hash(x0, y0 + 1), d = hash(x0 + 1, y0 + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }

  function height(x, y) {
    var h = 0, amp = 0.5, f = 1 / 340;
    for (var o = 0; o < 4; o++, amp /= 2, f *= 2) h += amp * noise(x * f, y * f);
    data.cities.forEach(function (c) {                        // every city sits on a raised plateau
      var d2 = ((x - c.x) * (x - c.x) + (y - c.y) * (y - c.y)) / (150 * 150);
      h += 0.42 * Math.exp(-d2);
    });
    var ex = Math.abs(x / W - 0.5) * 2, ey = Math.abs(y / W - 0.5) * 2;
    return h - 0.55 * Math.pow(Math.max(ex, ey), 3);           // sea all around the edges
  }

  var grid = [], N = W / CELL;
  for (var gy = 0; gy < N; gy++) {
    for (var gx = 0; gx < N; gx++) {
      var level = Math.floor((height((gx + 0.5) * CELL, (gy + 0.5) * CELL) - 0.15) * LEVELS * 1.1);
      grid.push(Math.max(0, Math.min(LEVELS - 1, level)));
    }
  }
  var levelAt = function (x, y) {
    var gx = Math.max(0, Math.min(N - 1, Math.floor(x / CELL))), gy = Math.max(0, Math.min(N - 1, Math.floor(y / CELL)));
    return grid[gy * N + gx];
  };
  var lift = function (x, y) { return Math.max(0, levelAt(x, y) - SEA + 1) * LIFT; };

  function mix(a, b, t) {                                       // two #rrggbb colours -> #rrggbb
    var p = function (h, i) { return parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16); };
    return '#' + [0, 1, 2].map(function (i) {
      return (256 | Math.round(p(a, i) + (p(b, i) - p(a, i)) * t)).toString(16).slice(1);
    }).join('');
  }

  // every cell at or above band b, drawn as one rect per horizontal run (far fewer than one per cell)
  function paintBand(g, b, fill, dy, extra) {
    g.fillStyle = fill;
    g.beginPath();
    for (var y = 0; y < N; y++) {
      for (var x = 0; x < N; x++) {
        if (grid[y * N + x] < b) continue;
        var start = x;
        while (x < N && grid[y * N + x] >= b) x++;
        g.rect(start * CELL, y * CELL - dy, (x - start) * CELL, CELL + extra);
      }
    }
    g.fill();
  }

  function paintSea(g) {
    g.fillStyle = C.bg;
    g.fillRect(0, 0, W, W);
    g.fillStyle = C.line;
    for (var y = 12; y < W; y += 24) for (var x = 12 + (y % 48 ? 12 : 0); x < W; x += 24) g.fillRect(x, y, 2, 2);
  }

  function paintTerrain() {
    var off = document.createElement('canvas');
    off.width = off.height = W * RES;                           // blocky by design, so half size looks the same
    var g = off.getContext('2d');
    g.setTransform(RES, 0, 0, RES, 0, 0);
    paintSea(g);
    for (var b = SEA; b < LEVELS; b++) {
      var t = (b - SEA) / (LEVELS - SEA), top = mix(C.pan, C.ink, 0.12 + 0.34 * t), dy = (b - SEA + 1) * LIFT;
      paintBand(g, b, mix(top, '#000000', 0.4), dy - LIFT, LIFT);   // the side wall under the band
      paintBand(g, b, top, dy, 0);
    }
    g.strokeStyle = C.line; g.globalAlpha = 0.35; g.lineWidth = 1;
    for (var k = 0; k <= W; k += 120) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, W); g.moveTo(0, k); g.lineTo(W, k); g.stroke(); }
    return off;
  }
  var terrain = paintTerrain();

  // --- camera, cursor, drawing --------------------------------------------------------------
  var home = data.places[0];
  var cam = { x: home.x, y: home.y, z: 1 }, unit = { x: home.x, y: home.y }, target = null, here = home;
  var view = { w: 0, h: 0, dpr: 1 }, queued = false, last = 0, fitted = false;

  function toScreen(x, y) { return { x: (x - cam.x) * cam.z + view.w / 2, y: (y - cam.y - lift(x, y)) * cam.z + view.h / 2 }; }
  function toWorld(sx, sy) { return { x: (sx - view.w / 2) / cam.z + cam.x, y: (sy - view.h / 2) / cam.z + cam.y }; }

  function resize() {
    view.dpr = Math.min(2, window.devicePixelRatio || 1);
    view.w = canvas.clientWidth; view.h = canvas.clientHeight;
    canvas.width = Math.round(view.w * view.dpr); canvas.height = Math.round(view.h * view.dpr);
    if (!fitted) { fitted = true; cam.z = Math.max(0.42, Math.min(1.2, Math.min(view.w, view.h) / 1300)); }
    draw();
  }

  function drawPlace(p) {
    var s = toScreen(p.x, p.y), on = p === here && !target;
    ctx.fillStyle = on ? C.id : C.bg; ctx.strokeStyle = on ? C.id : C.ink; ctx.lineWidth = 1.5;
    ctx.fillRect(s.x - 5, s.y - 5, 10, 10); ctx.strokeRect(s.x - 5, s.y - 5, 10, 10);
    if (cam.z < 0.42 && !on) return;
    ctx.font = '500 13px "Zen Kaku Gothic New", sans-serif';
    label(p.title.length > 34 ? p.title.slice(0, 33) + '…' : p.title, s.x, s.y + 22, C.ink);
  }

  function drawCity(c) {
    var s = toScreen(c.x, c.y);
    ctx.font = '500 12px "JetBrains Mono", monospace';
    label(c.name.split('').join(' '), s.x, s.y - 78 * Math.max(0.6, cam.z), C.soft);
  }

  function label(text, x, y, fill) {                            // text with a halo, readable on any terrain
    ctx.textAlign = 'center'; ctx.lineJoin = 'round';
    ctx.strokeStyle = C.bg; ctx.lineWidth = 4; ctx.strokeText(text, x, y);
    ctx.fillStyle = fill; ctx.fillText(text, x, y);
  }

  function drawUnit() {
    var s = toScreen(unit.x, unit.y);
    if (target) {
      var t = toScreen(target.x, target.y);
      ctx.setLineDash([4, 6]); ctx.strokeStyle = C.id; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(t.x, t.y); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(s.x, s.y + 3, 9, 4, 0, 0, 7); ctx.fill();
    ctx.fillStyle = C.id; ctx.beginPath();
    ctx.moveTo(s.x, s.y - 20); ctx.lineTo(s.x + 8, s.y - 8); ctx.lineTo(s.x, s.y - 3); ctx.lineTo(s.x - 8, s.y - 8); ctx.closePath(); ctx.fill();
  }

  function draw() {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, view.w, view.h);
    ctx.imageSmoothingEnabled = cam.z * RES < 0.5;
    ctx.drawImage(terrain, view.w / 2 - cam.x * cam.z, view.h / 2 - cam.y * cam.z, W * cam.z, W * cam.z);
    data.cities.forEach(drawCity);
    data.places.forEach(drawPlace);
    drawUnit();
  }

  function frame(now) {
    queued = false;
    var dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (target) step(dt);
    draw();
    if (target) request();
  }
  function request() { if (!queued) { queued = true; requestAnimationFrame(frame); } }

  // --- moving -----------------------------------------------------------------------------
  function step(dt) {
    var dx = target.x - unit.x, dy = target.y - unit.y, d = Math.hypot(dx, dy), v = 420 * dt;
    if (still || d <= v) { unit.x = target.x; unit.y = target.y; follow(); arrive(); return; }
    unit.x += dx / d * v; unit.y += dy / d * v;
    follow();
  }

  // RTS camera: it stays put, but slides along when the cursor nears the edge of the screen
  function follow() {
    var s = toScreen(unit.x, unit.y), mx = view.w * 0.2, my = view.h * 0.2;
    if (s.x < mx) cam.x -= (mx - s.x) / cam.z; else if (s.x > view.w - mx) cam.x += (s.x - view.w + mx) / cam.z;
    if (s.y < my) cam.y -= (my - s.y) / cam.z; else if (s.y > view.h - my) cam.y += (s.y - view.h + my) / cam.z;
  }

  function arrive() {
    here = target.place || null;
    target = null;
    showCard(here);
  }

  function goTo(x, y, place) {
    x = Math.max(CELL, Math.min(W - CELL, x)); y = Math.max(CELL, Math.min(W - CELL, y));
    target = { x: x, y: y, place: place || null };
    showCard(null);
    last = 0; request();
  }

  function showCard(p) {
    card.hidden = !p;
    if (!p) return;
    card.querySelector('.mc-meta').textContent = (p.id ? p.id + ' · ' : '') + p.city + (p.conf ? ' · [' + p.conf + ']' : '');
    card.querySelector('.mc-title').textContent = p.title;
    card.querySelector('a').href = p.href;
  }

  function placeAt(sx, sy) {
    var best = null, bestD = 22;
    data.places.forEach(function (p) {
      var s = toScreen(p.x, p.y), d = Math.hypot(s.x - sx, s.y - sy);
      if (d < bestD) { best = p; bestD = d; }
    });
    return best;
  }

  function tap(sx, sy) {
    var p = placeAt(sx, sy);
    if (p) return goTo(p.x, p.y, p);
    var w = toWorld(sx, sy);
    goTo(w.x, w.y + lift(w.x, w.y), null);
  }

  // --- input: drag to pan, tap to move, wheel / pinch / buttons to zoom ---------------------
  function zoomAt(factor, sx, sy) {
    var before = toWorld(sx, sy);
    cam.z = Math.max(0.3, Math.min(3, cam.z * factor));
    var after = toWorld(sx, sy);
    cam.x = Math.max(0, Math.min(W, cam.x + before.x - after.x));
    cam.y = Math.max(0, Math.min(W, cam.y + before.y - after.y));
    request();
  }

  var pointers = new Map(), moved = 0, pinch = 0;
  canvas.addEventListener('pointerdown', function (e) {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (pointers.size === 1) moved = 0;
    pinch = 0;
  });
  canvas.addEventListener('pointermove', function (e) {
    var p = pointers.get(e.pointerId);
    if (!p) return;
    var dx = e.offsetX - p.x, dy = e.offsetY - p.y;
    p.x = e.offsetX; p.y = e.offsetY;
    if (pointers.size === 2) {
      var pts = Array.from(pointers.values()), d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinch) zoomAt(d / pinch, (pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2);
      pinch = d; moved = 99; return;
    }
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 6) {
      cam.x = Math.max(0, Math.min(W, cam.x - dx / cam.z));
      cam.y = Math.max(0, Math.min(W, cam.y - dy / cam.z));
      request();
    }
  });
  function release(e) {
    if (pointers.size === 1 && moved <= 6 && e.type === 'pointerup') tap(e.offsetX, e.offsetY);
    pointers.delete(e.pointerId);
    pinch = 0;
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('wheel', function (e) { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
  document.getElementById('zoom-in').addEventListener('click', function () { zoomAt(1.3, view.w / 2, view.h / 2); });
  document.getElementById('zoom-out').addEventListener('click', function () { zoomAt(1 / 1.3, view.w / 2, view.h / 2); });

  // the places list is the keyboard and screen reader way around the same map
  document.querySelectorAll('[data-place]').forEach(function (b) {
    b.addEventListener('click', function () {
      var p = data.places[+b.getAttribute('data-place')];
      cam.x = (cam.x + p.x) / 2; cam.y = (cam.y + p.y) / 2;
      goTo(p.x, p.y, p);
    });
  });

  window.addEventListener('resize', resize);
  if (document.fonts) document.fonts.ready.then(draw);
  resize();
  showCard(here);
})();
