// Light/dark switch: a light switch click, the choice kept in localStorage.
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
