// The town on the home page: every essay, the about page and the CV as buildings along one road.
// Loaded by site.js when it is about to come into view. The list of pages is written into the page by build.py (town_data).
// Plain 2D canvas, no libraries. It lives in a shadow root so its styles and the site's stay apart.
(() => {
const root = document.getElementById('town').attachShadow({ mode: 'open' });
root.innerHTML = `<style>
:host{--bar:var(--pan);--red:#c4573f;display:block;font-size:16px;line-height:1.4}
*{box-sizing:border-box}
#viewer{width:100%}
.trim{height:20px;border-top:2px solid var(--ink);background:radial-gradient(circle at 12px 5px,var(--ink) 1.8px,transparent 2.3px),radial-gradient(circle at 26px 5px,var(--ink) 1.8px,transparent 2.3px),radial-gradient(circle at 19px 12px,var(--ink) 1.8px,transparent 2.3px);background-size:52px 20px;background-repeat:round no-repeat}
.trim.low{transform:scaleY(-1)}
.trim+#map{margin-top:4px}
#gl{image-rendering:pixelated}
#map{position:relative;width:100%;aspect-ratio:1;overflow:hidden;background:#b0b899;color:#3d3a33;touch-action:none;user-select:none;-webkit-user-select:none;cursor:crosshair}
#map.drag{cursor:grabbing}#map.hot{cursor:pointer}
canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
button,a.go{font:inherit;color:inherit;background:none;border:0;border-radius:0;padding:0 12px;min-height:44px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:8px;white-space:nowrap}
button:hover,a.go:hover,button[aria-pressed=true]{background:var(--ink);color:var(--bar)}
:focus-visible{outline:2px solid var(--red);outline-offset:2px}
#bar{flex:none;display:flex;align-items:center;gap:4px;margin:4px 0 12px;padding:4px 6px 4px 12px;background:var(--bar);border-left:12px solid var(--ink);box-shadow:3px 3px 0 var(--line)}
#bar b{font-size:18px;font-weight:500;margin:0 auto 0 0;letter-spacing:.04em;white-space:nowrap}
#kin{position:absolute;left:8px;bottom:8px;max-width:calc(100% - 16px);padding:3px 8px;background:#dcd6bde6;color:#3d3a33;font-size:12px;line-height:1.3;cursor:auto}
#kin p{margin:2px 0 0;color:#625e51}
#kin button{display:block;max-width:100%;min-height:26px;padding:0;font-size:12px;text-align:left;overflow:hidden;text-overflow:ellipsis}#kin button:hover{background:none;color:#a63f29;text-decoration:underline}
#pop{position:absolute;left:0;top:0;width:max-content;max-width:min(260px,calc(100% - 16px));padding:8px 10px 10px;background:#dcd6bd;color:#3d3a33;border:1.5px solid #3d3a33;box-shadow:3px 3px 0 #3d3a3366;text-decoration:none;cursor:pointer;touch-action:manipulation}
#pop small,#pop b{display:block}#pop small{font-size:12px;color:#625e51}#pop b{font-size:16px;font-weight:500;line-height:1.25;margin:1px 0 8px}
#pop span{display:inline-block;padding:5px 12px;background:#3d3a33;color:#dcd6bd;font-size:14px}#pop:hover span{background:#c4573f}
#compass{color:var(--ink);position:absolute;right:8px;top:8px;width:44px;height:44px;padding:0;justify-content:center;background:var(--bar)}
#compass svg{width:26px;height:26px}
[hidden]{display:none!important}
@media(max-width:480px){#bar{padding-left:8px;gap:0;border-left-width:7px}#bar b{font-size:15px}button{padding:0 9px;font-size:14px}}
</style>
<div id="viewer">
<div class="trim" aria-hidden="true"></div>
<div id="bar"><b>Map</b></div>
<div id="map" aria-label="Map: click a place to travel there, drag to look around, scroll or pinch to zoom">
  <canvas id="gl"></canvas><canvas id="ui"></canvas>
  <button id="compass" aria-label="Reset the view angle" title="Reset the view angle"><svg viewBox="-12 -12 24 24" aria-hidden="true"><path d="M0-11 4.5 0H-4.5Z" fill="#d9694f"/><path d="M0 11 4.5 0H-4.5Z" fill="currentColor"/></svg></button>
  <a id="pop" aria-live="polite" hidden><small></small><b></b><span></span></a>
  <div id="kin" hidden></div>
</div>
<div class="trim low" aria-hidden="true"></div>
</div>`;
const N = 512, H = 12;                    // map is N x N cells, H cells tall
const SPEED = 15, TURN = 1.5;             // travel in cells per second; how fast the camera swings round
const ZMIN = 5, ZMAX = 44, PIX = 2;      // PIX: screen pixels per drawn pixel
const ISO = Math.asin(Math.sqrt(1 / 3));  // true isometric tilt
let tilt, SP, CP;
const setTilt = a => { tilt = Math.max(.5, Math.min(1.48, a)); SP = Math.sin(tilt); CP = Math.cos(tilt); };
setTilt(ISO);
let yaw = Math.PI / 4, C = Math.cos(yaw), S = Math.sin(yaw);
const setYaw = a => { yaw = a; C = Math.cos(a); S = Math.sin(a); };
const turnTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));   // shortest way round
const $ = s => root.querySelector(s);
const map = $('#map'), glc = $('#gl'), uic = $('#ui'), ctx = uic.getContext('2d'), pop = $('#pop');

