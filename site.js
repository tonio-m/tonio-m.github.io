// Site script. Light/dark switch: a light switch click, the choice kept in localStorage.
// The <head> of every page applies a saved choice before first paint.
(function () {
  var root = document.documentElement, sw = document.querySelector('.sw');

  // Wall light switch, CC0: freesound.org/s/440499 (ChrisTutorials).
  // The click lands ~120ms in, so playback skips the lead-in.
  var snd = new Audio('/switch.mp3');
  snd.volume = 0.6;

  function click() {
    try { snd.currentTime = 0.12; snd.play().catch(function () {}); } catch (e) {}
  }

  function label() {
    var text = root.classList.contains('lt') ? 'Switch to dark mode' : 'Switch to light mode';
    sw.setAttribute('aria-label', text);
    sw.title = text;
  }

  sw.addEventListener('click', function () {
    click();
    var light = root.classList.toggle('lt');
    try { localStorage.setItem('theme', light ? 'lt' : 'dk'); } catch (e) {}
    label();
    sw.classList.add('press');
    setTimeout(function () { sw.classList.remove('press'); }, 110);
  });
  label();
})();

// Home: the town map is fetched when it is about to come into view.
(function () {
  var town = document.getElementById('town');
  if (!town) return;
  new IntersectionObserver(function (seen, watch) {
    if (!seen[seen.length - 1].isIntersecting) return;
    watch.disconnect();
    var s = document.createElement('script');
    s.src = '/town.js';
    document.body.appendChild(s);
  }, { rootMargin: '300px' }).observe(town);
})();

// Admin mode: pasting the admin token anywhere on the site (outside a text field) unlocks
// the editor. The token is checked by the server, then kept in this browser until "Lock".
(function () {
  var TOKEN = /^[A-Za-z0-9_-]{32,64}$/;

  function loadAdmin() {
    if (document.getElementById('adm-js')) return;
    var s = document.createElement('script');
    s.id = 'adm-js';
    s.src = '/admin.js';
    document.body.appendChild(s);
  }

  try { if (localStorage.getItem('admin')) loadAdmin(); } catch (e) {}

  document.addEventListener('paste', function (e) {
    if (e.target.closest && e.target.closest('textarea, input, [contenteditable]')) return;
    var text = ((e.clipboardData || window.clipboardData).getData('text') || '').trim();
    if (!TOKEN.test(text)) return;
    fetch('/admin/api/check', { method: 'POST', headers: { 'X-Admin-Token': text } }).then(function (r) {
      if (!r.ok) return;
      try { localStorage.setItem('admin', text); } catch (err) {}
      loadAdmin();
    }).catch(function () {});
  });
})();
