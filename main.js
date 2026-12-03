/* Reboisasi — hutan digital ASCII.
   Setiap pohon dirender dari seed-nya sendiri sebagai kisi karakter,
   jadi bentuknya tidak pernah berubah antar kunjungan. Tanpa dependency,
   tanpa build. */
(function () {
  'use strict';

  var TAU = Math.PI * 2;
  var ZMIN = 0.24;
  var ZMAX = 2.6;
  var BG = '#050A06';
  var AMBER = '#D8B25A';
  var FONT = '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function hash32(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function hash2(x, y) {
    var h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hsl2rgb(h, s, l) {
    h = (((h % 360) + 360) % 360) / 360;
    l = clamp(l, 0, 1);
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    var p = 2 * l - q;
    function f(t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
  }

  function rgb(c, a) {
    return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + (a === undefined ? 1 : a) + ')';
  }

  function hsl(h, s, l, a) {
    return rgb(hsl2rgb(h, s, l), a);
  }

  // ------------------------------------------------------------------ state

  var S = {
    trees: [], newest: null,
    w: 0, h: 0, dpr: 1, horizon: 0, ground: 0, sBase: 1, worldW: 1600,
    view: { x: 0, zoom: 1 },
    t: 0, last: 0, lastDraw: 0,
    hover: null, selected: null,
    hit: [], stars: [], fireflies: [],
    fontSize: 12, cellW: 7.2, cellH: 16,
    cols: 0, rows: 0, ch: [], co: []
  };

  var canvas = document.getElementById('hutan');
  var ctx = canvas.getContext('2d');

  // Pratinjau waktu: ?jam=6.5 memaksa siklus langit pada jam tertentu.
  var JAM_OVERRIDE = (function () {
    var m = /[?&]jam=([0-9]+(?:\.[0-9]+)?)/.exec(window.location.search);
    if (!m) return null;
    var v = parseFloat(m[1]);
    return v >= 0 && v <= 24 ? v : null;
  })();

  var REDUCE = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ------------------------------------------------------------------- kisi

  function resetGrid() {
    S.ch.fill(' ');
    S.co.fill(null);
  }

  function put(c, r, ch, color) {
    if (c < 0 || r < 0 || c >= S.cols || r >= S.rows) return;
    var i = r * S.cols + c;
    S.ch[i] = ch;
    S.co[i] = color;
  }

  // ------------------------------------------------------------------- waktu

  function currentSky() {
    var now = new Date();
    var hour = now.getHours() + now.getMinutes() / 60;
    if (JAM_OVERRIDE !== null) hour = JAM_OVERRIDE;
    var raw = Math.sin(((hour - 6) / 12) * Math.PI);
    var light = clamp((raw + 0.22) / 1.05, 0, 1);
    return { hour: hour, light: light, night: light < 0.35 };
  }

  // ------------------------------------------------------------------ kanvas

  function resize() {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = window.innerWidth;
    var h = window.innerHeight;

    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    S.w = w; S.h = h; S.dpr = dpr;
    S.horizon = h * 0.56;
    S.ground = h * 0.995;
    S.sBase = clamp(h / 900, 0.66, 1.3);

    S.fontSize = clamp(w / 120, 9, 13);
    S.cellW = S.fontSize * 0.6;
    S.cellH = Math.round(S.fontSize * 1.34);
    S.cols = Math.max(1, Math.ceil(w / S.cellW));
    S.rows = Math.max(1, Math.ceil(h / S.cellH));
    S.ch = new Array(S.cols * S.rows).fill(' ');
    S.co = new Array(S.cols * S.rows).fill(null);

    S.worldW = clamp(700 + S.trees.length * 80, 1100, 14000);
    buildBackdrop();
    clampView();
  }

  function clampView() {
    var vw = S.w / S.view.zoom;
    var minX = 0;

    // Pohon terbaru tidak boleh tersembunyi di balik judul di kiri.
    if (S.newest) {
      var fokus = S.w * 0.54 / S.view.zoom;
      minX = Math.min(0, treeWorldX(S.newest) - fokus);
    }

    var maxX = Math.max(minX, S.worldW - vw);
    S.view.x = clamp(S.view.x, minX, maxX);
  }

  function treeWorldX(t) {
    return 60 + t.x * (S.worldW - 120);
  }

  function buildBackdrop() {
    S.stars = [];
    var n = Math.round(clamp(S.cols / 2.2, 36, 130));
    for (var i = 0; i < n; i++) {
      var r = mulberry32(1000 + i * 37);
      S.stars.push({
        c: Math.floor(r() * S.cols),
        r: Math.floor(r() * Math.max(1, Math.floor(S.rows * 0.5))),
        ph: r() * TAU,
        a: 0.25 + r() * 0.7
      });
    }

    S.fireflies = [];
    var m = Math.round(clamp(S.cols / 3.6, 14, 46));
    for (var j = 0; j < m; j++) {
      var f = mulberry32(5000 + j * 53);
      S.fireflies.push({
        c: Math.floor(f() * S.cols),
        r: Math.floor(S.rows * 0.56 + f() * S.rows * 0.40),
        ph: f() * TAU,
        sp: 0.45 + f() * 1.1
      });
    }
  }

  // -------------------------------------------------------------- bentuk pohon

  var LEAF_CHARS = ['*', '*', '*', 'o', 'o', '+', '+', '.', '#', '@'];
  var EDGE_L = ['/', '(', '{'];
  var EDGE_R = ['\\', ')', '}'];

  function makeCanopySprite(t) {
    var rnd = mulberry32(hash32((t.raw.seed || t.date) + '|pohon|' + t.sp.form + '|' + t.sp.slug));
    var H = 21;
    var form = t.sp.form;
    var trunk = form === 'umbrella' ? 7 : 6;
    var canopy = H - trunk;
    var baseMax = form === 'columnar' ? 7 : (form === 'umbrella' ? 15 : 13);
    var maxW = clamp(Math.round(baseMax * (0.78 + (t.sp.spread || 1) * 0.26)), 5, 17);
    var w = maxW + 2;
    var grid = [];
    var r, c, x, y;

    for (r = 0; r < H; r++) grid.push(new Array(w).fill(null));

    var center = Math.floor(w / 2);

    for (y = 0; y < canopy; y++) {
      var u = canopy === 1 ? 0.5 : y / (canopy - 1);
      var half;

      if (form === 'conical') {
        half = (maxW / 2) * Math.pow(0.16 + 0.84 * u, 0.9);
      } else if (form === 'umbrella') {
        half = (maxW / 2) * (0.58 + 0.52 * Math.sin(Math.PI * Math.min(1, 0.18 + u * 0.82))) * (1 - 0.26 * u);
      } else if (form === 'columnar') {
        half = (maxW / 2) * (0.55 + 0.35 * Math.sin(Math.PI * u));
      } else {
        half = (maxW / 2) * Math.pow(Math.sin(Math.PI * (0.08 + 0.84 * u)), 0.75);
      }

      half = Math.max(1, Math.round(half));
      var shift = Math.round(Math.sin(u * Math.PI * 1.15 + t.phase) * 0.7);
      var mid = center + shift;
      var left = mid - half;
      var right = mid + half;

      var edgeL = (form === 'round' || form === 'umbrella') && rnd() < 0.32
        ? EDGE_L[Math.floor(rnd() * EDGE_L.length)] : '/';
      var edgeR = (form === 'round' || form === 'umbrella') && rnd() < 0.32
        ? EDGE_R[Math.floor(rnd() * EDGE_R.length)] : '\\';

      if (left >= 0 && left < w) grid[y][left] = { ch: edgeL, kind: 'edge' };
      if (right >= 0 && right < w) grid[y][right] = { ch: edgeR, kind: 'edge' };

      for (x = left + 1; x < right; x++) {
        if (x < 0 || x >= w) continue;
        if (rnd() < 0.80) {
          grid[y][x] = { ch: LEAF_CHARS[Math.floor(rnd() * LEAF_CHARS.length)], kind: 'leaf' };
        }
      }

      if (y > 2 && y < canopy - 1 && rnd() < 0.16) {
        var dir = rnd() < 0.5 ? -1 : 1;
        var ex = dir < 0 ? left - 1 : right + 1;
        if (ex >= 0 && ex < w) grid[y][ex] = { ch: dir < 0 ? '\\' : '/', kind: 'edge' };
      }
    }

    for (y = canopy; y < H; y++) {
      var thick = y >= H - 2 ? 2 : 1;
      for (var k = 0; k < thick; k++) {
        var tx = center + k - (thick - 1) / 2;
        tx = Math.floor(tx);
        if (tx >= 0 && tx < w) grid[y][tx] = { ch: '|', kind: 'trunk' };
      }
    }

    if (canopy > 4) {
      grid[canopy - 2][Math.max(0, center - 1)] = { ch: '/', kind: 'trunk' };
      grid[canopy - 3][Math.min(w - 1, center + 1)] = { ch: '\\', kind: 'trunk' };
    }

    var base = H - 1;
    grid[base][center] = { ch: '|', kind: 'trunk' };
    if (center - 1 >= 0) grid[base][center - 1] = { ch: '_', kind: 'trunk' };
    if (center + 1 < w) grid[base][center + 1] = { ch: '_', kind: 'trunk' };

    // Rapikan baris/kolom kosong supaya sprite pas dengan kotaknya.
    var minR = H, maxR = -1, minC = w, maxC = -1;
    for (r = 0; r < H; r++) {
      for (c = 0; c < w; c++) {
        if (!grid[r][c]) continue;
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      }
    }

    if (maxR < 0) return { rows: [[{ ch: '|', kind: 'trunk' }]], w: 1, h: 1 };

    var out = [];
    for (r = minR; r <= maxR; r++) {
      var row = [];
      for (c = minC; c <= maxC; c++) row.push(grid[r][c]);
      out.push(row);
    }

    return { rows: out, w: maxC - minC + 1, h: maxR - minR + 1 };
  }

  function spriteFor(t, targetRows) {
    var bucket = clamp(Math.round(targetRows), 4, 30);
    if (t.spriteCache[bucket]) return t.spriteCache[bucket];

    var src = t.sprite;
    // Sel monospace tinggi, jadi lebar sprite dikerek agar tajuk tidak
    // terbaca seperti tiang ramping.
    var outW = Math.max(3, Math.round(bucket * (src.w / src.h) * 1.7));
    // Lebar ganjil menjamin kolom tengah (trunk) tetap tersampling.
    if (outW % 2 === 0) outW += 1;
    var out = [];

    for (var r = 0; r < bucket; r++) {
      var sr = bucket === 1 ? 0 : Math.round(r * (src.h - 1) / (bucket - 1));
      var row = new Array(outW).fill(null);
      for (var c = 0; c < outW; c++) {
        var sc = outW === 1 ? 0 : Math.round(c * (src.w - 1) / (outW - 1));
        row[c] = src.rows[sr][sc];
      }
      out.push(row);
    }

    t.spriteCache[bucket] = { rows: out, w: outW, h: bucket };
    return t.spriteCache[bucket];
  }

  function treeColors(t, light) {
    var hue = t.sp.hue + t.hue;
    var l = clamp(0.30 + 0.30 * light - (1 - t.depth) * 0.07, 0.18, 0.70);
    if (t === S.newest) l = clamp(l + 0.15, 0.32, 0.80);

    return {
      leaf: hsl(hue, 0.40, l),
      edge: hsl(hue + 9, 0.48, clamp(l + 0.11, 0, 0.88)),
      trunk: hsl(hue - 14, 0.22, clamp(l * 0.70 + 0.03, 0.18, 0.46))
    };
  }

  // ------------------------------------------------------------------ gambar

  function drawBackground(sky) {
    var horizonRow = Math.round(S.horizon / S.cellH);
    var light = sky.light;
    var c, r;

    var skyColor = 'rgba(139,226,139,' + (0.07 + 0.15 * light).toFixed(3) + ')';
    var groundColor = 'rgba(79,122,85,' + (0.15 + 0.10 * light).toFixed(3) + ')';

    for (r = 0; r < horizonRow; r++) {
      var d = r / Math.max(1, horizonRow);
      var p = 0.006 + 0.055 * d * d;
      for (c = 0; c < S.cols; c++) {
        if (hash2(c + 1, r + 1) < p) {
          var ch = d > 0.78 ? ':' : (d > 0.48 ? '.' : '`');
          put(c, r, ch, skyColor);
        }
      }
    }

    if (light < 0.72) {
      for (var i = 0; i < S.stars.length; i++) {
        var st = S.stars[i];
        if (st.r >= horizonRow || st.c >= S.cols) continue;
        var tw = 0.5 + 0.5 * Math.sin(S.t * 0.7 + st.ph);
        var a = (0.18 + 0.62 * tw) * (1 - light * 0.8) * st.a;
        if (a < 0.12) continue;
        put(st.c, st.r, tw > 0.72 ? '*' : (tw > 0.36 ? '+' : '.'), 'rgba(198,255,184,' + a.toFixed(2) + ')');
      }
    }

    for (r = horizonRow; r < S.rows; r++) {
      var g = (r - horizonRow) / Math.max(1, S.rows - horizonRow);
      var p2 = 0.012 + 0.10 * g;
      for (c = 0; c < S.cols; c++) {
        if (hash2(c + 7, r + 3) < p2) {
          var ch2 = g < 0.32 ? '.' : (g < 0.68 ? '_' : (hash2(c, r) < 0.55 ? ',' : '_'));
          put(c, r, ch2, groundColor);
        }
      }
    }
  }

  function drawRidge(sky, layer) {
    var horizonRow = Math.round(S.horizon / S.cellH);
    var amp = layer === 0 ? 3 : 2;
    var base = horizonRow - (layer === 0 ? 1 : 4);
    var seed = layer === 0 ? 1.7 : 4.3;
    var color = layer === 0
      ? 'rgba(79,122,85,' + (0.28 + 0.18 * sky.light).toFixed(2) + ')'
      : 'rgba(42,64,48,' + (0.58 + 0.14 * sky.light).toFixed(2) + ')';

    var prev = null;
    for (var c = 0; c < S.cols; c++) {
      var u = c / Math.max(1, S.cols);
      var v = Math.sin(u * TAU * 2.1 + seed) * 0.50
        + Math.sin(u * TAU * 4.7 + seed * 2.0) * 0.30
        + Math.sin(u * TAU * 9.3 + seed * 3.0) * 0.20;
      var r = base + Math.round(v * amp);

      if (prev !== null && r < prev) {
        put(c, r + 1, '/', color);
        put(c, r, '^', color);
      } else if (prev !== null && r > prev) {
        put(c, r, '\\', color);
      } else {
        put(c, r, '_', color);
      }
      prev = r;
    }
  }

  function drawOrb(sky) {
    var light = sky.light;
    var hour = sky.hour;
    var day = light > 0.16;
    var p, color, glyph;

    if (day) {
      p = clamp((hour - 6) / 12, 0, 1);
      color = 'rgba(216,178,90,0.82)';
      glyph = [' .-. ', '( @ )', " '-' "];
    } else {
      var nh = hour < 6 ? hour + 24 : hour;
      p = clamp((nh - 18) / 12, 0, 1);
      color = 'rgba(198,255,184,0.66)';
      glyph = [' .-. ', '( o )', " '-' "];
    }

    var c = Math.round(S.cols * (0.38 + 0.44 * p));
    var r = Math.round((S.horizon / S.cellH) * (0.72 - 0.50 * Math.sin(Math.PI * p)));

    for (var y = 0; y < glyph.length; y++) {
      for (var x = 0; x < glyph[y].length; x++) {
        if (glyph[y][x] !== ' ') put(c - 2 + x, r - 1 + y, glyph[y][x], color);
      }
    }
  }

  function drawTreeAscii(t, sx, sy, hpx, light) {
    var targetRows = clamp(Math.round(hpx / S.cellH), 4, 30);
    if (t === S.newest) targetRows = Math.max(targetRows, S.w < 620 ? 10 : 12);

    var spr = spriteFor(t, targetRows);
    var baseCol = Math.round(sx / S.cellW);
    var baseRow = Math.round(sy / S.cellH);
    var c0 = baseCol - Math.floor(spr.w / 2) + Math.round(t.lean * 1.2);
    var r0 = baseRow - spr.h + 1;
    var col = treeColors(t, light);

    for (var r = 0; r < spr.h; r++) {
      var row = spr.rows[r];
      for (var c = 0; c < spr.w; c++) {
        var cell = row[c];
        if (!cell) continue;
        var color = cell.kind === 'trunk' ? col.trunk : (cell.kind === 'edge' ? col.edge : col.leaf);
        put(c0 + c, r0 + r, cell.ch, color);
      }
    }

    S.hit.push({ t: t, sx: sx, sy: sy, H: spr.h * S.cellH, W: spr.w * S.cellW });
  }

  function drawTrees(sky) {
    var zoom = S.view.zoom;
    var newestItem = null;
    S.hit.length = 0;

    for (var i = 0; i < S.trees.length; i++) {
      var t = S.trees[i];
      var sx = (treeWorldX(t) - S.view.x) * zoom;
      if (sx < -260 || sx > S.w + 260) continue;

      var p = Math.pow(t.depth, 1.25);
      var sy = S.horizon + p * (S.ground - S.horizon);
      var sc = (0.20 + 1.15 * Math.pow(t.depth, 1.15)) * S.sBase * zoom;
      var hpx = 200 * t.h * sc;

      // Pohon terbaru selalu digambar terakhir supaya tidak tertutup
      // pohon lain yang kebetulan lebih dekat kamera.
      if (t === S.newest) {
        newestItem = { t: t, sx: sx, sy: sy, hpx: hpx };
      } else {
        drawTreeAscii(t, sx, sy, hpx, sky.light);
      }
    }

    if (newestItem) {
      drawTreeAscii(newestItem.t, newestItem.sx, newestItem.sy, newestItem.hpx, sky.light);
    }
  }

  function drawFireflies(sky) {
    if (sky.light > 0.42) return;

    for (var i = 0; i < S.fireflies.length; i++) {
      var f = S.fireflies[i];
      var tw = 0.5 + 0.5 * Math.sin(S.t * f.sp + f.ph);
      if (tw < 0.18) continue;

      var c = Math.round(f.c + Math.sin(S.t * 0.32 + f.ph) * 2);
      var r = Math.round(f.r + Math.cos(S.t * 0.24 + f.ph * 1.3));
      var a = (0.18 + 0.52 * tw) * (1 - sky.light);

      put(c, r, tw > 0.70 ? '+' : '.', 'rgba(216,178,90,' + a.toFixed(2) + ')');
    }
  }

  function flushGrid() {
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, S.w, S.h);

    ctx.font = S.fontSize + 'px ' + FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    var buckets = new Map();
    for (var i = 0; i < S.ch.length; i++) {
      var ch = S.ch[i];
      if (ch === ' ' || !S.co[i]) continue;
      var color = S.co[i];
      var arr = buckets.get(color);
      if (!arr) {
        arr = [];
        buckets.set(color, arr);
      }
      arr.push(i % S.cols, Math.floor(i / S.cols), ch);
    }

    buckets.forEach(function (arr, color) {
      ctx.fillStyle = color;
      for (var k = 0; k < arr.length; k += 3) {
        ctx.fillText(arr[k + 2], arr[k] * S.cellW, arr[k + 1] * S.cellH);
      }
    });
  }

  function findHit(t) {
    for (var i = 0; i < S.hit.length; i++) {
      if (S.hit[i].t === t) return S.hit[i];
    }
    return null;
  }

  function drawMarker() {
    var hn = S.newest ? findHit(S.newest) : null;
    if (!hn) return;

    var top = hn.sy - hn.H;
    var size = Math.max(9, S.fontSize * 0.84);

    ctx.save();
    ctx.font = '500 ' + size + 'px ' + FONT;
    ctx.fillStyle = AMBER;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('[BARU]', hn.sx, top - 7);
    ctx.fillText('|', hn.sx, top - 1);

    ctx.textBaseline = 'top';
    var half = Math.max(9, hn.W * 0.34);
    ctx.fillText('(', hn.sx - half, hn.sy + 2);
    ctx.fillText(')', hn.sx + half, hn.sy + 2);
    ctx.restore();
  }

  function drawSelection() {
    var aktif = S.hover ? S.hover.t : S.selected;
    if (!aktif) return;

    var hn = findHit(aktif);
    if (!hn) return;

    var size = Math.max(10, S.fontSize);
    var half = Math.max(9, hn.W * 0.55);

    ctx.save();
    ctx.font = '500 ' + size + 'px ' + FONT;
    ctx.fillStyle = AMBER;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    ctx.fillText('>', hn.sx - half, hn.sy - hn.H * 0.5);
    ctx.textAlign = 'left';
    ctx.fillText('<', hn.sx + half, hn.sy - hn.H * 0.5);
    ctx.restore();
  }

  function render() {
    var sky = currentSky();
    resetGrid();
    drawBackground(sky);
    drawOrb(sky);
    drawRidge(sky, 0);
    drawRidge(sky, 1);
    drawTrees(sky);
    drawFireflies(sky);
    flushGrid();
    drawMarker();
    drawSelection();
  }

  function tick(now) {
    if (!S.last) S.last = now;
    var dt = Math.min(0.1, (now - S.last) / 1000);
    S.last = now;
    if (!REDUCE) S.t += dt;

    if (now - S.lastDraw > 68) {
      S.lastDraw = now;
      render();
    }

    requestAnimationFrame(tick);
  }

  // ------------------------------------------------------------------ interaksi

  var panel = document.getElementById('panel');
  var tip = document.getElementById('tip');
  var pointers = new Map();
  var drag = null;
  var pinch = null;

  function markInteracted() { /* penanda untuk eksperimen berikutnya */ }

  function hitTest(px, py) {
    for (var i = S.hit.length - 1; i >= 0; i--) {
      var h = S.hit[i];
      var cx = h.sx + Math.round(h.t.lean * 1.2) * S.cellW;
      var cy = h.sy - h.H * 0.55;
      var rx = Math.max(14, h.W * 0.58);
      var ry = Math.max(14, h.H * 0.55);
      var dx = (px - cx) / rx;
      var dy = (py - cy) / ry;
      if (dx * dx + dy * dy <= 1) return h;
    }
    return null;
  }

  function showTip(h, px, py) {
    if (!h) {
      tip.dataset.on = '0';
      tip.setAttribute('aria-hidden', 'true');
      return;
    }
    document.getElementById('tip-nama').textContent = h.t.sp.nama;
    document.getElementById('tip-meta').textContent =
      fmtTanggal.format(parseDay(h.t.date)) + ' · hari ke-' + h.t.day;
    tip.style.left = px + 'px';
    tip.style.top = (py - 8) + 'px';
    tip.dataset.on = '1';
    tip.setAttribute('aria-hidden', 'false');
  }

  function setHover(h, px, py) {
    S.hover = h;
    showTip(h, px, py);
  }

  function select(t) {
    S.selected = t;
    if (!t) {
      panel.dataset.open = '0';
      panel.setAttribute('aria-hidden', 'true');
      return;
    }

    document.getElementById('p-eyebrow').textContent = 'HARI KE-' + t.day;
    document.getElementById('p-nama').textContent = t.sp.nama;
    document.getElementById('p-latin').textContent = t.sp.latin;
    document.getElementById('p-tanggal').textContent = fmtTanggal.format(parseDay(t.date));
    document.getElementById('p-tinggi').textContent = '± ' + Math.round(5 + t.h * 20) + ' m';
    document.getElementById('p-posisi').textContent = '#' + t.day + ' / ' + S.trees.length;

    var catatan = document.getElementById('p-catatan');
    if (t.notes) {
      catatan.textContent = t.notes;
      catatan.classList.remove('is-empty');
    } else {
      catatan.textContent = 'Belum ada catatan untuk pohon ini.';
      catatan.classList.add('is-empty');
    }

    panel.dataset.open = '1';
    panel.setAttribute('aria-hidden', 'false');
  }

  function zoomAt(px, factor) {
    var z0 = S.view.zoom;
    var z1 = clamp(z0 * factor, ZMIN, ZMAX);
    if (z1 === z0) return;
    var wx = S.view.x + px / z0;
    S.view.zoom = z1;
    S.view.x = wx - px / z1;
    clampView();
    markInteracted();
  }

  canvas.addEventListener('pointerdown', function (e) {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    markInteracted();

    if (pointers.size === 1) {
      drag = { id: e.pointerId, x: e.clientX, viewX: S.view.x, moved: 0 };
      setHover(null);
    } else if (pointers.size === 2) {
      var it = pointers.values();
      var a = it.next().value, b = it.next().value;
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: S.view.zoom, cx: (a.x + b.x) / 2 };
      drag = null;
    }
  });

  canvas.addEventListener('pointermove', function (e) {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pinch && pointers.size === 2) {
      var it = pointers.values();
      var a = it.next().value, b = it.next().value;
      var d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.d > 0) {
        var wx = S.view.x + pinch.cx / S.view.zoom;
        S.view.zoom = clamp(pinch.zoom * (d / pinch.d), ZMIN, ZMAX);
        S.view.x = wx - pinch.cx / S.view.zoom;
        clampView();
      }
      return;
    }

    if (drag && drag.id === e.pointerId) {
      var dx = e.clientX - drag.x;
      drag.moved = Math.max(drag.moved, Math.abs(dx));
      S.view.x = drag.viewX - dx / S.view.zoom;
      clampView();
      setHover(null);
      return;
    }

    if (pointers.size === 0) {
      var h = hitTest(e.clientX, e.clientY);
      setHover(h, e.clientX, e.clientY);
      canvas.style.cursor = h ? 'pointer' : 'grab';
    }
  });

  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag && drag.id === e.pointerId) {
      if (drag.moved < 8 && e.type === 'pointerup') {
        var h = hitTest(e.clientX, e.clientY);
        select(h ? h.t : null);
      }
      drag = null;
    }
  }

  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', function () { setHover(null); });

  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    var factor = Math.pow(1.0016, -e.deltaY);
    zoomAt(e.clientX, clamp(factor, 0.8, 1.25));
  }, { passive: false });

  document.getElementById('tutup').addEventListener('click', function () { select(null); });

  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') select(null);
    else if (e.key === 'ArrowLeft') { S.view.x -= 140 / S.view.zoom; clampView(); markInteracted(); }
    else if (e.key === 'ArrowRight') { S.view.x += 140 / S.view.zoom; clampView(); markInteracted(); }
    else if (e.key === '+' || e.key === '=') zoomAt(S.w / 2, 1.2);
    else if (e.key === '-') zoomAt(S.w / 2, 0.83);
    else if (e.key === '0') { S.view.zoom = clamp(S.w / S.worldW, ZMIN, 1.2); clampView(); markInteracted(); }
  });

  window.addEventListener('resize', resize);

  // -------------------------------------------------------------------- mode

  function parseDay(s) {
    var p = s.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }

  function dayKey(d) {
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  var fmtTanggal = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });

  function hitungRentet(rows) {
    if (!rows.length) return 0;
    var set = {};
    rows.forEach(function (r) { set[r.date] = 1; });
    var last = rows[rows.length - 1].date;
    var today = dayKey(new Date());
    var yesterday = dayKey(new Date(Date.now() - 864e5));
    if (last !== today && last !== yesterday) return 0;
    var n = 0;
    var d = parseDay(last);
    while (set[dayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  function pad3(n) { return String(n).padStart(3, '0'); }

  function perbaruiAngka(rows) {
    var set = {};
    rows.forEach(function (r) { set[r.species] = 1; });
    document.getElementById('n-pohon').textContent = pad3(rows.length);
    document.getElementById('n-rentet').textContent = pad3(hitungRentet(rows));
    document.getElementById('n-spesies').textContent = pad3(Object.keys(set).length);
  }

  function labelZona() {
    var off = -new Date().getTimezoneOffset();
    if (off === 420) return 'WIB';
    if (off === 480) return 'WITA';
    if (off === 540) return 'WIT';
    var z = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    return (z.split('/').pop() || 'waktu setempat').replace(/_/g, ' ');
  }

  function jam() {
    var d = new Date();
    var hh = d.getHours();
    var mm = d.getMinutes();
    var zona = labelZona();

    if (JAM_OVERRIDE !== null) {
      hh = Math.floor(JAM_OVERRIDE) % 24;
      mm = Math.round((JAM_OVERRIDE % 1) * 60);
      if (mm === 60) { mm = 0; hh = (hh + 1) % 24; }
      zona = 'pratinjau';
    }

    document.getElementById('jam').textContent =
      String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
    document.getElementById('zona').textContent = zona;
  }

  function parseTsv(text) {
    var map = new Map();
    text.split(/\r?\n/).forEach(function (line) {
      if (!line || line.trim().charAt(0) === '#') return;
      var f = line.split('\t');
      if (f.length < 6) return;
      map.set(f[0].trim(), {
        slug: f[0].trim(),
        nama: f[1].trim(),
        latin: f[2].trim(),
        hue: parseInt(f[3], 10),
        spread: parseFloat(f[4]),
        form: f[5].trim()
      });
    });
    return map;
  }

  function kosong() {
    document.getElementById('kosong').hidden = false;
    document.getElementById('n-pohon').textContent = '000';
    document.getElementById('n-rentet').textContent = '000';
    document.getElementById('n-spesies').textContent = '000';
    document.getElementById('p-nama').textContent = 'Hutan';
  }

  function frameInitial() {
    var target = Math.min(S.worldW * 1.14, Math.max(520, S.w * 1.15));
    S.view.zoom = clamp(S.w / target, 0.5, 1.2);
    var goal = S.newest ? treeWorldX(S.newest) - S.w * 0.58 / S.view.zoom : 0;
    S.view.x = goal;
    clampView();
  }

  function mulai() {
    resize();
    jam();
    setInterval(jam, 15000);
    requestAnimationFrame(tick);
    document.body.classList.add('siap');
  }

  fetch('data/forest.jsonl', { cache: 'no-cache' })
    .then(function (r) { return r.ok ? r.text() : ''; })
    .catch(function () { return ''; })
    .then(function (forestText) {
      return fetch('data/species.tsv', { cache: 'no-cache' })
        .then(function (r) { return r.ok ? r.text() : ''; })
        .catch(function () { return ''; })
        .then(function (speciesText) {
          var rows = [];
          (forestText || '').split(/\r?\n/).forEach(function (line) {
            if (!line.trim()) return;
            try { rows.push(JSON.parse(line)); } catch (e) { /* lewati */ }
          });
          rows.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
          rows.forEach(function (r, i) { if (!r.day) r.day = i + 1; });

          S.trees = buildTrees(rows, parseTsv(speciesText || ''));

          if (!rows.length) {
            kosong();
            mulai();
            return;
          }

          perbaruiAngka(rows);
          mulai();
          frameInitial();
          render();
        });
    });

  function buildTrees(rows, map) {
    var list = [];
    var fallback = { nama: 'Pohon', latin: '', hue: 132, spread: 1, form: 'round' };

    rows.forEach(function (r, i) {
      var sp = map.get(r.species) || fallback;
      var rnd = mulberry32(hash32((r.seed || r.date) + '|' + r.date));
      var depth = 0.14 + Math.pow(rnd(), 1.15) * 0.86;

      var t = {
        raw: r,
        day: r.day || i + 1,
        date: r.date,
        x: typeof r.x === 'number' ? r.x : rnd(),
        h: typeof r.h === 'number' ? r.h : 1,
        hue: r.hue || 0,
        sp: sp,
        depth: depth,
        lean: (rnd() - 0.5) * 0.9,
        phase: rnd() * TAU,
        notes: r.notes || '',
        spriteCache: {}
      };

      t.sprite = makeCanopySprite(t);
      list.push(t);
    });

    var newest = null;
    for (var i = 0; i < list.length; i++) {
      if (!newest || list[i].date > newest.date) newest = list[i];
    }
    S.newest = newest;

    list.sort(function (a, b) { return a.depth - b.depth; });
    return list;
  }
})();