/* ---- terrain: Perlin noise, stepped into blocks ---- */
const hash = (x, y) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const { VOX, TILE, bake, KINDS, halfOf } = (() => {
/* ---- objects: small voxel models written as functions, baked into horizontal slices ---- */
const VOX = 8, TILE = 64;                  // voxels per map cell; slice size in the atlas
const PAL = ['', '#454030', '#68603f', '#8b8658', '#cfc9a8', '#e6e0c0', '#b0ab8a', '#808c4b', '#73994f', '#a3b35c', '#dfe8c0', '#9ab091', '#647157', '#c4573f', '#8d6f4e', '#a9b5a0', '#55604a', '#bfb48a', '#7a7460', '#d9a441'];
const [_, DARK, BROWN, TAN, CREAM, PALE, STONE, OLIVE, LEAF, LIME, TIP, TEAL, SLATE, RED_, CLAY, TIN, MOSS, SAND, ASH, AMBER] = PAL.keys();
const { abs, min, max, hypot, floor } = Math;
const rnd = (x, y, z = 0) => hash(x * 7 + z * 131 + 500, y * 13 + z * 17 + 900);
const box = (x, y, a, b) => abs(x) < a && abs(y) < b;
const edge = (x, y, a, b) => box(x, y, a, b) && !box(x, y, a - 1, b - 1);
const mod = (a, n) => (a % n + n) % n;
// a wall with windows; storey is the floor height in voxels
const wall = (x, y, z, a, b, c, storey = 11) => { if (!box(x, y, a, b)) return 0; const u = abs(x) > a - 1 ? y : x; return edge(x, y, a, b) && mod(z, storey) > 4 && mod(z, storey) < 9 && mod(floor(u) + 60, 8) > 1 && mod(floor(u) + 60, 8) < 6 && abs(u) < (abs(x) > a - 1 ? b : a) - 2 ? DARK : c; };
const gable = (x, y, z, a, b, c) => z >= 0 && abs(x) < a && abs(y) < b - z * 1.1 ? c : 0;
const MODELS = {                           // name: [half width, height, (x, y, z) => colour]
  hall: [22, 58, (x, y, z) => {            // town hall: clock tower and flag
    if (z < 2) return box(x, y, 21, 15) ? STONE : 0;
    if (box(x, y, 6, 6) && z < 42) return z > 30 && z < 38 && edge(x, y, 6, 6) && (abs(x) < 3 || abs(y) < 3) ? PALE : z > 39 ? BROWN : CREAM;
    if (z >= 42 && z < 49) return box(x, y, 7 - (z - 42), 7 - (z - 42)) ? CLAY : 0;
    if (z >= 49) return hypot(x, y) < 1 ? DARK : z > 52 && abs(y) < .6 && x > 0 && x < 8 ? RED_ : 0;
    return z < 18 ? wall(x, y, z - 2, 18, 11, SAND, 16) : z < 20 ? (box(x, y, 19, 12) ? BROWN : 0) : gable(x, y, z - 20, 18, 11, CLAY);
  }],
  flats: [16, 62, (x, y, z) => {           // apartment block: buying property
    if (z > 55) return box(x + 7, y - 5, 4, 4) && z < 60 ? TIN : hypot(x - 7, y + 5) < 1 ? DARK : 0;
    if (z > 53) return edge(x, y, 14, 12) ? PALE : 0;
    if (abs(x) < 10 && y >= 12 && y < 15 && mod(z, 11) < 4) return mod(z, 11) < 1 || y > 13.5 ? TEAL : 0;
    return wall(x, y, z, 14, 12, z < 11 ? CLAY : PALE);
  }],
  diner: [20, 40, (x, y, z) => {           // a diner with a giant bowl on the roof
    if (z < 14) return wall(x, y, z, 17, 12, CREAM, 14) || (z === 11 && y >= 12 && y < 17 && abs(x) < 16 ? (mod(floor(x), 6) < 3 ? RED_ : PALE) : 0);
    if (z < 16) return box(x, y, 18, 13) ? BROWN : 0;
    if (z < 19) return hypot(x, y) < 4 ? DARK : 0;
    if (z < 31) { const r = 4 + Math.sqrt(z - 19) * 2.6, d = hypot(x, y); return d < r ? (z > 27 && d < r - 2 ? (z < 30 ? (rnd(floor(x / 2), floor(y / 2)) > .6 ? LIME : AMBER) : 0) : z > 24 && z < 27 ? RED_ : PALE) : 0; }
    return 0;
  }],
  cottage: [18, 38, (x, y, z) => {         // grandma's kitchen
    if (abs(x - 9) < 2.5 && abs(y + 4) < 2.5 && z > 12 && z < 32) return z > 29 ? DARK : CLAY;
    if (z < 13) return (abs(x) < 2.6 && y > 10 && y < 12 && z < 9 ? BROWN : 0) || wall(x, y, z, 14, 12, PALE, 13) || (z < 3 && y >= 12 && y < 15 && abs(x) > 4 && abs(x) < 14 ? (z > 1 ? (rnd(floor(x), floor(y)) > .5 ? RED_ : LIME) : LEAF) : 0);
    return gable(x, y, z - 13, 16, 15, (z & 3) < 1 ? BROWN : TAN);
  }],
  depot: [30, 62, (x, y, z) => {           // container yard and crane: kubernetes
    const k = [[-14, -9, 0, TEAL], [-14, 0, 0, CLAY], [-14, 9, 0, SLATE], [-14, -4, 9, AMBER], [-14, 5, 9, TEAL], [-14, 0, 18, CLAY]];
    for (const [a, b, c, col] of k) if (z >= c && z < c + 8 && box(x - a, y - b, 11, 4)) return z < c + 7 && mod(floor(x), 3) === 0 && edge(x - a, y - b, 11, 4) ? DARK : col;
    const X = abs(x - 14), Y = abs(y);
    if (z < 48 && X < 4 && Y < 4) return (X > 2.9 && Y > 2.9) || (X > 2.9 && abs(mod(z, 8) - (y + 4)) < 1) || (Y > 2.9 && abs(mod(z, 8) - (x - 10)) < 1) ? AMBER : 0;
    if (z >= 48 && z < 53) return (Y < 2 && x > -28 && x < 26 && (z < 49 || z > 51 || mod(floor(x), 5) < 1)) ? AMBER : X < 3 && Y < 3 ? DARK : 0;
    return z > 28 && z < 48 && hypot(x + 14, y) < .8 ? DARK : 0;
  }],
  academy: [24, 40, (x, y, z) => {         // columns and a pediment: certification notes
    if (z < 5) return box(x, y, 22 - (z >> 1), 17 - (z >> 1)) ? STONE : 0;
    if (z < 23) return box(x, y, 14, 9) ? (y > 7.5 && abs(x) < 3 && z < 16 ? DARK : CREAM) : hypot(mod(x, 7) - 3.5, abs(y) - 12) < 1.7 && abs(x) < 19 ? PALE : hypot(abs(x) - 17.5, mod(y + 3.5, 7) - 3.5) < 1.7 && abs(y) < 12 ? PALE : 0;
    if (z < 26) return box(x, y, 20, 14) ? CREAM : 0;
    return gable(y, x, z - 26, 14, 20, SLATE) && abs(x) < 20 - (z - 26) * 1.7 ? SLATE : 0;
  }],
  scaffold: [18, 40, (x, y, z) => {        // a house left for later: our interpretation of effort
    const top = 12 + 14 * rnd(floor((x + y) / 5), 3);
    if (box(x, y, 12, 10)) return edge(x, y, 12, 10) || edge(x, y, 11, 9) ? (z < top ? (mod(z, 4) < 1 ? STONE : CLAY) : 0) : z < 1 ? SAND : 0;
    const px = mod(floor(x) + 60, 8) === 0, py = mod(floor(y) + 60, 8) === 0, ring = edge(x, y, 16, 14);
    if (ring && z < 34 && (px && abs(y) > 12 || py && abs(x) > 14)) return DARK;
    return z < 32 && z > 3 && mod(z, 10) === 9 && box(x, y, 16, 14) && !box(x, y, 13, 11) ? TAN : 0;
  }],
  radio: [18, 64, (x, y, z) => {           // listening station: language and reading
    if (z < 13 && box(x + 5, y, 11, 10)) return wall(x + 5, y, z, 11, 10, z > 11 ? BROWN : TIN, 13);
    const s = max(1.4, 5 - z / 14), X = abs(x - 11), Y = abs(y);
    if (X < s && Y < s) return (X > s - 1.2 && Y > s - 1.2) || (mod(z, 7) < 1 && (X > s - 1.2 || Y > s - 1.2)) || abs(mod(z, 7) / 7 * s * 2 - (x - 11 + s)) < .7 && Y > s - 1.2 ? (floor(z / 10) & 1 ? PALE : RED_) : 0;
    const r = z - 13; if (z >= 13 && z < 23 && hypot(x + 6, y) < r * .9 && hypot(x + 6, y) > r * .9 - 1.8) return PALE;
    return z >= 13 && z < 21 && hypot(x + 6, y) < 1 ? DARK : 0;
  }],
  tower: [14, 62, (x, y, z) => {           // the water tower
    const X = abs(x), Y = abs(y), d = hypot(x, y), s = 10 - z / 12;
    if (z < 34) return (abs(X - s) < 1 && abs(Y - s) < 1) || (mod(z, 11) < 1 && (abs(X - s) < 1 && Y < s || abs(Y - s) < 1 && X < s)) || ((abs(Y - s) < .7 && abs(X - abs(mod(z, 22) - 11) / 11 * s) < .8) || (abs(X - s) < .7 && abs(Y - abs(mod(z, 22) - 11) / 11 * s) < .8)) ? BROWN : d < 1.2 ? DARK : 0;
    if (z < 36) return d < 13 ? DARK : 0;
    if (z < 53) return d < 11 ? (mod(z, 6) < 1 ? BROWN : z > 41 && z < 47 ? PALE : TAN) : z < 40 && d > 12 && d < 13 && (z === 39 || mod(floor(Math.atan2(y, x) * 5), 2) === 0) ? DARK : 0;
    return d < 12 - (z - 53) * 1.6 ? CLAY : 0;
  }],
  birch: [10, 46, (x, y, z) => { const d = hypot(x, y); if (z < 34 && d < 1.3) return rnd(floor(x), z >> 1) > .7 ? DARK : PALE; const r = z < 22 ? 0 : 8.5 * Math.sqrt(max(0, 1 - ((z - 33) / 12) ** 2)); return d < r - 2.4 * rnd(floor(x / 2), floor(y / 2), z >> 2) ? (rnd(floor(x / 2), floor(y / 2), z >> 1) > .82 ? LIME : LEAF) : 0; }],
  canopy: [31, 44, (x, y, z) => { const d = hypot(x, y); if (z < 26 && d < 3) return BROWN; if (z < 24) return 0; const a = Math.atan2(y, x), r = (26 + 3 * Math.sin(a * 5) + 2 * Math.sin(a * 11 + 2)) * Math.sqrt(max(0, 1 - ((z - 26) / 17) ** 2)); return d < r - 2 * rnd(floor(x / 2), floor(y / 2), z >> 2) ? OLIVE : 0; }],
  bush: [9, 12, (x, y, z) => hypot(x, y, (z - 3) * 1.1) < 7.5 - 2.5 * rnd(floor(x / 2), floor(y / 2), z >> 1) ? (z > 5 && rnd(floor(x / 2), floor(y / 2)) > .55 ? LIME : LEAF) : 0],
  grass: [15, 11, (x, y, z) => { const q = rnd(floor(x), floor(y)); return q > .8 && hypot(x, y * 1.3) < 8 + 6 * rnd(floor(x / 4), floor(y / 4)) && z < 3 + q * 7 ? (z > q * 7 + 1 ? TIP : LIME) : 0; }],
  rock: [6, 7, (x, y, z) => hypot(x, y * 1.3, z * 1.2) < 5.4 - rnd(floor(x / 3), floor(y / 3)) ? TIN : 0],
  pole: [14, 60, (x, y, z) => hypot(x, y) < 1.2 ? DARK : (z === 48 || z === 55) && abs(y) < 1 && abs(x) < 12 ? BROWN : (z === 49 || z === 56) && abs(y) < 1 && (abs(abs(x) - 11) < 1 || abs(abs(x) - 6) < 1) ? TIP : 0],
  lamp: [10, 38, (x, y, z) => hypot(x, y) < 1 ? DARK : z === 37 && abs(y) < 1 && x > 0 && x < 9 ? DARK : z === 36 && abs(y) < 1.6 && x > 5 && x < 9 ? PALE : 0],
  truck: [20, 20, (x, y, z) => {
    if (z < 6 && abs(abs(y) - 7) < 1.6 && (hypot(abs(x + 1) - 11, z - 3) < 3.4)) return DARK;
    if (z < 3) return 0; if (z < 5) return box(x, y, 18, 6) ? DARK : 0;
    if (x > 8) return box(x - 13, y, 5, 8) && z < (x > 14 ? 10 : 16) ? (z > 10 && z < 14 && (x > 12.9 || abs(y) > 7) ? DARK : TAN) : 0;
    return x < 7 && box(x + 6, y, 12, 8) && z < 18 ? (z > 15 && !box(x + 6, y, 12, 7) ? 0 : TIN) : 0;
  }],
  fence: [16, 9, (x, y, z) => abs(y) < 1 && (mod(floor(x) + 40, 10) < 2 || z === 4 || z === 7) ? BROWN : 0],
  rail: [16, 7, (x, y, z) => abs(y) < 1.2 && (z > 3 || mod(floor(x) + 40, 10) < 2) ? (z > 3 ? TEAL : DARK) : 0],
};
// Ordinary buildings for new essays. Name: "~kind#level#wall#roof": one kind comes in many heights and colours.
const WALLS = [PALE, CREAM, SAND, CLAY, TIN, TEAL, STONE, TAN], ROOFS = [CLAY, BROWN, SLATE, TAN, TEAL, MOSS];
const door = (x, y, z, b, h = 9) => abs(x) < 2.5 && y > b - 1 && y < b + .6 && z < h ? DARK : 0;
const TOWN = {
  house: (T, a, b) => { const H = T * .45 + 5; return [17, H + 20 | 0, (x, y, z) => door(x, y, z, 11) || (box(x - 7, y + 3, 2, 2) && z > H && z < H + 16 ? CLAY : z < H ? wall(x, y, z, 13, 11, a, 12) : gable(x, y, z - H, 15, 14, (z & 3) < 1 ? BROWN : b))]; },
  villa: (T, a, b) => { const H = T * .4 + 6; return [19, H + 18 | 0, (x, y, z) => { if (z < H) return door(x - 7, y, z, 4) || wall(x + 0, y + 6, z, 16, 9, a, 12) || (x < 0 && wall(x + 8, y - 4, z, 8, 11, a, 12)) || 0; return gable(x, y + 6, z - H, 18, 12, b) || (x < 2 && gable(y - 4, x + 8, z - H, 13, 11, b)); }]; },
  row: (T, a, b) => { const H = T * .6 + 8; return [20, H + 13 | 0, (x, y, z) => { const i = floor((x + 18) / 12), u = mod(x + 18, 12) - 6, h = H - [0, 4, 2][i] || H; if (abs(x) > 18) return 0; const c = [a, b, PALE][i]; if (z < h) return abs(u + 2) < 1.6 && y > 9 && z < 8 && y < 10.6 ? DARK : box(u, y, 6, 10) ? (y > 9 && mod(z, 11) > 4 && mod(z, 11) < 9 && abs(abs(u) - 3) < 1.2 && z > 9 ? DARK : c) : 0; return gable(y, u, (z - h) * .8, 10, 6.4, i === 1 ? SLATE : BROWN); }]; },
  shop: (T, a, b) => { const H = T * .5 + 12; return [18, H + 9 | 0, (x, y, z) => { if (y > 11 && y < 16 && z === 10 && abs(x) < 14) return mod(floor(x) + 60, 6) < 3 ? b : PALE; if (y > 10 && y < 12 && z > 1 && z < 9 && abs(x) < 12 && mod(floor(x) + 60, 8) > 0) return abs(x) < 2 ? DARK : TEAL; if (y > 9 && y < 12 && z >= H && z < H + 7 && abs(x) < 9) return z > H + 1 && z < H + 5 && abs(x) < 7 && mod(floor(x) + 60, 3) ? PALE : b; return z < H ? wall(x, y, z, 14, 12, a, 12) : z < H + 2 && edge(x, y, 14, 12) ? STONE : 0; }]; },
  flat: (T, a, b) => { const H = T * 1.15 + 14; return [16, H + 8 | 0, (x, y, z) => { if (z >= H + 2) return box(x + 6, y - 3, 4, 3) && z < H + 7 ? TIN : hypot(x - 8, y + 6) < 1 ? DARK : 0; if (z >= H) return edge(x, y, 13, 12) ? PALE : 0; if (y >= 12 && y < 14.5 && abs(abs(x) - 6) < 4 && z > 11 && mod(z, 11) < 3) return y > 13.4 || mod(z, 11) < 1 ? b : 0; return door(x, y, z, 12) || wall(x, y, z, 13, 12, z < 11 ? b : a); }]; },
  office: (T, a, b) => { const H = T * 1.6 + 14; return [16, H + 4 | 0, (x, y, z) => { const s = z < 8 ? 14 : z < H * .7 ? 12 : 9; if (z >= H) return edge(x, y, 5, 5) ? DARK : 0; return box(x, y, s, s) ? (z < 8 ? (y > 13 && mod(floor(x) + 60, 5) ? DARK : STONE) : mod(z, 6) < 2 ? a : SLATE) : 0; }]; },
  church: (T, a, b) => [17, T + 40, (x, y, z) => { const H = T * .3 + 12, S = T + 14; if (box(x, y - 9, 5, 5)) return z < S ? (z > S - 9 && z < S - 3 && edge(x, y - 9, 5, 5) && (abs(x) < 2 || abs(y - 9) < 2) ? DARK : door(x, y, z, 14) || a) : 0; if (z >= S) { const r = 5.5 - (z - S) * .33; return box(x, y - 9, r, r) ? b : z > S + 15 && z < S + 24 && abs(y - 9) < 1 && (abs(x) < 1 || (z === S + 20 && abs(x) < 3)) ? DARK : 0; } if (z < H) return box(x, y + 4, 9, 12) ? (abs(x) > 8 && mod(floor(y) + 60, 6) < 2 && z > 4 && z < H - 3 ? DARK : a) : 0; return gable(y + 4, x, (z - H) * .8, 13, 10, b); }],
  barn: (T, a, b) => [20, 36, (x, y, z) => { if (hypot(x - 14, y + 5) < 4.6) return z < 28 ? (mod(z, 7) < 1 ? STONE : TIN) : ball(x - 14, y + 5, z - 28, 4.6) ? b : 0; if (z < 13) return box(x + 5, y, 12, 11) ? (y > 10 && abs(x + 5) < 5 && z < 11 ? (abs(abs(x + 5) - z * .45) < .8 ? PALE : BROWN) : CLAY) : 0; const q = z - 13, w = q < 7 ? 12.5 - q * .6 : 8 - (q - 7) * 1.7; return abs(x + 5) < 13 && abs(y) < w ? b : 0; }],
  glasshouse: (T, a, b) => [18, 19, (x, y, z) => { const r = z < 9 ? 10 : 10 - (z - 9) * 1.1; if (!box(x, y, 15, r)) return 0; if (box(x, y, 14, r - 1)) return z < 6 && abs(abs(y) - 5) < 2.5 ? (rnd(floor(x / 2), floor(y / 2), z >> 1) > .5 ? LIME : LEAF) : 0; return mod(floor(x) + 60, 5) < 1 || z === 8 || z < 2 ? PALE : (floor(x + y + z) & 1 ? TEAL : 0); }],
  gas: (T, a, b) => [20, 26, (x, y, z) => { if (box(x, y + 9, 13, 6)) return z < 12 ? wall(x, y + 9, z, 13, 6, a, 12) : 0; if (z >= 15 && z < 18) return box(x, y - 5, 17, 8) ? (z === 16 ? b : PALE) : 0; if (abs(abs(x) - 12) < 1 && abs(y - 5) < 1 && z < 15) return STONE; if (abs(abs(x) - 5) < 1.6 && abs(y - 5) < 1.2 && z < 7) return z > 4 ? DARK : b; return 0; }],
  school: (T, a, b) => { const H = T * .3 + 16; return [22, H + 16 | 0, (x, y, z) => { if (abs(x) < 5 && abs(y - 4) < 6) return z < H + 8 ? (z > H + 2 && z < H + 6 && abs(x) < 2 && y > 9 ? DARK : door(x, y, z, 10) || a) : z < H + 13 && box(x, y - 4, 6 - (z - H - 8), 6 - (z - H - 8)) ? b : 0; if (z < H) return wall(x, y + 1, z, 20, 9, a, 11); return gable(x, y + 1, (z - H) * 1.5, 21, 11, b); }]; },
  works: (T, a, b) => [20, T + 26, (x, y, z) => { if (hypot(x - 14, y + 8) < 2.6 - z * .02) return z > T + 20 ? RED_ : mod(z, 12) < 2 ? BROWN : CLAY; const H = T * .3 + 11; if (z < H) return y > 9 && abs(x + 6) < 5 && z < 10 && y < 11 ? DARK : wall(x + 2, y, z, 15, 11, a, 13); const q = z - H; return box(x + 2, y, 15, 11) && q < mod(x + 17, 10) * .8 ? (mod(x + 17, 10) > 9 ? TEAL : b) : 0; }],
  tank: (T, a, b) => [17, 24, (x, y, z) => { for (const [u, v, h] of [[-7, -5, 21], [7, -4, 16], [0, 8, 12]]) if (hypot(x - u, y - v) < 6.4) return z < h ? (z === h - 4 ? b : a) : z < h + 2 && hypot(x - u, y - v) < 4 ? STONE : 0; return 0; }],
};
const townKind = name => { const [k, l, a, b] = name.slice(1).split('#'), d = TOWN[k](16 + l * 8, WALLS[a], ROOFS[b]); return MODELS[name] = [d[0], Math.ceil(d[1]), d[2]]; };
const modelOf = name => MODELS[name] || townKind(name), KINDS = Object.keys(TOWN);
const WALL = .8;                           // colour of a voxel with another on top of it: it can only be seen from the side
function bake(names) {
  const rgb = PAL.map(c => c && [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))), per = 32, size = TILE * per, sheet = [];
  const seen = new Map(), out = {}, fit = []; let count = 0;
  const store = t => {                     // identical slices (most of a wall) share one tile
    const key = t.join(''); if (seen.has(key)) return seen.get(key);
    let r = 1; for (let k = 0; k < TILE * TILE; k++) if (t[k]) r = max(r, abs((k & 63) - 31.5) + .5, abs((k >> 6) - 31.5) + .5); fit.push(r / VOX);
    const n = count++; sheet.push(t);
    seen.set(key, n); return n;
  };
  for (const name of new Set(names)) {
    const [half, tall, f] = modelOf(name);
    const R = min(32, half), raw = [];
    for (let z = 0; z < tall; z++) { const t = new Uint8Array(TILE * TILE); for (let y = 32 - R; y < 32 + R; y++) for (let x = 32 - R; x < 32 + R; x++) t[y << 6 | x] = f(x - 31.5, y - 31.5, z) || 0; raw.push(t); }
    const shade = new Uint8Array(TILE * TILE);
    raw.forEach((t, z) => { const s = min(z, 26); for (let k = 0; k < TILE * TILE; k++) if (t[k]) { const x = (k & 63) + floor(s * .45), y = (k >> 6) + floor(s * .2); if (x < 64 && y < 64) shade[y << 6 | x] = 63; } });
    const tiles = raw.map((t, z) => store(t.map((c, k) => c && raw[z + 1] && raw[z + 1][k] ? c + 64 : c)));
    while (raw.length && !raw[raw.length - 1].some(Boolean)) { raw.pop(); tiles.pop(); }
    out[name] = { tiles, shadow: store(shade), half: R / VOX, tall: raw.length / VOX };
  }
  const high = Math.ceil(count / per) * TILE, px = new Uint8ClampedArray(size * high * 4);   // one picture with every slice, as tall as needed
  sheet.forEach((t, n) => { const ox = n % per * TILE, oy = floor(n / per) * TILE; for (let k = 0; k < TILE * TILE; k++) if (t[k]) { const c = t[k] & 63, q = ((oy + (k >> 6)) * size + ox + (k & 63)) * 4; for (let i = 0; i < 3; i++) px[q + i] = c === 63 ? 0 : rgb[c][i] * (t[k] > 63 ? WALL : 1); px[q + 3] = 255; } });
  return { px, size, high, out, fit };
}
return { VOX, TILE, bake, KINDS, halfOf: name => modelOf(name)[0] / VOX };
})();
let ART;
const fade = t => t * t * t * (t * (t * 6 - 15) + 10), mix = (a, b, t) => a + (b - a) * t;
const GX = new Float32Array(65536), GY = new Float32Array(65536);   // gradients, looked up instead of recomputed
for (let i = 0; i < 65536; i++) { const r = hash(i & 255, i >> 8) * 6.2832; GX[i] = Math.cos(r); GY[i] = Math.sin(r); }
const grad = (i, j, u, v) => { const k = (j & 255) << 8 | i & 255; return GX[k] * u + GY[k] * v; };
function perlin(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  return mix(mix(grad(i, j, u, v), grad(i + 1, j, u - 1, v), fade(u)), mix(grad(i, j + 1, u, v - 1), grad(i + 1, j + 1, u - 1, v - 1), fade(u)), fade(v));
}
const height = new Float32Array(N * N), tint = new Float32Array(N * N), glow = new Uint8Array(N * N), kind = new Uint8Array(N * N); // kind: 1 road, 2 water
const fbm = (x, y) => perlin(x, y) + .5 * perlin(x * 2 + 7, y * 2) + .25 * perlin(x * 4, y * 4 + 3);
const near = new Float32Array(N * N), path = new Float32Array(N * N);
function stamp(field, x, y, rad, f) {
  for (let j = Math.max(0, y - rad | 0); j <= Math.min(N - 1, y + rad); j++) for (let i = Math.max(0, x - rad | 0); i <= Math.min(N - 1, x + rad); i++) {
    const d = f(i + .5 - x, j + .5 - y), k = j * N + i; if (d < field[k]) field[k] = d;
  }
}
function wander(a, b) {                                                        // a road that drifts with the noise
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy), n = Math.ceil(len / 2), out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = a.x + dx * t, y = a.y + dy * t, w = Math.sin(Math.PI * t) * Math.min(26, len * .3) * perlin(x / 38 + 50, y / 38) * 2;
    out.push([x - dy / len * w, y + dx / len * w]);
  }
  return out;
}
/* ---- who lives where ----
   Pages listed in LANDMARKS have a hand-made building and a fixed spot. Every other page gets one worked out from its
   address (slug): the kind of building, its colours and which free plot by the road it takes. Longer essays are taller.
   Plots are handed out oldest first, so a new essay never moves the ones already there. */
