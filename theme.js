// Light/dark switch: a pull-chain click sound, the choice kept in localStorage.
// The <head> of every page applies a saved choice before first paint.
(function () {
  var root = document.documentElement, sw = document.querySelector('.sw'), ac;

  function click(t0, vol) {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      var n = Math.floor(ac.sampleRate * 0.025), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 5);
      var src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
      src.buffer = buf; f.type = 'bandpass'; f.frequency.value = 3200; f.Q.value = 1.4; g.gain.value = vol;
      src.connect(f); f.connect(g); g.connect(ac.destination);
      src.start(ac.currentTime + t0);
    } catch (e) {}
  }

  function label() {
    var text = root.classList.contains('lt') ? 'Switch to dark mode' : 'Switch to light mode';
    sw.setAttribute('aria-label', text);
    sw.title = text;
  }

  sw.addEventListener('click', function () {
    click(0, 0.8); click(0.09, 0.35);
    var light = root.classList.toggle('lt');
    try { localStorage.setItem('theme', light ? 'lt' : 'dk'); } catch (e) {}
    label();
    sw.classList.add('press');
    setTimeout(function () { sw.classList.remove('press'); }, 110);
  });
  label();
})();
