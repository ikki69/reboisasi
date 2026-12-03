/* Reboisasi — hutan digital.
   Semua pohon dirender prosedural dari seed-nya sendiri, jadi bentuknya
   tidak pernah berubah antar kunjungan. Tanpa dependency, tanpa build. */
(function () {
  'use strict';

  // ---------------------------------------------------------------- utilitas

  var TAU = Math.PI * 2;
  var DARK = [7, 12, 10];
  var ZMIN = 0.24;
  var ZMAX = 2.6;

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

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexRgb(s) {
    var n = parseInt(s.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function mix(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  function rgba(c, a) {
    return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + (a === undefined ? 1 : a) + ')';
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

  function parseDay(s) {
    var p = s.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }

  function dayKey(d) {
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  var fmtTanggal = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });

  // ------------------------------------------------------------------ langit

  var SKY = [
    [0.0, '#05090A', '#0A1411', '#101D18'],
    [4.6, '#070E12', '#101A22', '#2A2B33'],
    [6.0, '#20303C', '#5E5A55', '#B58968'],
    [7.2, '#547076', '#9BA69C', '#D8D0BC'],
    [9.0, '#5E8380', '#9FB6A4', '#D5DCC8'],
    [12.0, '#5C8A87', '#A6BCA7', '#DDE4D2'],
    [15.5, '#6E8F8A', '#B3BFA8', '#E4DBC2'],
    [17.6, '#47516A', '#99745E', '#E5A87B'],
    [18.8, '#222A3C', '#4B3A3B', '#6C4A3C'],
    [20.0, '#0C1218', '#141E1E', '#1B2A24'],
    [22.0, '#05090A', '#0A1411', '#101D18'],
    [24.0, '#05090A', '#0A1411', '#101D18']
  ].map(function (k) { return [k[0], hexRgb(k[1]), hexRgb(k[2]), hexRgb(k[3])]; });

  function skyAt(hour) {
    for (var i = 0; i < SKY.length - 1; i++) {
      var a = SKY[i], b = SKY[i + 1];
      if (hour >= a[0] && hour <= b[0]) {
        var t = (hour - a[0]) / (b[0] - a[0] || 1);
        return {
          top: mix(a[1], b[1], t),
          mid: mix(a[2], b[2], t),
          low: mix(a[3], b[3], t)
        };
      }
    }
    return { top: SKY[0][1], mid: SKY[0][2], low: SKY[0][3] };
  }

  function dayFactor(hour) {
    var raw = Math.sin(((hour - 6) / 12) * Math.PI);
    return clamp((raw + 0.22) / 1.05, 0, 1);
  }

  // ------------------------------------------------------------------- state

  var S = {
    trees: [], newest: null,
    w: 0, h: 0, dpr: 1, horizon: 0, ground: 0, sBase: 1, worldW: 1600,
    view: { x: 0, zoom: 1 },
    t: 0, last: 0, hover: null, selected: null,
    hit: [], stars: [], clouds: [], ridges: [], band: [],
    dijelajahi: false
  };

  var skyCache = { at: -1, hour: 0, light: 0, top: [0, 0, 0], mid: [0, 0, 0], low: [0, 0, 0] };

  function currentSky() {
    var now = new Date();
    var hour = now.getHours() + now.getMinutes() / 60;
    var bucket = Math.floor(hour * 20);
    if (bucket !== skyCache.at) {
      var sk = skyAt(hour);
      skyCache.at = bucket;
      skyCache.hour = hour;
      skyCache.light = dayFactor(hour);
      skyCache.top = sk.top;
      skyCache.mid = sk.mid;
      skyCache.low = sk.low;
    }
    return skyCache;
  }

  // -------------------------------------------------------------- bentuk pohon

  function blobPts(cx, cy, rx, ry, rnd) {
    var n = 16;
    var ph1 = rnd() * TAU;
    var ph2 = rnd() * TAU;
    var k1 = 0.13 + rnd() * 0.08;
    var k2 = 0.05 + rnd() * 0.05;
    var pts = [];
    for (var i = 0; i < n; i++) {
      var a = (i / n) * TAU;
      var m = 1 + k1 * Math.sin(3 * a + ph1) + k2 * Math.sin(5 * a + ph2);
      pts.push({ x: cx + Math.cos(a) * rx * m, y: cy + Math.sin(a) * ry * m });
    }
    return pts;
  }

  function makeCrown(form, spread, rnd) {
    var blobs = [];
    var sp = 0.74 + spread * 0.26;
    function add(cx, cy, rx, ry) {
      blobs.push(blobPts(cx, cy, rx, ry, rnd));
    }

    if (form === 'conical') {
      add(0, 0.06, 0.27 * sp, 0.110);
      add(0, -0.08, 0.22 * sp, 0.105);
      add(0.01, -0.21, 0.16 * sp, 0.095);
      add(0, -0.32, 0.085 * sp, 0.075);
    } else if (form === 'columnar') {
      add(0, 0.10, 0.150 * sp, 0.140);
      add(0.01, -0.06, 0.140 * sp, 0.140);
      add(-0.01, -0.21, 0.110 * sp, 0.125);
    } else if (form === 'umbrella') {
      add(0, -0.05, 0.42 * sp, 0.135);
      add(-0.20 * sp, 0.08, 0.20 * sp, 0.115);
      add(0.21 * sp, 0.07, 0.19 * sp, 0.110);
      add(0, -0.17, 0.21 * sp, 0.095);
    } else {
      add(0, -0.02, 0.290 * sp, 0.250);
      add(-0.15 * sp, 0.11, 0.170 * sp, 0.150);
      add(0.16 * sp, 0.09, 0.160 * sp, 0.145);
      add(0.02 * sp, -0.17, 0.165 * sp, 0.130);
    }
    return blobs;
  }

  function buildTrees(rows, map) {
    var list = [];
    var fallback = { nama: '', latin: '', hue: 132, spread: 1, form: 'round' };

    rows.forEach(function (r, i) {
      var sp = map.get(r.species) || fallback;
      var rnd = mulberry32(hash32((r.seed || r.date) + '|' + r.date));
      var depth = 0.14 + Math.pow(rnd(), 1.15) * 0.86;

      list.push({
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
        crown: makeCrown(sp.form, sp.spread, rnd),
        notes: r.notes || ''
      });
    });

    var newest = null;
    for (var i = 0; i < list.length; i++) {
      if (!newest || list[i].date > newest.date) newest = list[i];
    }
    S.newest = newest;

    list.sort(function (a, b) { return a.depth - b.depth; });
    return list;
  }

  // ------------------------------------------------------------------- kanvas

  var canvas = document.getElementById('hutan');
  var ctx = canvas.getContext('2d');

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
    S.horizon = h * 0.55;
    S.ground = h * 0.995;
    S.sBase = clamp(h / 900, 0.66, 1.3);

    S.worldW = clamp(700 + S.trees.length * 16, 1100, 6000);
    clampView();
    buildBackdrop();
  }

  function clampView() {
    var vw = S.w / S.view.zoom;
    var minX = 0;

    // Pohon terbaru tidak boleh tersembunyi di balik judul di kiri. Saat
    // hutan masih kecil, izinkan kamera bergeser sedikit ke kiri supaya
    // pohon hari ini duduk di sisi kanan teks.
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
    var i, W = S.w, hz = S.horizon;

    S.stars = [];
    var n = Math.round(clamp(W / 13, 46, 120));
    for (i = 0; i < n; i++) {
      var rs = mulberry32(1000 + i * 37);
      S.stars.push({
        x: rs() * W,
        y: rs() * hz * 0.9,
        r: 0.4 + rs() * 1.1,
        a: 0.16 + rs() * 0.5,
        ph: rs() * TAU
      });
    }

    S.clouds = [];
    for (i = 0; i < 5; i++) {
      var rc = mulberry32(700 + i * 91);
      S.clouds.push({
        x: rc() * W,
        y: hz * (0.16 + rc() * 0.46),
        w: W * (0.24 + rc() * 0.32),
        h: 16 + rc() * 30,
        a: 0.035 + rc() * 0.05
      });
    }

    S.ridges = [];
    [
      { base: hz + 2, amp: 36, seed: 2.1, k: 0.0042 },
      { base: hz + 16, amp: 27, seed: 5.7, k: 0.0071 },
      { base: hz + 32, amp: 21, seed: 9.3, k: 0.0105 }
    ].forEach(function (L) {
      var pts = [];
      for (var x = -60; x <= W + 60; x += 20) {
        var y = L.base - L.amp * (0.42 + 0.58 * Math.sin(x * L.k + L.seed) * Math.cos(x * L.k * 2.3 + L.seed * 1.7));
        pts.push([x, y]);
      }
      S.ridges.push({ pts: pts, base: L.base });
    });

    S.band = [];
    var nb = Math.round(clamp(W / 6, 120, 340));
    for (i = 0; i < nb; i++) {
      var rb = mulberry32(4400 + i * 53);
      S.band.push({
        x: rb() * (W + 40) - 20,
        w: 2 + rb() * 3.5,
        h: 2.5 + Math.pow(rb(), 2.2) * 9
      });
    }
  }

  // ------------------------------------------------------------------ gambar

  function drawOrb(light) {
    var hour = skyCache.hour;
    var p = (hour - 6) / 12;
    var isSun = p >= -0.08 && p <= 1.08;
    if (!isSun) {
      p = ((hour - 18 + 24) % 24) / 12;
      if (p > 1) return;
    }

    var x = S.w * (0.10 + 0.80 * p);
    var arc = Math.sin(clamp(p, 0, 1) * Math.PI);
    var y = S.horizon - arc * S.h * 0.60;
    var r = isSun ? S.h * 0.026 : S.h * 0.019;
    var warm = isSun ? [255, 226, 176] : [214, 224, 232];
    var alpha = isSun ? 0.15 + 0.45 * light : 0.28;

    var glow = ctx.createRadialGradient(x, y, 0, x, y, Math.max(80, S.h * 0.30));
    glow.addColorStop(0, rgba(warm, alpha * 0.6));
    glow.addColorStop(0.45, rgba(warm, alpha * 0.14));
    glow.addColorStop(1, rgba(warm, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(x - S.h * 0.32, y - S.h * 0.32, S.h * 0.64, S.h * 0.64);

    ctx.fillStyle = rgba(warm, isSun ? 0.72 + 0.25 * light : 0.4);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();

    if (isSun) {
      var core = ctx.createRadialGradient(x, y, 0, x, y, r * 2.6);
      core.addColorStop(0, rgba([255, 250, 232], 0.5 * (0.4 + light)));
      core.addColorStop(1, rgba([255, 250, 232], 0));
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(x, y, r * 2.6, 0, TAU);
      ctx.fill();
    }
  }

  function blobPath(blob, cx, cy, H, s, dx, dy) {
    var n = blob.length;
    function pt(i) {
      var q = blob[((i % n) + n) % n];
      return [cx + q.x * H * s + dx, cy + q.y * H * s + dy];
    }
    var a = pt(0), b = pt(1);
    ctx.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    for (var i = 1; i <= n; i++) {
      var cur = pt(i), next = pt(i + 1);
      ctx.quadraticCurveTo(cur[0], cur[1], (cur[0] + next[0]) / 2, (cur[1] + next[1]) / 2);
    }
    ctx.closePath();
  }

  function clusterPath(blobs, cx, cy, H, s, dx, dy) {
    ctx.beginPath();
    for (var i = 0; i < blobs.length; i++) blobPath(blobs[i], cx, cy, H, s, dx, dy);
  }

  function drawTree(t, sx, sy, H, light, skyLow) {
    var fog = (1 - t.depth) * 0.62;
    var hue = t.sp.hue + t.hue;
    var baseL = 0.068 + 0.19 * light + 0.028 * t.depth;
    if (t === S.newest) baseL += 0.06;

    var cBase = mix(hsl2rgb(hue, 0.38, baseL * 0.82), skyLow, fog);
    var cMid = mix(hsl2rgb(hue + 6, 0.41, baseL * 1.08), skyLow, fog * 0.94);
    var cHi = mix(hsl2rgb(hue + 12, 0.26, Math.min(0.62, baseL * 1.55 + 0.09 * (1 - light))), skyLow, fog * 0.75);
    var bark = mix(hsl2rgb(hue - 14, 0.22, Math.max(0.024, baseL * 0.55)), skyLow, fog * 0.9);

    var ox = t.lean * H * 0.13;
    var wb = Math.max(1.4, H * 0.095);
    var wt = Math.max(0.7, H * 0.028);
    var topY = sy - H * 0.74;

    if (t.depth > 0.42 && light > 0.14) {
      var sa = 0.055 + 0.05 * t.depth;
      ctx.fillStyle = 'rgba(0,0,0,' + sa.toFixed(3) + ')';
      ctx.beginPath();
      ctx.ellipse(sx, sy + 1, wb * 2.8, wb * 0.85, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,' + (sa * 1.3).toFixed(3) + ')';
      ctx.beginPath();
      ctx.ellipse(sx, sy + 1, wb * 1.5, wb * 0.45, 0, 0, TAU);
      ctx.fill();
    }

    // batang
    ctx.fillStyle = rgba(bark);
    ctx.beginPath();
    ctx.moveTo(sx - wb * 0.5, sy);
    ctx.quadraticCurveTo(sx + ox * 0.35, sy - H * 0.34, sx + ox - wt * 0.5, topY);
    ctx.lineTo(sx + ox + wt * 0.5, topY);
    ctx.quadraticCurveTo(sx + ox * 0.35, sy - H * 0.34, sx + wb * 0.5, sy);
    ctx.closePath();
    ctx.fill();

    // cabang
    if (H > 68) {
      ctx.strokeStyle = rgba(bark, 0.92);
      ctx.lineWidth = Math.max(0.8, wb * 0.34);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx + ox * 0.7, sy - H * 0.44);
      ctx.quadraticCurveTo(sx + ox - H * 0.05, sy - H * 0.50, sx + ox - H * 0.15, sy - H * 0.54);
      ctx.moveTo(sx + ox * 0.75, sy - H * 0.52);
      ctx.quadraticCurveTo(sx + ox + H * 0.06, sy - H * 0.58, sx + ox + H * 0.14, sy - H * 0.60);
      ctx.stroke();
    }

    // tajuk
    var cy = sy - H * 0.60;
    var sway = Math.sin(S.t * 0.5 + t.phase) * 0.008;
    var near = H > 78 && t.depth > 0.38;
    var dir = light > 0 ? (skyCache.hour < 12 ? 1 : -1) : 1;

    ctx.save();
    ctx.translate(sx + ox, cy);
    ctx.rotate(sway);
    ctx.translate(-(sx + ox), -cy);

    clusterPath(t.crown, sx + ox, cy, H, 1, 0, 0);

    if (t === S.newest) {
      // Rim tipis di luar tajuk: bentuk pohon tetap terbaca tanpa glow blob.
      ctx.fillStyle = 'rgba(198,255,184,0.30)';
      clusterPath(t.crown, sx + ox, cy, H, 1.07, 0, 0);
      ctx.fill();
      clusterPath(t.crown, sx + ox, cy, H, 1, 0, 0);
    }

    if (near) {
      var g = ctx.createRadialGradient(
        sx + ox - dir * H * 0.13, cy - H * 0.16, H * 0.02,
        sx + ox - dir * H * 0.02, cy - H * 0.02, H * 0.46
      );
      g.addColorStop(0, rgba(cHi));
      g.addColorStop(0.5, rgba(cMid));
      g.addColorStop(1, rgba(cBase));
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = rgba(cBase);
    }
    ctx.fill();

    ctx.restore();
  }

  function render() {
    var sk = currentSky();
    var light = sk.light;
    var dark = 1 - light;
    var W = S.w, H = S.h, hz = S.horizon, i;

    var sky = ctx.createLinearGradient(0, 0, 0, hz * 1.2);
    sky.addColorStop(0, rgba(sk.top));
    sky.addColorStop(0.58, rgba(sk.mid));
    sky.addColorStop(1, rgba(sk.low));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, hz + 2);

    if (dark > 0.12) {
      ctx.fillStyle = '#DEE8DE';
      for (i = 0; i < S.stars.length; i++) {
        var st = S.stars[i];
        var tw = 0.55 + 0.45 * Math.sin(S.t * 0.6 + st.ph);
        ctx.globalAlpha = dark * st.a * tw;
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    drawOrb(light);

    for (i = 0; i < S.clouds.length; i++) {
      var c = S.clouds[i];
      var cx = (c.x + S.t * (2.5 + i)) % (W + c.w * 2) - c.w;
      var cg = ctx.createRadialGradient(cx, c.y, 0, cx, c.y, c.w * 0.5);
      cg.addColorStop(0, rgba(mix(sk.mid, [255, 255, 255], 0.5), c.a * (0.5 + light)));
      cg.addColorStop(1, rgba(mix(sk.mid, [255, 255, 255], 0.5), 0));
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.ellipse(cx, c.y, c.w * 0.5, c.h, 0, 0, TAU);
      ctx.fill();
    }

    var haze = ctx.createLinearGradient(0, hz - H * 0.24, 0, hz + 8);
    haze.addColorStop(0, rgba(sk.low, 0));
    haze.addColorStop(1, rgba(sk.low, 0.30 + 0.28 * light));
    ctx.fillStyle = haze;
    ctx.fillRect(0, hz - H * 0.24, W, H * 0.24 + 8);

    for (i = 0; i < S.ridges.length; i++) {
      var r = S.ridges[i];
      ctx.fillStyle = rgba(mix(sk.low, DARK, 0.34 + i * 0.19));
      ctx.beginPath();
      ctx.moveTo(r.pts[0][0], r.pts[0][1]);
      for (var j = 1; j < r.pts.length; j++) ctx.lineTo(r.pts[j][0], r.pts[j][1]);
      ctx.lineTo(W + 60, r.base + 60);
      ctx.lineTo(-60, r.base + 60);
      ctx.closePath();
      ctx.fill();
    }

    var ground = ctx.createLinearGradient(0, hz, 0, H);
    ground.addColorStop(0, rgba(mix(sk.low, DARK, 0.58)));
    ground.addColorStop(0.35, rgba(mix(sk.low, DARK, 0.80)));
    ground.addColorStop(1, rgba(mix(sk.low, DARK, 0.96)));
    ctx.fillStyle = ground;
    ctx.fillRect(0, hz, W, H - hz);

    // treeline jauh
    ctx.fillStyle = rgba(mix(sk.low, DARK, 0.52));
    for (i = 0; i < S.band.length; i++) {
      var bnd = S.band[i];
      ctx.beginPath();
      ctx.ellipse(bnd.x, hz + 4, bnd.w, bnd.h, 0, Math.PI, TAU);
      ctx.fill();
    }

    // kabut yang menempel di tanah
    var mist = ctx.createLinearGradient(0, hz - 4, 0, hz + H * 0.10);
    mist.addColorStop(0, rgba(sk.low, 0.24 + 0.16 * light));
    mist.addColorStop(1, rgba(sk.low, 0));
    ctx.fillStyle = mist;
    ctx.fillRect(0, hz - 4, W, H * 0.10 + 4);

    S.hit.length = 0;
    var zoom = S.view.zoom;
    for (i = 0; i < S.trees.length; i++) {
      var t = S.trees[i];
      var sx = (treeWorldX(t) - S.view.x) * zoom;
      if (sx < -320 || sx > W + 320) continue;

      var p = Math.pow(t.depth, 1.25);
      var sy = hz + p * (S.ground - hz);
      var sc = (0.20 + 1.15 * Math.pow(t.depth, 1.15)) * S.sBase * zoom;
      var th = 200 * t.h * sc;
      if (t === S.newest) th = Math.max(th, 104 * S.sBase);

      drawTree(t, sx, sy, th, light, sk.low);
      S.hit.push({ t: t, sx: sx, sy: sy, H: th });
    }

    if (dark > 0.45) {
      ctx.globalCompositeOperation = 'lighter';
      for (i = 0; i < 34; i++) {
        var rnd = mulberry32(9000 + i * 17);
        var bx = rnd() * W;
        var by = hz + rnd() * (H - hz) * 0.95;
        var ph = rnd() * TAU;
        var fx = bx + Math.sin(S.t * 0.35 + ph) * 26;
        var fy = by + Math.cos(S.t * 0.27 + ph * 1.4) * 16;
        var blink = 0.25 + 0.75 * Math.pow(Math.max(0, Math.sin(S.t * 0.9 + ph * 2)), 2);

        ctx.globalAlpha = dark * blink * 0.5;
        ctx.fillStyle = '#C9D46A';
        ctx.beginPath();
        ctx.arc(fx, fy, 5, 0, TAU);
        ctx.fill();

        ctx.globalAlpha = dark * blink * 0.9;
        ctx.fillStyle = '#EDF0B4';
        ctx.beginPath();
        ctx.arc(fx, fy, 1.2, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    var aktif = S.hover ? S.hover.t : S.selected;
    if (aktif) {
      for (i = 0; i < S.hit.length; i++) {
        if (S.hit[i].t === aktif) {
          var hh = S.hit[i];
          var on = S.hover && S.hover.t === aktif;
          ctx.strokeStyle = 'rgba(201,168,124,' + (on ? 0.6 : 0.34) + ')';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(hh.sx, hh.sy + 1, Math.max(12, hh.H * 0.22), Math.max(3, hh.H * 0.05), 0, 0, TAU);
          ctx.stroke();
          break;
        }
      }
    }

    // Penanda pohon terbaru: pin kecil + cincin yang berdenyut pelan, supaya
    // pohon hari ini tetap ketemu meski tumbuh jauh di garis horizon.
    if (S.newest && S.newest !== aktif) {
      for (i = 0; i < S.hit.length; i++) {
        if (S.hit[i].t !== S.newest) continue;
        var hn = S.hit[i];
        var pulse = 0.5 + 0.5 * Math.sin(S.t * 1.6);
        var pinY = hn.sy - hn.H - 16;
        var haloR = Math.max(30, hn.H * 0.95);

        var halo = ctx.createRadialGradient(hn.sx, hn.sy - hn.H * 0.55, 0, hn.sx, hn.sy - hn.H * 0.55, haloR);
        halo.addColorStop(0, 'rgba(201,168,124,' + (0.06 + 0.04 * pulse) + ')');
        halo.addColorStop(1, 'rgba(201,168,124,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(hn.sx, hn.sy - hn.H * 0.55, haloR, 0, TAU);
        ctx.fill();

        ctx.strokeStyle = 'rgba(201,168,124,' + (0.18 + 0.14 * pulse) + ')';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(hn.sx, hn.sy + 1, Math.max(14, hn.H * 0.26), Math.max(4, hn.H * 0.06), 0, 0, TAU);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(201,168,124,' + (0.22 + 0.18 * pulse) + ')';
        ctx.beginPath();
        ctx.moveTo(hn.sx, pinY + 4);
        ctx.lineTo(hn.sx, hn.sy - hn.H + 2);
        ctx.stroke();

        ctx.fillStyle = 'rgba(201,168,124,' + (0.5 + 0.3 * pulse) + ')';
        ctx.beginPath();
        ctx.arc(hn.sx, pinY, 2.4, 0, TAU);
        ctx.fill();

        ctx.font = '500 8.5px "IBM Plex Mono", ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(201,168,124,' + (0.45 + 0.22 * pulse) + ')';
        ctx.fillText('BARU', hn.sx, pinY - 9);
        break;
      }
    }
  }

  function tick(now) {
    if (!S.last) S.last = now;
    var dt = Math.min(0.06, (now - S.last) / 1000);
    S.last = now;
    S.t += dt;
    render();
    requestAnimationFrame(tick);
  }

  // ------------------------------------------------------------------ interaksi

  var panel = document.getElementById('panel');
  var tip = document.getElementById('tip');
  var pointers = new Map();
  var drag = null;
  var pinch = null;

  function markInteracted() { S.dijelajahi = true; }

  function hitTest(px, py) {
    for (var i = S.hit.length - 1; i >= 0; i--) {
      var h = S.hit[i];
      var cx = h.sx + h.t.lean * h.H * 0.13;
      var cy = h.sy - h.H * 0.60;
      var rx = Math.max(16, h.H * 0.33);
      var ry = Math.max(18, h.H * 0.30);
      var dx = (px - cx) / rx;
      var dy = (py - cy) / ry;
      if (dx * dx + dy * dy <= 1) return h;
    }
    return null;
  }

  function showTip(h, px, py) {
    if (!h) { tip.dataset.on = '0'; tip.setAttribute('aria-hidden', 'true'); return; }
    document.getElementById('tip-nama').textContent = h.t.sp.nama;
    document.getElementById('tip-meta').textContent =
      fmtTanggal.format(parseDay(h.t.date)) + ' · hari ke-' + h.t.day;
    tip.style.left = px + 'px';
    tip.style.top = (py - 6) + 'px';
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
    document.getElementById('p-eyebrow').textContent = 'Spesimen · hari ke-' + t.day;
    document.getElementById('p-nama').textContent = t.sp.nama;
    document.getElementById('p-latin').textContent = t.sp.latin;
    document.getElementById('p-tanggal').textContent = fmtTanggal.format(parseDay(t.date));
    document.getElementById('p-tinggi').textContent = '± ' + Math.round(5 + t.h * 20) + ' m';
    document.getElementById('p-posisi').textContent = '#' + t.day + ' dari ' + S.trees.length;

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

  function perbaruiAngka(rows) {
    var set = {};
    rows.forEach(function (r) { set[r.species] = 1; });
    document.getElementById('n-pohon').textContent = rows.length;
    document.getElementById('n-rentet').textContent = hitungRentet(rows);
    document.getElementById('n-spesies').textContent = Object.keys(set).length;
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
    document.getElementById('jam').textContent =
      String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    document.getElementById('zona').textContent = labelZona();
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
    document.getElementById('p-nama').textContent = 'Hutan';
  }

  function frameInitial() {
    var target = Math.min(S.worldW, Math.max(520, S.w * 1.15));
    S.view.zoom = clamp(S.w / target, 0.5, 1.2);
    var goal = S.newest ? treeWorldX(S.newest) - S.w * 0.62 / S.view.zoom : 0;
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
        });
    });
})();