const LANDMARKS = {                        // page: [model, x along the road, side of the road, what it is]
  about: ['hall', 256, -1, 'town hall'], cv: ['~office#1#5#2', 263, -1, 'office tower'],
  'comprar-imoveis': ['flats', 243, -1, 'apartment block'], 'my-grandmas-90s-cookbook': ['cottage', 269, 1, 'cottage'],
  cumbuquismo: ['diner', 246, 1, 'the bowl diner'], 'dump-kubernetes-cka': ['depot', 283, -1, 'container yard'],
  'dump-anthropic-certified-architect': ['academy', 270, -1, 'academy'], 'our-interpretation-of-effort': ['scaffold', 257, 1, 'unfinished house'],
  'wip-about-syntax-highlighting': ['radio', 232, 1, 'listening station'],
};
const NAMES = { villa: 'villa', row: 'row of houses', flat: 'apartment block', works: 'workshop', gas: 'petrol station', tank: 'storage tanks' };
const MID = 257, RIVER = 208, TOWER = { x: 285, s: 1, half: 2 };
const seedOf = text => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; };
function settle(pages) {
  const taken = [TOWER], free = (x, s, half) => Math.abs(x - RIVER) > half + 11 && taken.every(o => o.s !== s || Math.abs(o.x - x) >= o.half + half + 1.4);
  for (const p of pages) if (LANDMARKS[p.slug]) { const [m, x, s, what] = LANDMARKS[p.slug]; taken.push(Object.assign(p, { m, x, s, what, half: halfOf(m) })); }
  let last = '';
  for (const p of pages) {
    if (p.m) continue;
    const seed = seedOf(p.slug), pick = (n, k) => Math.floor(hash(seed & 0xffff, (seed >>> 16) + k * 7919) * n);
    let kind = KINDS[pick(KINDS.length, 1)]; if (kind === last) kind = KINDS[(KINDS.indexOf(kind) + 1 + pick(KINDS.length - 1, 2)) % KINDS.length]; last = kind;
    const level = p.words < 300 ? 0 : p.words < 900 ? 1 : p.words < 2200 ? 2 : 3;
    p.m = `~${kind}#${level}#${pick(8, 3)}#${pick(6, 4)}`; p.half = halfOf(p.m); p.what = NAMES[kind] || kind;
    let best = 1e9;
    for (let x = 24; x < N - 24; x++) for (const s of [-1, 1]) {
      const cost = Math.abs(x - MID) + 5 * hash(seed & 0xffff, x * 2 + s); if (cost < best && free(x, s, p.half)) { best = cost; p.x = x; p.s = s; }
    }
    if (best === 1e9) p.x = 0; else taken.push(p);
  }
  return pages.filter(p => p.x);
}
const roadY = x => 256 + 7 * Math.sin((x - 250) / 26);
const side = new Uint8Array(N * N * 4);                                       // signed distance to the road, town light
let things = [];
function build(src) {
  things = []; const lo = Math.min(...src.map(p => p.x)) - 8, hi = Math.max(...src.map(p => p.x)) + 8, put = (m, x, y, a = 0) => things.push({ m, x, y, a, h: at(x, y) });
  const city = { name: 'tonio', x: MID, y: 256, r: 34, roads: [] };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = y * N + x, off = x + .5 - city.x, dx = off * 34 / Math.max(34, off < 0 ? MID - lo : hi - MID), dy = y + .5 - city.y;
    const d = near[k] = Math.hypot(dx, dy * 1.25) / (city.r * (1 + .3 * perlin(x / 14, y / 14)));
    const slope = 7 / 26 * Math.cos((x + .5 - 250) / 26), p = (y + .5 - roadY(x + .5)) / Math.hypot(1, slope);
    const bank = Math.abs(x - 208 - 9 * Math.sin(y / 23) - 5 * perlin(y / 17, 3));
    const e = fbm(x / 58 + 3, y / 58), rise = clamp((d - 1.15) * 3, 0, 1) * clamp((Math.abs(p) - 5) / 9, 0, 1) * clamp((bank - 8) / 9, 0, 1);
    let h = .5 + Math.max(0, Math.round((e * 6 + 1.2) * rise)); kind[k] = 0;
    if (bank < 5 && Math.abs(p) > 3) { h = 0; kind[k] = 2; }
    if (Math.abs(p) < 3) { h = .5; kind[k] = 1; }
    height[k] = h; tint[k] = perlin(x / 9, y / 9) > .22 ? 1 : 0;
    side[k * 4] = clamp(128 + p * 14, 0, 255); side[k * 4 + 1] = clamp((1.25 - d) / .5, 0, 1) * 255; side[k * 4 + 3] = 255;
    walk[k] = kind[k] === 2 ? 60 : kind[k] === 1 ? 1 : 1.6 + (h - .5) * (h - .5) * .6;
  }
  const nodes = src.map(p => {
    const M = ART.out[p.m], y = Math.round(roadY(p.x) + p.s * (M.half + 4.2));
    put(p.m, p.x, y, p.s > 0 ? Math.PI : 0); block(p.x, y, M.half * .8); return Object.assign(p, { city, y, h: .5 + M.tall });
  });
  function block(x, y, q) { for (let j = Math.floor(y - q); j <= y + q; j++) for (let i = Math.floor(x - q); i <= x + q; i++) walk[cell(i, j)] = 400; }
  for (const n of nodes) n.kin = n.like.map(s => nodes.find(o => o.slug === s)).filter(Boolean);
  put('tower', 285, roadY(285) + 9); block(285, roadY(285) + 9, 1.6);
  const lean = x => Math.atan(7 / 26 * Math.cos((x - 250) / 26));
  put('truck', 263, roadY(263) + 1.3, lean(263)); put('truck', 236, roadY(236) - 1.3, lean(236) + Math.PI);
  block(263, roadY(263) + 1.3, 1.4); block(236, roadY(236) - 1.3, 1.4);
  for (let x = 150 - 13 * Math.max(0, Math.ceil((170 - lo) / 13)); x < Math.max(370, hi + 20); x += 13) if (Math.abs(x - 206) > 8) put('pole', x, roadY(x) - 4, lean(x) + Math.PI / 2);
  for (let x = 233 - 14 * Math.max(0, Math.ceil((229 - lo) / 14)); x < Math.max(290, hi); x += 14) if (Math.abs(x + 4 - RIVER) > 12) put('lamp', x + 4, roadY(x + 4) + 3.6, lean(x) - Math.PI / 2);
  for (let x = 196; x < 219; x += 3.8) { put('rail', x, roadY(x) - 3, lean(x)); put('rail', x, roadY(x) + 3, lean(x)); }
  for (let i = 0; i < 5; i++) put('fence', 262.5 + i * 3.9, roadY(269) + 14.5);
  // woods, bushes and tall grass, thicker where the noise says so and never on something else
  const busy = (x, y, q) => things.some(o => Math.abs(o.x - x) < q && Math.abs(o.y - y) < q && Math.hypot(o.x - x, o.y - y) < q);
  const left = Math.min(152, lo - 60), wide = Math.max(362, hi + 60) - left;
  for (let i = 0; i < 5200 * wide / 210; i++) {
    const x = left + hash(i, 1) * wide, y = 256 + (hash(i, 2) - .5) * 190, k = cell(x, y), w = perlin(x / 24 + 40, y / 24) + .1, q = hash(i, 3), g = perlin(x / 11 + 80, y / 11);
    if (kind[k] || walk[k] > 99 || Math.abs(y - roadY(x)) < 4.6) continue;
    const wild = near[k] > 1.05;
    const m = wild && w > .2 && q < .16 ? 'canopy' : wild && w > .02 && q < .6 ? 'birch' : q < .72 ? 'grass' : q < .86 ? 'bush' : q < .9 ? 'rock' : 'birch';
    if (!wild && (m === 'birch' || q < .5)) { if (hash(i, 5) > .3) continue; }
    if (m === 'grass' && g < .12 || m === 'bush' && g > -.05 || m === 'rock' && q > .88) continue;
    if (m === 'canopy' && Math.abs(y - roadY(x)) < 8) continue;
    if (busy(x, y, m === 'canopy' ? 4.4 : m === 'birch' ? 1.9 : 1.5) || nodes.some(n => Math.hypot(n.x - x, n.y - y) < ART.out[n.m].half + (m === 'canopy' ? 5 : 1.2))) continue;
    if (Math.max(at(x + 1, y), at(x - 1, y), at(x, y + 1), at(x, y - 1)) !== at(x, y)) continue;
    put(m, x, y, hash(i, 4) * 6.28); if (m === 'birch' || m === 'canopy') walk[k] = 30;
  }
  return { cities: [city], nodes };
}
const walk = new Float32Array(N * N);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const at = (x, y) => x < 0 || y < 0 || x >= N || y >= N ? 0 : height[(y | 0) * N + (x | 0)];

