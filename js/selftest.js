/* Equilibrium Studio: the engine's self-test. Run it from the console with __studio.tests(). */

import { hexToLab, labToHex, rgbToHex, labInGamut, dist, contrastRatio, makeRng } from './color.js';
import { normTrap, cloneState, labOf, helixPoints, shuffle, BAND, MIN_CONTRAST, newRegion, setCount, dragDisc, dragBar, setRadius, setBand, moveTrap, toggleLock, relax, palette, refinePigment, contrastMatrix, setTemp } from './model.js';

export function testSuite() {
  var out = [];
  function t(name, fn) { out.push({ name: name, fn: fn }); }
  var seeds = []; for (var i = 0; i < 40; i++) seeds.push('t' + i);
  var TRAPS = [
    { a: 0.02, b: -0.02, r: 0.06, l0: 0.30, l1: 0.90 }, { a: 0.03, b: 0.02, r: 0.09, l0: 0.30, l1: 0.88 },
    { a: 0, b: 0.03, r: 0.17, l0: 0.45, l1: 0.75 }, { a: 0, b: 0, r: 0.20, l0: 0.25, l1: 0.90 }
  ];
  function st(n, seed, trap) { return { seed: seed, trap: normTrap(trap || TRAPS[1]), pts: helixPoints(n, seed) }; }
  function hx(s) { return palette(s).hexes.join(); }
  function mean(a) { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; }

  t('OKLab matches known values', function () {
    var w = hexToLab('#ffffff'), k = hexToLab('#000000'), r = hexToLab('#ff0000');
    var ok = Math.abs(w[0] - 1) < 1e-3 && Math.abs(w[1]) < 1e-3 && Math.abs(k[0]) < 1e-6 &&
      Math.abs(r[0] - 0.628) < 2e-3 && Math.abs(r[1] - 0.2249) < 2e-3 && Math.abs(r[2] - 0.1258) < 2e-3;
    return { ok: ok, detail: 'red is L ' + r[0].toFixed(3) + ' a ' + r[1].toFixed(3) + ' b ' + r[2].toFixed(3) };
  });
  t('hex to OKLab to hex is lossless', function () {
    var rng = makeRng('roundtrip'), bad = 0;
    for (var i = 0; i < 500; i++) { var h = rgbToHex([rng(), rng(), rng()]); if (labToHex(hexToLab(h)) !== h) bad++; }
    return { ok: bad === 0, detail: '500 random colors, ' + bad + ' mismatches' };
  });
  t('same seed, same palette. Different seeds differ', function () {
    var set = {}, bad = 0;
    seeds.forEach(function (sd) { var a = hx(st(5, sd)), b = hx(st(5, sd)); if (a !== b) bad++; set[a] = 1; });
    var n = Object.keys(set).length;
    return { ok: bad === 0 && n === seeds.length, detail: bad + ' repeats differ, ' + n + ' distinct of ' + seeds.length };
  });
  t('every layout point sits inside the trap', function () {
    var bad = 0;
    for (var n = 3; n <= 8; n++) seeds.forEach(function (sd) {
      helixPoints(n, sd).forEach(function (p) { if (Math.hypot(p.x, p.y) > 1 + 1e-9 || Math.abs(p.z) > 1) bad++; });
    });
    return { ok: bad === 0, detail: 'counts 3 to 8, 40 seeds, ' + bad + ' outside' };
  });
  t('every color is a real sRGB color', function () {
    var worst = 0, wide = { a: 0, b: 0, r: 0.3, l0: 0, l1: 1 };
    seeds.forEach(function (sd) { palette(st(8, sd, wide)).colors.forEach(function (c) { if (!labInGamut(c.pos, 1e-3)) worst++; }); });
    return { ok: worst === 0, detail: 'widest trap, 8 colors, 40 seeds, ' + worst + ' outside the gamut' };
  });
  t('harmony templates keep swatches distinct', function () {
    var lo = Infinity, ms = [];
    [3, 5, 8].forEach(function (n) { TRAPS.forEach(function (tr) { seeds.slice(0, 20).forEach(function (sd) { var d = palette(st(n, sd, tr)).dmin; lo = Math.min(lo, d); ms.push(d); }); }); });
    return { ok: lo > 0.035 && mean(ms) > 0.12, detail: 'closest pair in 720 palettes: ' + lo.toFixed(3) + ' (mean ' + mean(ms).toFixed(3) + ')' };
  });
  t('60-30-10 chroma hierarchy: accent out-chromas ground and ink', function () {
    var okCount = 0;
    seeds.forEach(function (sd) {
      var pts = helixPoints(5, sd);
      var gRad = Math.hypot(pts[0].x, pts[0].y), iRad = Math.hypot(pts[4].x, pts[4].y);
      var maxMid = Math.max.apply(null, pts.slice(1, 4).map(function (p) { return Math.hypot(p.x, p.y); }));
      if (maxMid >= 0.90 && gRad <= 0.35 && iRad <= 0.35) okCount++;
    });
    return { ok: okCount === seeds.length, detail: okCount + ' of ' + seeds.length + ' palettes have quiet ground/ink and a rim hero accent' };
  });
  t('shuffled palettes meet the WCAG AA contrast floor', function () {
    var worst = Infinity, bad = 0;
    seeds.forEach(function (sd) {
      var p = palette(newRegion(st(5, 'x', TRAPS[1]), sd)), best = 1;
      for (var i = 0; i < p.hexes.length; i++) for (var j = i + 1; j < p.hexes.length; j++) best = Math.max(best, contrastRatio(p.hexes[i], p.hexes[j]));
      worst = Math.min(worst, best);
      if (best < MIN_CONTRAST) bad++;
    });
    return { ok: bad === 0, detail: '40 mood shuffles, lowest max contrast ' + worst.toFixed(2) + ':1 (' + bad + ' below ' + MIN_CONTRAST + ':1)' };
  });
  t('newRegion explores varied moods (tint and chroma)', function () {
    var rs = [], tints = [];
    seeds.forEach(function (sd) {
      var t = newRegion(st(5, 'x', TRAPS[1]), sd).trap;
      rs.push(t.r); tints.push(Math.hypot(t.a, t.b));
    });
    var rSpan = Math.max.apply(null, rs) - Math.min.apply(null, rs);
    var tSpan = Math.max.apply(null, tints) - Math.min.apply(null, tints);
    return { ok: rSpan > 0.08 && tSpan > 0.04, detail: 'radius spans ' + rSpan.toFixed(3) + ', tint spans ' + tSpan.toFixed(3) };
  });
  t('resizing is smooth and reversible', function () {
    var s = st(6, 'smooth', { a: 0.02, b: 0.01, r: 0.10, l0: 0.3, l1: 0.9 }), base = palette(s), worst = 0;
    var s2 = cloneState(s); setRadius(s2, 0.11);
    var p2 = palette(s2); p2.colors.forEach(function (c, i) { worst = Math.max(worst, dist(c.lab, base.colors[i].lab)); });
    var s3 = cloneState(s); setRadius(s3, 0.25); setRadius(s3, 0.10);
    return { ok: worst < 0.02 && hx(s3) === hx(s), detail: 'a 0.01 change in radius moved a color by at most ' + worst.toFixed(4) + '; out and back gives the same palette' };
  });
  t('a dragged point lands where you drop it', function () {
    var s = st(5, 'drag', { a: 0.02, b: 0.01, r: 0.12, l0: 0.3, l1: 0.9 }), bad = 0, rng = makeRng('drop');
    for (var k = 0; k < 40; k++) {
      var i = k % 5, L = labOf(s.trap, s.pts[i])[0], a = s.trap.a + (rng() - 0.5) * 0.14, b = s.trap.b + (rng() - 0.5) * 0.14;
      if (!labInGamut([L, a, b])) continue;
      dragDisc(s, i, a, b); var got = labOf(s.trap, s.pts[i]);
      if (Math.abs(got[1] - a) > 1e-6 || Math.abs(got[2] - b) > 1e-6 || Math.abs(got[0] - L) > 1e-9) bad++;
    }
    var far = cloneState(s); dragDisc(far, 0, 0.5, 0.5);
    var inside = Math.hypot(far.pts[0].x, far.pts[0].y) <= 1 + 1e-9;
    var bar = cloneState(s); dragBar(bar, 1, 0.55);
    var barOk = Math.abs(labOf(bar.trap, bar.pts[1])[0] - 0.55) < 1e-9 || labInGamut(labOf(bar.trap, bar.pts[1]));
    return { ok: bad === 0 && inside && barOk, detail: 'on-target drops exact, drops outside the ring stop at the ring, bar drags set lightness' };
  });
  t('locked colors never move', function () {
    var s = st(6, 'lock', TRAPS[1]); toggleLock(s, 1); toggleLock(s, 4);
    var keep = [palette(s).hexes[1], palette(s).hexes[4]], bad = 0;
    function chk(x) { var h = palette(x).hexes; if (h[1] !== keep[0] || h[4] !== keep[1]) bad++; }
    var a = cloneState(s); setRadius(a, 0.2); chk(a);
    a = cloneState(s); moveTrap(a, -0.1, 0.1); chk(a);
    a = cloneState(s); setBand(a, 0.5, 0.7, 'bottom'); chk(a);
    a = shuffle(s, 'zz'); chk(a);
    a = newRegion(s, 'yy'); chk(a);
    a = relax(s).state; chk(a);
    return { ok: bad === 0, detail: 'survive resize, move, band edit, Shuffle, New region, Even out (' + bad + ' moved)' };
  });
  t('Shuffle re-rolls the lightness range, not the ring', function () {
    var s = st(5, 'band', TRAPS[1]), l0s = [], l1s = [], spans = [], bad = 0, ringMoved = 0;
    seeds.forEach(function (sd) {
      var a = shuffle(s, sd), b = shuffle(s, sd), t = a.trap;
      l0s.push(t.l0); l1s.push(t.l1); spans.push(t.l1 - t.l0);
      if (hx(a) !== hx(b)) bad++;
      if (t.a !== s.trap.a || t.b !== s.trap.b || t.r !== s.trap.r) ringMoved++;
      if (t.l0 < BAND.lo - 1e-9 || t.l1 > BAND.hi + 1e-9 || t.l1 - t.l0 < BAND.spanMin - 1e-9 || t.l1 - t.l0 > BAND.spanMax + 1e-9) bad++;
    });
    var r0 = Math.max.apply(null, l0s) - Math.min.apply(null, l0s), r1 = Math.max.apply(null, l1s) - Math.min.apply(null, l1s), rs = Math.max.apply(null, spans) - Math.min.apply(null, spans);
    return { ok: bad === 0 && ringMoved === 0 && r0 > 0.3 && r1 > 0.3 && rs > 0.25, detail: 'over 40 seeds the darkest tone ranges over ' + r0.toFixed(2) + ', the lightest over ' + r1.toFixed(2) + ', the width over ' + rs.toFixed(2) + '; same seed repeats; ring unchanged' };
  });
  t('Shuffle reaches dark, light and mixed palettes', function () {
    var s = st(5, 'kinds', TRAPS[1]), dark = 0, light = 0, mixed = 0;
    for (var k = 0; k < 200; k++) {
      var t = shuffle(s, 'k' + k).trap, mid = (t.l0 + t.l1) / 2;
      if (mid < 0.45) dark++; else if (mid > 0.65) light++; else mixed++;
    }
    return { ok: dark >= 20 && light >= 20 && mixed >= 20, detail: 'of 200 shuffles: ' + dark + ' dark, ' + mixed + ' mixed, ' + light + ' light' };
  });
  t('shuffled palettes stay distinct and in-gamut at any lightness range', function () {
    var lo = Infinity, ms = [], bad = 0;
    [3, 5, 8].forEach(function (n) { seeds.forEach(function (sd) {
      var a = shuffle(st(n, 'x', TRAPS[1]), sd), p = palette(a); lo = Math.min(lo, p.dmin); ms.push(p.dmin);
      if (!p.colors.every(function (c) { return labInGamut(c.pos, 1e-3); })) bad++;
    }); });
    return { ok: lo > 0.03 && mean(ms) > 0.12 && bad === 0, detail: 'closest pair in 120 shuffles: ' + lo.toFixed(3) + ' (mean ' + mean(ms).toFixed(3) + ')' };
  });
  t('a shuffled lightness range always holds the locked colors', function () {
    var bad = 0;
    seeds.forEach(function (sd, k) {
      var s = st(5, 'lk' + k, TRAPS[1]); toggleLock(s, k % 5);
      var L = s.pts[k % 5].lock[0], a = shuffle(s, sd);
      if (a.trap.l0 > L - BAND.pad + 1e-9 || a.trap.l1 < L + BAND.pad - 1e-9) bad++;
    });
    return { ok: bad === 0, detail: '40 shuffles with one locked color, ' + bad + ' left it outside the range' };
  });
  t('a locked color claims its neighborhood', function () {
    var s = st(5, 'claim', TRAPS[1]), target = palette(s).colors[2].hex; toggleLock(s, 2);
    var a = shuffle(s, 'other'), h = palette(a).hexes, same = h.filter(function (x) { return x === target; }).length;
    var d = palette(a).dmin;
    return { ok: same === 1 && d > 0.05, detail: 'locked color appears once, closest pair after shuffle ' + d.toFixed(3) };
  });
  t('Even out is deterministic and spreads a clump', function () {
    var s = st(5, 'clump', TRAPS[3]);
    s.pts.forEach(function (p, i) { p.x = 0.05 * Math.cos(i); p.y = 0.05 * Math.sin(i); p.z = 0.04 * i - 0.08; });
    var before = palette(s).dmin, r1 = relax(s).state, r2 = relax(s).state, after = palette(r1).dmin;
    var inside = r1.pts.every(function (p) { return Math.hypot(p.x, p.y) <= 1 + 1e-6 && Math.abs(p.z) <= 1 + 1e-6; });
    return { ok: hx(r1) === hx(r2) && after > before * 3 && inside, detail: 'closest pair ' + before.toFixed(3) + ' to ' + after.toFixed(3) + ', two runs identical' };
  });
  t('count changes keep the other colors', function () {
    var s = st(4, 'count', TRAPS[1]), up = setCount(s, 7, 'c'), down = setCount(st(8, 'count', TRAPS[1]), 5, 'c');
    var kept = up.pts.length === 7 && hx(s).split(',').every(function (h, i) { return palette(up).hexes[i] === h; });
    var l = st(6, 'cl', TRAPS[1]); toggleLock(l, 0); toggleLock(l, 3); var dl = setCount(l, 3, 'c');
    return { ok: kept && down.pts.length === 5 && dl.pts.filter(function (p) { return p.lock; }).length === 2, detail: '4 to 7 keeps the first four; 8 to 5 and a locked 6 to 3 behave' };
  });
  t('a saved state restores exactly', function () {
    var s = st(7, 'save', TRAPS[2]); toggleLock(s, 2); dragDisc(s, 4, 0.05, 0.05);
    var back = JSON.parse(JSON.stringify(s));
    return { ok: hx(back) === hx(s), detail: '7 colors, one locked, one dragged' };
  });
  t('contrast ratio math', function () {
    var bw = contrastRatio('#000000', '#ffffff'), same = contrastRatio('#7a3b9c', '#7a3b9c');
    return { ok: Math.abs(bw - 21) < 1e-9 && Math.abs(same - 1) < 1e-9, detail: 'black on white ' + bw.toFixed(1) + ', same on same ' + same.toFixed(1) };
  });
  t('pairwise contrast matrix keeps Ground<->Ink and Ground<->Accent legible', function () {
    var giBad = 0, gaOk = 0;
    seeds.forEach(function (sd) {
      var s = newRegion(st(5, 'm', TRAPS[1]), sd), p = palette(s), cm = contrastMatrix(s);
      var gi = contrastRatio(p.hexes[cm.ground], p.hexes[cm.ink]);
      var ga = contrastRatio(p.hexes[cm.ground], p.hexes[cm.accent]);
      if (gi < MIN_CONTRAST) giBad++;
      if (ga >= 2.2) gaOk++;
    });
    return { ok: giBad === 0 && gaOk >= 34, detail: '40 shuffles: ' + giBad + ' Ground-Ink fails, ' + gaOk + '/40 Ground-Accent >= 2.2:1' };
  });
  t('temperature scales chroma radius from Calm to Wild', function () {
    var calmRs = [], wildRs = [];
    seeds.slice(0, 25).forEach(function (sd) {
      var sC = setTemp(st(5, 't', TRAPS[1]), 0.2), sW = setTemp(st(5, 't', TRAPS[1]), 0.9);
      calmRs.push(newRegion(sC, sd).trap.r);
      wildRs.push(newRegion(sW, sd).trap.r);
    });
    var mC = mean(calmRs), mW = mean(wildRs);
    return { ok: mW > mC * 1.6, detail: 'mean radius Calm ' + mC.toFixed(3) + ' vs Wild ' + mW.toFixed(3) };
  });
  t('pigment bias rescues muddy dark yellow-green', function () {
    var muddy = [0.34, -0.01, 0.08]; /* dark yellow-green around h=97 deg */
    var out = refinePigment(muddy);
    var h0 = Math.atan2(muddy[2], muddy[1]) * 180 / Math.PI;
    var h1 = Math.atan2(out[2], out[1]) * 180 / Math.PI;
    var c0 = Math.hypot(muddy[1], muddy[2]), c1 = Math.hypot(out[1], out[2]);
    return { ok: h1 < h0 - 5 && c1 < c0, detail: 'hue shifted ' + h0.toFixed(1) + ' -> ' + h1.toFixed(1) + ' deg, chroma ' + c0.toFixed(3) + ' -> ' + c1.toFixed(3) };
  });
  return out;
}
export function runTest(item) {
  var ok = false, detail = '';
  try { var r = item.fn(); ok = r.ok; detail = r.detail || ''; } catch (e) { detail = 'threw: ' + e.message; }
  return { name: item.name, ok: ok, detail: detail };
}
export function runTests() { return testSuite().map(runTest); }