/* ---- renderer, 2D canvas only: the ground is flat pictures turned and squashed to match the camera, one per terrace;
   each object is a ready-made picture of its slice stack, kept per angle and reused. ---- */
const gl = glc.getContext('2d', { alpha: false });
const PAGE = 1024, pool = { limit: 16, pages: [], spare: [], x: 0, y: 0, row: 0 };   // pictures share a few big sheets: phones choke on thousands of canvases
function trim() {                                                              // recycle the oldest sheets, only between frames
  while (pool.pages.length > pool.limit) {
    const c = pool.pages.shift(), g = c.getContext('2d'); for (const m of [sprites, recent]) for (const [k, v] of m) if (v.pic === c) m.delete(k);
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, PAGE, PAGE); pool.spare.push(c);
  }
}
function slot(w, h) {
  if (w > PAGE || h > PAGE) return { pic: newCanvas(w, h), x: 0, y: 0, w, h };
  if (pool.x + w > PAGE) { pool.x = 0; pool.y += pool.row + 1; pool.row = 0; }
  if (!pool.pages.length || pool.y + h > PAGE) { pool.pages.push(pool.spare.pop() || newCanvas(PAGE, PAGE)); pool.x = pool.y = pool.row = 0; }
  const s = { pic: pool.pages[pool.pages.length - 1], x: pool.x, y: pool.y, w, h }; pool.x += w + 1; pool.row = Math.max(pool.row, h); return s;
}
const newCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };
let atlas, mask, late = false;
function initGL() { atlas = newCanvas(ART.size, ART.high); atlas.getContext('2d').putImageData(new ImageData(ART.px, ART.size), 0, 0); }

// Ground: 64-cell squares painted the first time they are seen.
const SQ = 64, PPC = 6, PAD = 2, chunks = new Map();
function paint(cx, cy) {
  const n = SQ * PPC + PAD * 2, tops = [], walls = [], data = [], solid = [];
  const layer = L => { while (data.length <= L) { data.push(new ImageData(n, n)); solid.push(new ImageData(n, n)); } };
  const smooth = (x, y, c) => {                                                // blend the four nearest cells
    x = clamp(x - .5, 0, N - 1.01); y = clamp(y - .5, 0, N - 1.01); const i = x | 0, j = y | 0, u = x - i, v = y - j, k = (j * N + i) * 4 + c;
    return (side[k] * (1 - u) + side[k + 4] * u) * (1 - v) + (side[k + N * 4] * (1 - u) + side[k + N * 4 + 4] * u) * v;
  };
  layer(0);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = cx * SQ + (i - PAD + .5) / PPC, y = cy * SQ + (j - PAD + .5) / PPC, k = cell(x, y), h = height[k], a = Math.abs((smooth(x, y, 0) - 128) / 14), q = (j * n + i) * 4;
    const top = Math.max(0, Math.round(h - .5)); layer(top);
    let R, G, B;
    if (kind[k] === 2) { const w = (y * .5 + Math.floor(x * .7) * .37) % 1 < .12; [R, G, B] = w ? [153, 176, 153] : [120, 143, 128]; }
    else if (kind[k] === 1 || a < 2.7) [R, G, B] = a > 2.75 ? [161, 166, 135] : a > 2.45 && a < 2.62 ? [168, 181, 148] : a > .1 && a < .26 ? [139, 139, 89] : [100, 113, 87];
    else {
      const e = clamp((h - .5) / 5, 0, 1); R = 176 - 18 * e; G = 184 - 16 * e; B = 153 - 20 * e;
      if (tint[k] > .5) { R *= .965; G *= .965; B *= .965; }
      const v = y * 1.4, u = x * 1.4 + .5 * (Math.floor(v) % 2);
      if (Math.hypot(u % 1 - .5, v % 1 - .5) < smooth(x, y, 1) / 255 * .72) [R, G, B] = [204, 199, 167];
    }
    for (let L = 0; L <= top; L++) { const d = data[L].data, s = solid[L].data; d[q] = R; d[q + 1] = G; d[q + 2] = B; d[q + 3] = 255; s[q] = 117; s[q + 1] = 120; s[q + 2] = 86; s[q + 3] = 255; }
  }
  data.forEach((d, L) => { const c = newCanvas(n, n); c.getContext('2d').putImageData(d, 0, 0); tops.push(c); if (L) { const w = newCanvas(n, n); w.getContext('2d').putImageData(solid[L], 0, 0); walls.push(w); } else walls.push(null); });
  return { x: cx * SQ, y: cy * SQ, tops, walls };
}

// Objects: one picture per model, angle, tilt step and size step.
const sprites = new Map(), recent = new Map(), PLANT = new Set(['birch', 'canopy', 'bush', 'grass', 'rock']);
const SIZES = 6, TILTS = 14, mod2 = (a, n) => ((a % n) + n) % n;
function draw3(m, turn, tl, sz, shadow) {
  const M = ART.out[m], s = 6.5 * 2 ** (sz / SIZES), sp = Math.sin(tl / TILTS), cp = Math.cos(tl / TILTS), c = Math.cos(turn), n = Math.sin(turn);
  const rad = shadow ? ART.fit[M.shadow] : Math.max(...M.tiles.map(i => ART.fit[i])), R = Math.ceil(rad * 1.42 * s) + 1, up = shadow ? 0 : Math.ceil(M.tall * cp * s) + 1, k = s / VOX;
  const spot = slot(R * 2, Math.ceil(R * 2 * sp) + up + 2), x = spot.pic.getContext('2d'), oy = up + Math.ceil(R * sp) + 1; x.imageSmoothingEnabled = false;
  const put = (tile, z) => { x.setTransform(c * k, n * sp * k, -n * k, c * sp * k, spot.x + R, spot.y + oy - z * cp * k); x.drawImage(atlas, tile % 32 * TILE, Math.floor(tile / 32) * TILE, TILE, TILE, -TILE / 2, -TILE / 2, TILE, TILE); };
  if (shadow) put(M.shadow, 0); else { const st = Math.max(.5, Math.min(4, 1 / (cp * k))); for (let z = 0; z < M.tiles.length; z += st) put(M.tiles[Math.floor(z)], z + .5); }
  return Object.assign(spot, { ox: R, oy, s });
}
function sprite(o, tl, sz, shadow, until) {
  const steps = PLANT.has(o.m) ? 16 : 48, turn = mod2(Math.round((yaw + o.a) / 6.28319 * steps), steps), base = (shadow ? '~' : '') + o.m + '|' + tl + '|' + sz + '|';
  let p = sprites.get(base + turn); if (p) return p;
  if (performance.now() > until) {                                             // out of time this frame: borrow the closest angle and catch up later
    late = true;
    for (let i = 1; i <= steps / 2; i++) if ((p = sprites.get(base + mod2(turn + i, steps)) || sprites.get(base + mod2(turn - i, steps)))) return p;
    return recent.get((shadow ? '~' : '') + o.m);                              // or its last picture at another size; failing that, wait a frame
  }
  if (sprites.size > 2600) { let i = 0; for (const k of sprites.keys()) { sprites.delete(k); if (++i > 900) break; } }
  sprites.set(base + turn, p = draw3(o.m, turn / steps * 6.28319, tl, sz, shadow)); recent.set((shadow ? '~' : '') + o.m, p); return p;
}
function upload() { chunks.clear(); sprites.clear(); recent.clear(); for (const o of things) o.r = ART.out[o.m].half * 1.3; }
function render() {
  const w = glc.width, h = glc.height, z = cam.z / PIX, until = performance.now() + 7; late = false; trim();
  if (!mask || mask.width !== w || mask.height !== h) mask = newCanvas(w, h);
  gl.setTransform(1, 0, 0, 1, 0, 0); gl.fillStyle = '#b0b899'; gl.fillRect(0, 0, w, h); gl.imageSmoothingEnabled = false;
  const px = (x, y) => w / 2 + (C * (x - cam.x) - S * (y - cam.y)) * z, py = (x, y, H) => h / 2 + ((S * (x - cam.x) + C * (y - cam.y)) * SP - H * CP) * z;
  const seen = [], m = SQ * .72 * z;
  for (let j = 0; j < N / SQ; j++) for (let i = 0; i < N / SQ; i++) {
    const X = px((i + .5) * SQ, (j + .5) * SQ), Y = py((i + .5) * SQ, (j + .5) * SQ, 0); if (X < -m || Y < -m || X > w + m || Y > h + m + 8 * z) continue;
    const key = j * 100 + i; if (!chunks.has(key)) { if (performance.now() > until && chunks.size) { late = true; continue; } chunks.set(key, paint(i, j)); }
    seen.push(chunks.get(key));
  }
  const k = z / PPC, lay = (c, pic, H) => { gl.setTransform(C * k, S * SP * k, -S * k, C * SP * k, px(c.x, c.y), py(c.x, c.y, H)); gl.drawImage(pic, -PAD, -PAD); };
  for (let L = 0, more = true; more; L++) {
    more = false; const st = Math.max(.12, 1.5 / (CP * z));
    for (let H = L - .5; L && H < L + .5; H += st) for (const c of seen) if (c.walls[L]) lay(c, c.walls[L], H);
    for (const c of seen) if (c.tops[L]) { lay(c, c.tops[L], L + .5); more = true; }
  }
  const soon = performance.now() + 8;                                          // objects get their own time, or a busy ground would starve them
  const tl = Math.round(tilt * TILTS), sz = Math.round(Math.log2(z / 6.5) * SIZES), list = [];
  for (const o of things) { const X = px(o.x, o.y), Y = py(o.x, o.y, o.h), q = o.r * z; if (X < -q || X > w + q || Y < -q || Y > h + q + 8 * CP * z) continue; o.X = X; o.Y = Y; list.push(o); }
  list.sort((a, b) => a.Y + a.h * CP * z - b.Y - b.h * CP * z);                  // back to front
  const g = mask.getContext('2d'), stamp = (c, o, p) => { if (!p) return; const f = z / p.s; c.drawImage(p.pic, p.x, p.y, p.w, p.h, Math.round(o.X - p.ox * f), Math.round(o.Y - p.oy * f), Math.max(1, Math.round(p.w * f)), Math.max(1, Math.round(p.h * f))); };
  g.imageSmoothingEnabled = false; g.clearRect(0, 0, w, h); let pics = list.map(o => sprite(o, tl, sz, true, soon - 3)); list.forEach((o, i) => stamp(g, o, pics[i]));   // make them all, then draw: mixing the two is slow
  gl.setTransform(1, 0, 0, 1, 0, 0); gl.globalAlpha = .235; gl.drawImage(mask, 0, 0); gl.globalAlpha = 1;
  pics = list.map(o => sprite(o, tl, sz, false, soon)); list.forEach((o, i) => stamp(gl, o, pics[i]));
  if (late) requestAnimationFrame(dirty);
}

/* ---- state, projection, drawing ---- */
const needle = $('#compass svg');
let W = 1, Hh = 1, dpr = 1, glDpr = 1, world, cam = { x: 0, y: 0, z: 10 }, unit = { x: 0, y: 0, a: 0, h: 0 };
let tour = true, move = null, fly = null, spin = null, zoom = null, level = false, ping = null, chosen = null, hover = null, queued = false, lastT = 0;
const project = (x, y, h = 0) => { const dx = x - cam.x, dy = y - cam.y; return [W / 2 + (C * dx - S * dy) * cam.z, Hh / 2 + ((S * dx + C * dy) * SP - h * CP) * cam.z]; };
const unproject = (sx, sy, h = 0) => { const rx = (sx - W / 2) / cam.z, ry = ((sy - Hh / 2) / cam.z + h * CP) / SP; return [cam.x + C * rx + S * ry, cam.y - S * rx + C * ry]; };
function pickGround(sx, sy) { for (let h = H; h > 0; h -= .25) { const p = unproject(sx, sy, h); if (at(...p) >= h) return p; } return unproject(sx, sy); }
function zoomTo(z, sx = W / 2, sy = Hh / 2) { const a = unproject(sx, sy); cam.z = clamp(z, ZMIN, ZMAX); const b = unproject(sx, sy); cam.x += a[0] - b[0]; cam.y += a[1] - b[1]; dirty(); }
const busy = () => fly || move || ping || spin !== null || zoom || level || tour;
let shown = true;
function dirty() { if (!queued && shown) { queued = true; if (!busy() || performance.now() - lastT > 300) lastT = performance.now(); requestAnimationFrame(frame); } }

function frame(now) {
  queued = false;
  const dt = Math.max(0, Math.min(.25, (now - lastT) / 1000)); lastT = now;
  // The trip is the point of the map, so it plays even with reduced motion on.
  const ease = rate => 1 - Math.exp(-dt * rate);
  if (zoom) { const k = ease(3); zoomTo(mix(cam.z, zoom.z, k), move && move.follow ? undefined : zoom.x, move && move.follow ? undefined : zoom.y); if (Math.abs(cam.z - zoom.z) < .01) zoom = null; }
  if (move) {
    const face = (s, d) => { const a = along(move, s), b = along(move, Math.min(move.len, s + d)); return Math.hypot(b[0] - a[0], b[1] - a[1]) > .3 ? Math.atan2(b[1] - a[1], b[0] - a[0]) : unit.a; };
    let look = face(move.s, 12);                                               // the camera looks further ahead than the arrow
    if (move.turning) {
      const off = turnTo(unit.a, face(0, 4)); look = unit.a;
      unit.a += Math.sign(off) * Math.min(Math.abs(off), 2.6 * dt);
      if (Math.abs(off) < .3 && Math.abs(turnTo(yaw, Math.atan2(-Math.cos(unit.a), -Math.sin(unit.a)))) < (move.follow ? .9 : 9)) move.turning = false;
    } else move.t += dt;
    const u = Math.min(1, move.t / move.dur), e = Math.min(.4, 1.2 / move.dur);
    // gentle start and stop, steady in between
    const s = move.len * (u < e ? u * u / (2 * e) : u > 1 - e ? 1 - e - (1 - u) ** 2 / (2 * e) : u - e / 2) / (1 - e);
    const q = along(move, s);
    if (!move.turning) unit.a += turnTo(unit.a, face(s, 2.5)) * ease(6);
    unit.x = q[0]; unit.y = q[1]; move.s = s;
    if (move.follow) {                                                         // the camera rides behind the arrow
      const k = ease(2.2), lead = u < 1 ? W / cam.z * .12 : 0;
      cam.x = mix(cam.x, unit.x + Math.cos(unit.a) * lead, k); cam.y = mix(cam.y, unit.y + Math.sin(unit.a) * lead, k);
      setYaw(yaw + turnTo(yaw, Math.atan2(-Math.cos(look), -Math.sin(look))) * ease(move.turning ? 2.6 : TURN));
    }
    if (u >= 1) {
      const m = move; move = null;
      if (m.follow) { fly = { x: unit.x, y: unit.y }; spin = Math.round((yaw - Math.PI / 4) / (Math.PI / 2)) * Math.PI / 2 + Math.PI / 4; }   // settle on an isometric corner
    }
  }
  if (fly) { const k = ease(3); cam.x = mix(cam.x, fly.x, k); cam.y = mix(cam.y, fly.y, k); if (Math.hypot(cam.x - fly.x, cam.y - fly.y) * cam.z < .5) fly = null; }
  if (spin !== null) { setYaw(mix(yaw, spin, ease(1.8))); if (Math.abs(yaw - spin) < .002) { setYaw(spin); spin = null; } }
  if (level) { setTilt(mix(tilt, ISO, ease(3))); if (Math.abs(tilt - ISO) < .002) { setTilt(ISO); level = false; } }
  unit.h = mix(unit.h, at(unit.x, unit.y), ease(9));
  if (ping && now - ping.t > 500) ping = null;
  cam.x = clamp(cam.x, 0, N); cam.y = clamp(cam.y, 0, N);
  if (tour) setYaw(yaw + dt * .28);
  render();
  drawUI(now); needle.style.transform = `rotate(${yaw - Math.PI / 4}rad)`;
  if (busy()) dirty();
}

const RED = '#d9694f', INK = '#3d3a33', CREAM = '#f2ecd2', PAPER = '#dcd6bd', FONT = "'Zen Kaku Gothic New',system-ui,sans-serif";
function diamond(x, y, r) { ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); }
function ring(x, y, r, col, w = 1.3) { const [a, b] = project(x, y, at(x, y)); ctx.beginPath(); ctx.ellipse(a, b, r * cam.z, r * cam.z * SP, 0, 0, 7); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke(); }
const boxes = [];
function label(text, x, y, size, force, style, node) {
  ctx.font = `500 ${size}px ${FONT}`;
  const w = ctx.measureText(text).width + 12, h = size + 9;
  if (x > 0 && x < W) x = clamp(x, w / 2 + 4, Math.max(w / 2 + 4, W - w / 2 - 4));
  const b = [x - w / 2, y - h, x + w / 2, y];
  if (!force && boxes.some(o => o[0] < b[2] + 3 && o[2] > b[0] - 3 && o[1] < b[3] + 3 && o[3] > b[1] - 3)) return;
  b.node = node; boxes.push(b);
  ctx.fillStyle = style ? INK : PAPER; ctx.fillRect(b[0], b[1], w, h);
  ctx.fillStyle = style ? PAPER : INK; ctx.fillText(text, b[0] + 6, y - h / 2 + 1);
}
function placeKin() {                                                          // similar places wait in the corner until you arrive, like the pop-up
  const box = $('#kin'), off = !chosen || !!move || !chosen.kin.length; if (box.hidden !== off) box.hidden = off;
  if (off) return 0; const h = box.offsetHeight; boxes.push([8, Hh - 8 - h, 8 + box.offsetWidth, Hh - 8]); return h + 8;
}
function placePop(r, low) {                                                         // the pop-up opens on arrival: you have to walk there first
  const n = chosen, off = !n || move || n.sx < 0 || n.sx > W || n.sy < -20 || n.sy > Hh + 20;
  if (pop.hidden !== off) pop.hidden = off; if (off) return;
  const w = pop.offsetWidth, h = pop.offsetHeight; let x = clamp(n.sx - w / 2, 8, Math.max(8, W - w - 8)), y = n.sy - r - 6 - h;
  if (y < 6) y = Math.min(n.sy + r + 6, Hh - h - 8 - low);                           // no room above: hang it below
  if (y < 58) x = Math.max(8, Math.min(x, W - w - 60));                        // leave the compass free
  pop.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`; boxes.push([x, y, x + w, y + h]);
}
function drawUI(now) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, Hh); ctx.textBaseline = 'middle'; boxes.length = 0;
  const near = cam.z >= 11, r = clamp(cam.z * .5, 3.5, 7), seen = [];
  for (const n of world.nodes) {
    const [x, y] = project(n.x, n.y, n.h); n.sx = x; n.sy = y;
    if (x < -40 || y < -20 || x > W + 40 || y > Hh + 40) continue;
    seen.push(n);
    diamond(x, y, r); ctx.fillStyle = PAPER; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.stroke();
    diamond(x, y, r * .5); ctx.fillStyle = RED; ctx.fill();
  }
  if (chosen) { ring(chosen.x, chosen.y, 3.2, RED, 2); }
  if (ping) { const k = (now - ping.t) / 500; ring(ping.x, ping.y, .5 + 2.5 * k, `rgba(242,236,210,${1 - k})`, 2); }
  // you
  if (move) {                                                                   // the way still to go
    ctx.beginPath(); for (let s = move.s; s < move.len; s += 1.5) { const q = along(move, s); ctx.lineTo(...project(q[0], q[1], .5)); }
    ctx.setLineDash([2, 7]); ctx.lineCap = 'round'; ctx.strokeStyle = RED; ctx.lineWidth = 3; ctx.stroke(); ctx.setLineDash([]); ctx.lineCap = 'butt';
  }
  if (chosen && !move) for (const n of chosen.kin) {                            // threads to related pages
    const a = project(chosen.x, chosen.y, chosen.h), b = project(n.x, n.y, n.h);
    ctx.beginPath(); ctx.moveTo(...a); ctx.quadraticCurveTo((a[0] + b[0]) / 2, Math.min(a[1], b[1]) - Math.hypot(a[0] - b[0], a[1] - b[1]) * .22, ...b);
    ctx.strokeStyle = '#d9694fcc'; ctx.lineWidth = 1.6; ctx.stroke();
  }
  const [ux, uy] = project(unit.x, unit.y, unit.h);
  ctx.setLineDash([9, 5]); ctx.strokeStyle = '#f2ecd2aa'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(ux, uy - 12); ctx.lineTo(ux, 0); ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); ctx.ellipse(ux, uy, 24, 24 * SP, 0, 0, 7); ctx.strokeStyle = CREAM; ctx.lineWidth = 1.6; ctx.stroke();
  const vx = Math.cos(unit.a), vy = Math.sin(unit.a), a = Math.atan2((S * vx + C * vy) * SP, C * vx - S * vy);
  ctx.save(); ctx.translate(ux, uy); ctx.rotate(a); ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, 8); ctx.lineTo(-4, 0); ctx.lineTo(-8, -8); ctx.closePath();
  ctx.fillStyle = CREAM; ctx.shadowColor = '#0007'; ctx.shadowBlur = 5; ctx.fill(); ctx.restore();
  boxes.push([W - 56, 0, W, 56]);                                              // the compass corner
  boxes.push([ux - 20, uy - 18, ux + 20, uy + 18]);
  // labels: the picked page, then cities, then as many titles as fit
  placePop(r, placeKin());
  if (move && chosen) label(chosen.title, chosen.sx, chosen.sy - r - 5, 15, true, true, chosen);
  if (hover && hover !== chosen) label(hover.title, hover.sx, hover.sy - r - 5, 15, true, true, hover);
  for (const c of world.cities) {
    const [x, y] = project(c.x, c.y - 0, 0), top = y - c.r * SP * cam.z * (near ? .95 : .55);
    if (x > -80 && x < W + 80 && top > 0 && top < Hh + 20) label(c.name, x, top, near ? 16 : 13, false, true);
  }
  if (near) for (const n of seen) if (n !== chosen && n !== hover) label(n.title.length > 34 ? n.title.slice(0, 32).trim() + '…' : n.title, n.sx, n.sy - r - 4, 13, false, false, n);
}

/* ---- travel: cheapest way over the height grid, so streets, roads and valleys win ---- */
const gScore = new Float32Array(N * N), from = new Int32Array(N * N), shut = new Uint8Array(N * N);
const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const cell = (x, y) => clamp(y | 0, 1, N - 2) * N + clamp(x | 0, 1, N - 2);
function doorstep(x, y) {                                                      // inside a city, stand on the nearest street
  const k = cell(x, y); if (walk[k] < 99) return k;
  let best = k, bd = 1e9;
  for (let j = -9; j < 10; j++) for (let i = -9; i < 10; i++) {
    const c = cell(x + i, y + j), d = i * i + j * j; if (d < bd && walk[c] < 9) { bd = d; best = c; }
  }
  return best;
}
function search(a, b) {
  const bx = b % N, by = b / N | 0, heap = [], pri = [];
  const guess = k => { const dx = Math.abs(k % N - bx), dy = Math.abs((k / N | 0) - by); return (Math.max(dx, dy) + .414 * Math.min(dx, dy)) * 1.25; };
  const push = (k, p) => { let i = heap.length; heap.push(k); pri.push(p); while (i) { const q = i - 1 >> 1; if (pri[q] <= p) break; heap[i] = heap[q]; pri[i] = pri[q]; i = q; } heap[i] = k; pri[i] = p; };
  const pop = () => {
    const top = heap[0], k = heap.pop(), p = pri.pop(), n = heap.length;
    if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && pri[c + 1] < pri[c]) c++; if (pri[c] >= p) break; heap[i] = heap[c]; pri[i] = pri[c]; i = c; } heap[i] = k; pri[i] = p; }
    return top;
  };
  gScore.fill(1e9); shut.fill(0); gScore[a] = 0; from[a] = a; push(a, 0);
  while (heap.length) {
    const k = pop(); if (k === b) break; if (shut[k]) continue; shut[k] = 1;
    const x = k % N, y = k / N | 0, back = k - from[k];
    for (const [i, j] of DIRS) {
      const X = x + i, Y = y + j; if (X < 1 || Y < 1 || X > N - 2 || Y > N - 2) continue;
      const m = Y * N + X; if (shut[m]) continue;
      if (i && j && (walk[y * N + X] > 99 || walk[Y * N + x] > 99)) continue;  // no squeezing past corners
      const s = gScore[k] + (i && j ? 1.414 : 1) * (walk[k] + walk[m]) / 2 + Math.abs(height[m] - height[k]) * 1.5 + (back && m - k !== back ? .7 : 0);
      if (s < gScore[m]) { gScore[m] = s; from[m] = k; push(m, s + guess(m)); }
    }
  }
  const out = []; for (let k = b; ; k = from[k]) { out.push([k % N + .5, (k / N | 0) + .5]); if (k === a || out.length > 5000) break; }
  return out.reverse();
}
function price(a, b) {                                                         // cost of walking straight, one arrow wide
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(d * 2), nx = (b[1] - a[1]) / d * .45, ny = (a[0] - b[0]) / d * .45; let s = 0;
  for (let i = 0; i <= n; i++) { const x = mix(a[0], b[0], i / n), y = mix(a[1], b[1], i / n); s += Math.max(walk[cell(x, y)], walk[cell(x + nx, y + ny)], walk[cell(x - nx, y - ny)]); }
  return s / (n + 1) * d;
}
function route(tx, ty) {
  const raw = search(doorstep(unit.x, unit.y), doorstep(tx, ty)), kept = [raw[0]];
  for (let i = 0; i < raw.length - 1;) {                                       // straighten the zigzags where it costs nothing
    let next = i + 1, sum = 0;
    for (let j = i + 1; j < Math.min(raw.length, i + 40); j++) { sum += price(raw[j - 1], raw[j]); if (j > i + 1 && price(raw[i], raw[j]) <= sum * 1.03) next = j; }
    kept.push(raw[next]); i = next;
  }
  let pts = [[unit.x, unit.y]];
  for (const p of kept) { const a = pts[pts.length - 1], n = Math.ceil(Math.hypot(p[0] - a[0], p[1] - a[1]) / 2.4); for (let i = 1; i <= n; i++) pts.push([mix(a[0], p[0], i / n), mix(a[1], p[1], i / n)]); }
  for (let k = 0; k < 3; k++) {                                                // round off the corners
    const o = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) { const [a, c] = pts[i], [e, f] = pts[i + 1]; o.push([a * .75 + e * .25, c * .75 + f * .25], [a * .25 + e * .75, c * .25 + f * .75]); }
    o.push(pts[pts.length - 1]); pts = o;
  }
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, len: cum[cum.length - 1] };
}
function along(m, s) {
  let a = 0, b = m.cum.length - 1; while (b - a > 1) { const c = a + b >> 1; m.cum[c] <= s ? a = c : b = c; }
  const f = clamp((s - m.cum[a]) / (m.cum[b] - m.cum[a] || 1), 0, 1); return [mix(m.pts[a][0], m.pts[b][0], f), mix(m.pts[a][1], m.pts[b][1], f)];
}
function go(x, y, node) {
  if (move && node && move.node === node) return;                               // already on the way
  x = clamp(x, 1, N - 1); y = clamp(y, 1, N - 1);
  halt(); chosen = node || null; fly = spin = null;
  const p = route(x, y);
  move = { ...p, t: 0, s: 0, node, follow: true, turning: p.len > .5, dur: Math.max(1.8, p.len / SPEED + 1.2) };
  ping = { x, y, t: performance.now() }; describe(node); dirty();
}
function describe(n) {                                                         // fill the pop-up, and the similar places in the corner
  if (n) {
    const out = /^http/.test(n.url); pop.href = n.url; pop.target = out ? '_blank' : ''; pop.rel = out ? 'noopener' : '';
    pop.children[0].textContent = [n.note, n.what].filter(Boolean).join(' · '); pop.children[1].textContent = n.title; pop.children[2].textContent = out ? 'Open ↗' : 'Open →';
  }
  const list = (n ? n.kin : []).map(k => { const b = document.createElement('button'); b.textContent = '→ ' + k.title; b.onclick = () => go(k.x, k.y, k); return b; });
  if (list.length) list.unshift(Object.assign(document.createElement('p'), { textContent: 'similar places' }));
  $('#kin').replaceChildren(...list);
}
function hit(sx, sy, reach) {                                                  // a name counts as much as the diamond under it
  const b = boxes.find(b => b.node && sx >= b[0] - 2 && sx <= b[2] + 2 && sy >= b[1] - 2 && sy <= b[3] + 2); if (b) return b.node;
  let best = null, bd = reach; for (const n of world.nodes) { const d = Math.hypot(n.sx - sx, n.sy - sy); if (d < bd) { bd = d; best = n; } } return best;
}
function load(pages) {
  const src = settle(pages); ART = bake([...src.map(p => p.m), 'tower', 'birch', 'canopy', 'bush', 'grass', 'rock', 'pole', 'lamp', 'truck', 'fence', 'rail']); initGL();
  world = build(src); upload(); setYaw(Math.PI / 4); setTilt(.72);
  const c = world.cities[0]; Object.assign(unit, { x: 252, y: roadY(252), a: Math.atan2(-C, -S), h: 0 });
  move = fly = ping = chosen = hover = spin = zoom = null; Object.assign(cam, { x: c.x, y: c.y, z: 13 });
  dirty();
}

/* ---- input: tap to move, drag to pan, wheel or pinch to zoom.
   Right-drag (or Ctrl/Shift-drag) turns and tilts; so do a two-finger twist and slide. ---- */
const pts = new Map(); let moved = false, start = null, orbit = false, duo = null;
const pos = e => { const b = map.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
const onPanel = e => e.target.closest('#compass,#pop,#kin');
function swing(dYaw, dTilt, x, y) {                                            // turn about the point under the pointer
  const a = unproject(x, y); setYaw(yaw + dYaw); setTilt(tilt + dTilt); const b = unproject(x, y);
  cam.x += a[0] - b[0]; cam.y += a[1] - b[1]; spin = null; level = false; dirty();
}
const pair = () => { const [a, b] = [...pts.values()]; return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]), r: Math.atan2(b[1] - a[1], b[0] - a[0]), a, b }; };
let onPop = false;                                                             // the press that opens the pop-up must not also follow its link
map.addEventListener('pointerdown', e => { onPop = !!e.target.closest('#pop'); }, true);
pop.addEventListener('click', e => { if (e.detail && !onPop) e.preventDefault(); });
map.addEventListener('contextmenu', e => { if (!onPanel(e)) e.preventDefault(); });
map.addEventListener('pointerdown', e => {
  if (onPanel(e) || e.button > 2 || pts.size > 1) return;
  if (e.button === 1) e.preventDefault();
  halt(); map.setPointerCapture(e.pointerId); pts.set(e.pointerId, pos(e)); fly = spin = zoom = null; level = false;
  if (pts.size === 1) { moved = false; start = pos(e); orbit = e.button > 0 || e.ctrlKey || e.shiftKey; }
  else { moved = true; duo = { ...pair(), mode: '' }; }
});
map.addEventListener('pointermove', e => {
  const p = pos(e), old = pts.get(e.pointerId);
  if (!old) { if (e.pointerType === 'mouse') { const n = onPanel(e) ? null : hit(...p, 14); if (n !== hover) { hover = n; map.classList.toggle('hot', !!n); dirty(); } } return; }
  if (!moved && Math.hypot(p[0] - start[0], p[1] - start[1]) < 7) return;
  moved = true; map.classList.add('drag'); if (move) move.follow = false;
  pts.set(e.pointerId, p);
  if (pts.size === 2) {
    const n = pair();
    if (!duo.mode) {                                                           // both fingers sliding up or down together means tilt
      const u = [n.a[0] - duo.a[0], n.a[1] - duo.a[1]], v = [n.b[0] - duo.b[0], n.b[1] - duo.b[1]];
      if (Math.hypot(...u) + Math.hypot(...v) < 16) return;
      if (Math.min(Math.hypot(...u), Math.hypot(...v)) < 3 && Math.hypot(...u) + Math.hypot(...v) < 30) return;
      duo.mode = u[1] * v[1] > 0 && Math.abs(u[1]) > 2 * Math.abs(u[0]) && Math.abs(v[1]) > 2 * Math.abs(v[0]) ? 'tilt' : 'free';
    }
    if (duo.mode === 'tilt') swing(0, (duo.y - n.y) * -.006, W / 2, Hh / 2);
    else {
      const a = unproject(duo.x, duo.y), b = unproject(n.x, n.y); cam.x += a[0] - b[0]; cam.y += a[1] - b[1];
      swing(turnTo(duo.r, n.r), 0, n.x, n.y); zoomTo(cam.z * Math.sqrt(n.d / duo.d), n.x, n.y);
    }
    duo = { ...n, mode: duo.mode };
  } else if (orbit) swing((old[0] - p[0]) * .008, (p[1] - old[1]) * .006, ...start);
  else { const a = unproject(...old), b = unproject(...p); cam.x += a[0] - b[0]; cam.y += a[1] - b[1]; }
  dirty();
});
function lift(e) {
  if (!pts.delete(e.pointerId)) return;
  duo = null; if (!pts.size) map.classList.remove('drag');
  if (moved || orbit || e.type === 'pointercancel') return;
  const p = pos(e), n = hit(...p, e.pointerType === 'mouse' ? 14 : 24);
  n ? go(n.x, n.y, n) : go(...pickGround(...p));
}
map.addEventListener('pointerup', lift); map.addEventListener('pointercancel', lift);
const zoomBy = (k, x, y) => { zoom = { z: clamp((zoom ? zoom.z : cam.z) * k, ZMIN, ZMAX), x, y }; dirty(); };
let scrolled = -1e9; addEventListener('scroll', () => { scrolled = performance.now(); }, { passive: true });
map.addEventListener('wheel', e => {
  if (!e.ctrlKey && performance.now() - scrolled < 350) return;                // the page is being scrolled past the map: let it pass
  e.preventDefault(); fly = null; zoomBy(Math.exp(-clamp(e.deltaY * (e.deltaMode ? 16 : 1), -100, 100) * (e.ctrlKey ? .004 : .0008)), ...pos(e)); }, { passive: false });
const halt = (on = false) => { tour = on; dirty(); };
$('#compass').onclick = () => { halt(); if (move) move.follow = false; spin = yaw + turnTo(yaw, Math.PI / 4); level = true; dirty(); };

function resize() {
  W = map.clientWidth; Hh = map.clientHeight; dpr = Math.min(devicePixelRatio || 1, 2); glDpr = Math.min(dpr, 1.5);
  uic.width = W * dpr; uic.height = Hh * dpr; glc.width = Math.ceil(W / PIX); glc.height = Math.ceil(Hh / PIX); if (world) dirty();
}
resize(); load(JSON.parse(document.getElementById('town-data').textContent)); new ResizeObserver(resize).observe(map);
new IntersectionObserver(e => { shown = e[e.length - 1].isIntersecting; if (shown) dirty(); }).observe(map);   // rests while scrolled away
})();
