/* Equilibrium Studio: model.
   A palette is a few points held inside a trap, a cylinder in OKLab (a disc of hue and
   chroma, times a bar of lightness). Each point is stored in trap coordinates, so resizing
   the trap scales the palette with it. A locked point is stored as an absolute color and
   ignores the trap. Layout uses art-directed harmony templates, non-linear value curves,
   lightness-driven hue shifting, and a WCAG contrast floor. */

import { clamp, lerp, makeRng, hexToLab, labToHex, clipToGamut, dist, lchOf, contrastRatio } from './color.js';

/* ---------- the trap ---------- */
export var AB = 0.34;   /* half-width of the a-b plane the editor shows */
export var LIM = { rMin: 0.02, rMax: 0.30, span: 0.08, center: 0.30 };
var TAU = Math.PI * 2, DEG = Math.PI / 180;
export var MIN_CONTRAST = 4.5;

export var HARMONIES = ['Analogous + Accent', 'Mono + Pop', 'Duotone', 'Triadic'];
export function harmonyName(seed) {
  var r = makeRng(String(seed) + ':meta');
  return HARMONIES[Math.floor(r() * HARMONIES.length)];
}

export function normTrap(t) {
  var l0 = clamp(t.l0, 0, 1 - LIM.span), l1 = clamp(t.l1, l0 + LIM.span, 1);
  return { a: clamp(t.a, -LIM.center, LIM.center), b: clamp(t.b, -LIM.center, LIM.center), r: clamp(t.r, LIM.rMin, LIM.rMax), l0: l0, l1: l1 };
}
export function cloneState(s) { return JSON.parse(JSON.stringify(s)); }

/* in-gamut color of a point */
export function labOf(trap, p) {
  if (p.lock) return p.lock.slice();
  return clipToGamut([trap.l0 + (p.z + 1) / 2 * (trap.l1 - trap.l0), trap.a + p.x * trap.r, trap.b + p.y * trap.r]);
}
export function coordsOf(trap, lab) {
  return { x: (lab[1] - trap.a) / trap.r, y: (lab[2] - trap.b) / trap.r, z: (lab[0] - trap.l0) / (trap.l1 - trap.l0) * 2 - 1 };
}

/* ---------- pigment taste bias (avoids muddy dark yellow-green & harsh digital cyan) ---------- */
export function refinePigment(lab) {
  var L = lab[0], a = lab[1], b = lab[2], C = Math.hypot(a, b);
  if (C < 1e-4) return lab;
  var h = Math.atan2(b, a) * 180 / Math.PI;
  if (h < 0) h += 360;

  /* 1. Muddy dark yellow-green zone (h 78..132, low L): nudge warmer toward umber or deeper toward forest */
  if (L < 0.50 && h > 78 && h < 132 && C > 0.025) {
    var depth = (0.50 - L) / 0.38;
    var shift = h < 110 ? -22 * depth : 16 * depth;
    var nh = (h + shift) * DEG;
    var nc = C * (1 - 0.16 * depth);
    a = nc * Math.cos(nh);
    b = nc * Math.sin(nh);
  }
  /* 2. Harsh electric digital cyan (h 185..215, high C): cool gently toward editorial teal/cerulean */
  else if (h > 185 && h < 215 && C > 0.09) {
    var excess = clamp((C - 0.09) / 0.10, 0, 1);
    var nh2 = (h + 12 * excess) * DEG;
    var nc2 = C * (1 - 0.14 * excess);
    a = nc2 * Math.cos(nh2);
    b = nc2 * Math.sin(nh2);
  }
  return clipToGamut([L, a, b]);
}

/* ---------- layout: role-based harmony templates, non-linear lightness curves & hue shifting ----------
   Index 0 is the lightest (ground), index n-1 is the darkest (ink).
   Ground and ink stay quiet near the trap center; midtones carry the harmony; one hero accent
   sits near the rim for 60-30-10 chroma hierarchy. Hue shifts gently across lightness. */
function lightnessCurve(t, curveKind, n, temp) {
  /* t goes 0 (lightest) -> 1 (darkest); returns z in [0.96, -0.96].
     Higher temperature produces more dramatic value grouping. */
  var u = t;
  var pBase = n > 6 ? 1.18 : 1.30;
  var p = lerp(1.08, pBase + 0.18, temp);
  if (curveKind === 1) u = Math.pow(t, p);                            /* high-key: airy lights, anchored dark */
  else if (curveKind === 2) u = 1 - Math.pow(1 - t, p);               /* low-key: moody darks, crisp light */
  else if (curveKind === 3) u = lerp(t, t * t * (3 - 2 * t), lerp(0.25, 0.75, temp)); /* high-contrast */
  return lerp(0.96, -0.96, u);
}

export function helixPoints(n, seed, temp) {
  temp = temp === undefined ? 0.55 : clamp(temp, 0, 1);
  var r = makeRng(seed);
  var hIdx = Math.floor(makeRng(String(seed) + ':meta')() * HARMONIES.length);
  var curveKind = Math.floor(r() * 4);
  var phase = r() * TAU;
  var dir = r() < 0.5 ? 1 : -1;
  var shiftDir = r() < 0.5 ? 1 : -1;
  var shiftAmt = lerp(10, 28, temp) * DEG + r() * 6 * DEG; /* light-to-shadow temperature curve */

  /* pick which midtone slot is the hero accent (never ground=0 or ink=n-1 when n >= 3) */
  var midCount = Math.max(1, n - 2);
  var accentSlot = n <= 2 ? n - 1 : 1 + Math.floor(r() * midCount);
  var accentOffset = (lerp(130, 165, temp) + r() * lerp(35, 70, temp)) * DEG * dir;
  var spreadScale = lerp(0.72, 1.25, temp);

  var out = [];
  for (var i = 0; i < n; i++) {
    var t = n === 1 ? 0.5 : i / (n - 1);
    var z = lightnessCurve(t, curveKind, n, temp);
    var isGround = i === 0;
    var isInk = i === n - 1;
    var isAccent = i === accentSlot;
    var parity = (i % 2 === 0) ? 1 : -1;

    /* base angle & chroma radius by template and role */
    var ang = phase;
    var rad = 0.55;

    if (hIdx === 0) {
      /* Analogous + Accent */
      if (isAccent) {
        ang = phase + accentOffset;
        rad = 0.92 + r() * 0.08;
      } else if (isGround || isInk) {
        ang = phase + (isGround ? 1 : -1) * (10 + r() * 14) * spreadScale * DEG * dir;
        rad = lerp(0.10, 0.20, temp) + r() * 0.12;
      } else {
        var fracMid = (i - 0.5) / midCount - 0.5;
        ang = phase + fracMid * (46 + r() * 22) * spreadScale * DEG * dir;
        rad = 0.52 + parity * 0.14 + (r() - 0.5) * 0.10;
      }
    } else if (hIdx === 1) {
      /* Mono + Pop */
      if (isAccent) {
        ang = phase + (125 + r() * 90) * DEG * dir;
        rad = 0.94 + r() * 0.06;
      } else if (isGround || isInk) {
        ang = phase + (r() - 0.5) * 14 * spreadScale * DEG;
        rad = lerp(0.09, 0.18, temp) + r() * 0.11;
      } else {
        ang = phase + parity * (8 + r() * 10) * spreadScale * DEG;
        rad = 0.46 + parity * 0.18 + (r() - 0.5) * 0.08;
      }
    } else if (hIdx === 2) {
      /* Duotone: warm/cool split across light & dark halves */
      var split = (150 + r() * 45) * DEG * dir;
      var inSecondHalf = i >= Math.ceil(n / 2);
      ang = phase + (inSecondHalf ? split : 0) + parity * (8 + r() * 12) * spreadScale * DEG;
      if (isAccent) rad = 0.92 + r() * 0.08;
      else if (isGround || isInk) rad = lerp(0.12, 0.22, temp) + r() * 0.12;
      else rad = 0.62 + parity * 0.14 + (r() - 0.5) * 0.10;
    } else {
      /* Triadic Editorial */
      var triadStep = (110 + r() * 22) * DEG * dir;
      if (isAccent) {
        ang = phase + triadStep;
        rad = 0.92 + r() * 0.08;
      } else if (isGround || isInk) {
        ang = phase + (isInk ? -triadStep : 0) * 0.5 + (r() - 0.5) * 16 * spreadScale * DEG;
        rad = lerp(0.11, 0.20, temp) + r() * 0.12;
      } else {
        var branch = (i % 2 === 0) ? -triadStep : 0;
        ang = phase + branch + (r() - 0.5) * 24 * spreadScale * DEG;
        rad = 0.56 + parity * 0.14 + (r() - 0.5) * 0.10;
      }
    }

    /* apply lightness-driven hue shift (highlights vs shadows) */
    ang += z * shiftDir * shiftAmt;
    rad = clamp(rad, 0.08, 1);
    out.push({ x: rad * Math.cos(ang), y: rad * Math.sin(ang), z: z, lock: null });
  }
  return out;
}
export function defaultState(n, seed) {
  var temp = 0.55;
  var trap = normTrap({ a: 0.025, b: 0.02, r: 0.12, l0: 0.24, l1: 0.92 });
  return solveContrastMatrix(layout({ seed: String(seed), temp: temp, trap: trap, pts: helixPoints(n || 5, seed, temp) }, seed));
}
/* New points for every unlocked slot; each locked color claims the nearest slot. Applies pigment refinement. */
export function layout(state, seed) {
  var s = cloneState(state), n = s.pts.length, tr = s.trap, free = [], locks = [];
  var temp = s.temp === undefined ? 0.55 : s.temp;
  s.pts.forEach(function (p, i) { if (p.lock) locks.push(p.lock); else free.push(i); });
  var base = helixPoints(n, seed, temp);
  locks.forEach(function (lab) {
    var bi = 0, bd = Infinity;
    base.forEach(function (p, j) { var d = dist(labOf(tr, p), lab); if (d < bd) { bd = d; bi = j; } });
    base.splice(bi, 1);
  });
  free.forEach(function (idx, k) {
    var pt = base[k];
    var refined = refinePigment(labOf(tr, pt));
    var c = coordsOf(tr, refined);
    var m = Math.hypot(c.x, c.y);
    if (m > 1) { c.x /= m; c.y /= m; }
    s.pts[idx] = { x: c.x, y: c.y, z: clamp(c.z, -1, 1), lock: null };
  });
  s.seed = String(seed);
  return s;
}
/* Shuffle: a new lightness range, then a new harmony inside it. The range is how dark and how light the palette gets,
   and how wide it is. Any locked color keeps its place and the range is stretched to hold it. The ring (hue and chroma) is left as the user set it. */
export var BAND = { lo: 0.12, hi: 0.98, spanMin: 0.40, spanMax: 0.84, pad: 0.03 };
function rollBand(seed, lockLs) {
  var rng = makeRng(seed + ':band'), mode = rng(), span, l0, l1;
  if (mode < 0.25) {
    /* dark-leaning / nocturnal */
    span = BAND.spanMin + rng() * 0.22;
    l0 = BAND.lo + rng() * 0.08;
    l1 = l0 + span;
  } else if (mode < 0.50) {
    /* light-leaning / airy */
    span = BAND.spanMin + rng() * 0.22;
    l1 = BAND.hi - rng() * 0.06;
    l0 = l1 - span;
  } else {
    /* full-range editorial */
    span = BAND.spanMin + rng() * (BAND.spanMax - BAND.spanMin);
    l0 = BAND.lo + rng() * (BAND.hi - BAND.lo - span);
    l1 = l0 + span;
  }
  lockLs.forEach(function (L) { l0 = Math.min(l0, L - BAND.pad); l1 = Math.max(l1, L + BAND.pad); });
  return { l0: l0, l1: l1 };
}
/* Huemint-inspired role contrast adjacency matrix: returns target minimum WCAG contrast ratios
   for pairs of roles that touch (Ground<->Ink, Ground<->Accent, Ink<->Accent, adjacent mids). */
export function contrastMatrix(state) {
  var n = state.pts.length, tr = state.trap;
  var temp = state.temp === undefined ? 0.55 : state.temp;
  var items = state.pts.map(function (p, i) { var lab = labOf(tr, p); return { idx: i, L: lab[0], C: Math.hypot(lab[1], lab[2]) }; });
  var byL = items.slice().sort(function (a, b) { return b.L - a.L; });
  var ground = byL[0].idx, ink = byL[n - 1].idx;
  var mids = byL.slice(1, -1);
  var accent = mids.length ? mids.slice().sort(function (a, b) { return b.C - a.C; })[0].idx : byL[Math.floor(n / 2)].idx;

  var M = [];
  for (var i = 0; i < n; i++) { M[i] = []; for (var j = 0; j < n; j++) M[i][j] = 0; }
  function setPair(a, b, v) { if (a !== b) { M[a][b] = Math.max(M[a][b], v); M[b][a] = Math.max(M[b][a], v); } }

  /* Specimen-driven contrast targets (Huemint-style layout graph) */
  var spec = state.specimen || 'web';
  var giBase = spec === 'web' ? 7.2 : (spec === 'brand' ? 6.6 : 6.0);
  var gaBase = spec === 'brand' ? 3.8 : (spec === 'web' ? 3.4 : 2.8);
  var iaBase = spec === 'brand' ? 2.6 : 2.0;

  setPair(ground, ink, lerp(giBase, Math.max(4.8, giBase - 1.8), temp));
  setPair(ground, accent, lerp(gaBase, Math.max(2.4, gaBase - 0.8), temp));
  setPair(ink, accent, iaBase);
  for (var k = 0; k < byL.length - 1; k++) setPair(byL[k].idx, byL[k + 1].idx, 1.32);

  return { matrix: M, ground: ground, ink: ink, accent: accent };
}

/* Solve the pairwise contrast adjacency matrix by nudging unlocked points' lightness (and widening
   the lightness band only if needed to meet the Ground<->Ink legibility target). */
export function solveContrastMatrix(state) {
  var s = cloneState(state);
  if (s.pts.every(function (p) { return p.lock; })) return s;
  var cm = contrastMatrix(s), M = cm.matrix, n = s.pts.length;

  /* Step 1: ensure band can support Ground <-> Ink minimum contrast */
  var mid = (s.trap.l0 + s.trap.l1) / 2;
  var dLo = mid < 0.50 ? 0.05 : 0.025;
  var dHi = mid > 0.60 ? 0.05 : 0.025;
  var giTarget = Math.max(MIN_CONTRAST, M[cm.ground][cm.ink]);
  for (var bStep = 0; bStep < 14; bStep++) {
    var gHex = labToHex(labOf(s.trap, s.pts[cm.ground]));
    var iHex = labToHex(labOf(s.trap, s.pts[cm.ink]));
    if (contrastRatio(gHex, iHex) >= giTarget) break;
    s.trap = normTrap(Object.assign({}, s.trap, {
      l0: Math.max(BAND.lo, s.trap.l0 - dLo),
      l1: Math.min(BAND.hi, s.trap.l1 + dHi)
    }));
  }

  /* Step 2: pairwise lightness relaxation against M[i][j] + minimum perceptual separation */
  for (var iter = 0; iter < 18; iter++) {
    var moved = false;
    var labs = s.pts.map(function (p) { return labOf(s.trap, p); });
    var hexes = labs.map(labToHex);
    for (var a = 0; a < n; a++) {
      for (var b = a + 1; b < n; b++) {
        var req = M[a][b], dLab = dist(labs[a], labs[b]);
        var needContrast = req > 0 && contrastRatio(hexes[a], hexes[b]) < req;
        var tooClose = dLab < 0.048;
        if (!needContrast && !tooClose) continue;
        var aLighter = labs[a][0] >= labs[b][0];
        var push = needContrast ? clamp((req - contrastRatio(hexes[a], hexes[b])) / req * 0.14, 0.015, 0.09) : 0.03;
        if (!s.pts[a].lock) {
          s.pts[a].z = clamp(s.pts[a].z + (aLighter ? push : -push), -1, 1);
          moved = true;
        }
        if (!s.pts[b].lock) {
          s.pts[b].z = clamp(s.pts[b].z + (aLighter ? -push : push), -1, 1);
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
  return s;
}
export function ensureContrast(state) { return solveContrastMatrix(state); }

export function setTemp(state, temp) {
  state.temp = clamp(temp, 0, 1);
  return state;
}
export function setSpecimen(state, mode) {
  state.specimen = mode || 'web';
  return state;
}
export function shuffle(state, seed) {
  var s = cloneState(state), band = rollBand(seed, s.pts.filter(function (p) { return p.lock; }).map(function (p) { return p.lock[0]; }));
  s.trap = normTrap(Object.assign({}, s.trap, band));
  return solveContrastMatrix(layout(s, seed));
}
export function newRegion(state, seed) {
  var rng = makeRng(seed + ':region'), s = cloneState(state);
  var temp = s.temp === undefined ? 0.55 : clamp(s.temp, 0, 1);
  var locks = s.pts.filter(function (p) { return p.lock; }).map(function (p) { return p.lock; });
  var band = rollBand(seed, locks.map(function (lab) { return lab[0]; }));
  var hue = rng() * TAU;
  /* Temperature scales trap tint distance and chroma radius */
  var ccMax = lerp(0.025, 0.095, temp);
  var cc = rng() * ccMax;
  var rMin = lerp(0.05, 0.12, temp);
  var rMax = lerp(0.115, 0.24, temp);
  var r = rMin + rng() * (rMax - rMin);
  var a = cc * Math.cos(hue), b = cc * Math.sin(hue);
  /* If colors are locked, anchor the new mood compatibly near their average tint */
  if (locks.length) {
    var avgA = locks.reduce(function (sum, l) { return sum + l[1]; }, 0) / locks.length;
    var avgB = locks.reduce(function (sum, l) { return sum + l[2]; }, 0) / locks.length;
    a = lerp(avgA, a, lerp(0.30, 0.60, temp));
    b = lerp(avgB, b, lerp(0.30, 0.60, temp));
  }
  s.trap = normTrap({ a: a, b: b, r: r, l0: band.l0, l1: band.l1 });
  return solveContrastMatrix(layout(s, seed));
}
export function centerOn(state, hex, seed) {
  var lab = hexToLab(hex), s = cloneState(state), L = lab[0];
  s.trap = normTrap({ a: lab[1], b: lab[2], r: Math.max(s.trap.r, 0.08), l0: L - 0.3, l1: L + 0.3 });
  var at = s.pts.findIndex(function (p) { return !p.lock; });
  if (at < 0) at = 0;
  s.pts[at] = { x: 0, y: 0, z: 0, lock: lab };
  return layout(s, seed);
}
export function setCount(state, n, seed) {
  var s = cloneState(state);
  while (s.pts.length < n) {
    var tr = s.trap, labs = s.pts.map(function (p) { return labOf(tr, p); }), best = null, bd = -1;
    helixPoints(32, seed + ':grow' + s.pts.length).forEach(function (c) {
      var lab = labOf(tr, c), d = Math.min.apply(null, labs.map(function (q) { return dist(lab, q); }));
      if (d > bd) { bd = d; best = c; }
    });
    s.pts.push(best);
  }
  while (s.pts.length > n) {
    var tr2 = s.trap, labs2 = s.pts.map(function (p) { return labOf(tr2, p); }), cut = -1, cd = Infinity;
    labs2.forEach(function (lab, i) {
      if (s.pts[i].lock) return;
      var d = Infinity; labs2.forEach(function (q, j) { if (j !== i) d = Math.min(d, dist(lab, q)); });
      if (d <= cd) { cd = d; cut = i; }
    });
    if (cut < 0) break;
    s.pts.splice(cut, 1);
  }
  return s;
}

/* ---------- direct edits (these mutate the state they are given) ---------- */
export function dragDisc(state, i, a, b) {
  var p = state.pts[i], tr = state.trap;
  if (p.lock) { p.lock = hexToLab(labToHex([p.lock[0], clamp(a, -AB, AB), clamp(b, -AB, AB)])); return state; }
  var L = tr.l0 + (p.z + 1) / 2 * (tr.l1 - tr.l0), x = (a - tr.a) / tr.r, y = (b - tr.b) / tr.r, m = Math.hypot(x, y);
  if (m > 1) { x /= m; y /= m; }
  var lab = clipToGamut([L, tr.a + x * tr.r, tr.b + y * tr.r]);
  p.x = (lab[1] - tr.a) / tr.r; p.y = (lab[2] - tr.b) / tr.r;
  return state;
}
export function dragBar(state, i, L) {
  var p = state.pts[i], tr = state.trap;
  if (p.lock) { p.lock = hexToLab(labToHex([clamp(L, 0, 1), p.lock[1], p.lock[2]])); return state; }
  p.z = (clamp(L, tr.l0, tr.l1) - tr.l0) / (tr.l1 - tr.l0) * 2 - 1;
  return state;
}
export function setRadius(state, r) { state.trap = normTrap(Object.assign({}, state.trap, { r: r })); return state; }
export function setBand(state, l0, l1, which) {
  var t = state.trap, span = LIM.span;
  if (which === 'top') l1 = clamp(l1, t.l0 + span, 1), l0 = t.l0;
  else if (which === 'bottom') l0 = clamp(l0, 0, t.l1 - span), l1 = t.l1;
  state.trap = normTrap(Object.assign({}, t, { l0: l0, l1: l1 }));
  return state;
}
export function shiftBand(state, dL) {
  var t = state.trap, h = t.l1 - t.l0, l0 = clamp(t.l0 + dL, 0, 1 - h);
  state.trap = normTrap(Object.assign({}, t, { l0: l0, l1: l0 + h }));
  return state;
}
export function moveTrap(state, a, b) { state.trap = normTrap(Object.assign({}, state.trap, { a: a, b: b })); return state; }
export function toggleLock(state, i) {
  var p = state.pts[i], tr = state.trap;
  if (p.lock) { var c = coordsOf(tr, p.lock); p.x = c.x; p.y = c.y; p.z = c.z; p.lock = null; }
  else p.lock = hexToLab(labToHex(labOf(tr, p)));
  return state;
}

/* ---------- Even out: repulsion, started from where the points are ---------- */
export function relax(state, iters) {
  iters = iters || 260;
  var s = cloneState(state), tr = s.trap, n = s.pts.length;
  var P = s.pts.map(function (p) { return labOf(tr, p); }), free = s.pts.map(function (p) { return !p.lock; });
  var c = [(tr.l0 + tr.l1) / 2, tr.a, tr.b], rad = [(tr.l1 - tr.l0) / 2, tr.r, tr.r];
  var Rm = (rad[0] + rad[1] + rad[2]) / 3, spring = 0.5 / Rm;
  function snap() { return s.pts.map(function (p, i) { var q = coordsOf(tr, P[i]); return p.lock ? { x: p.x, y: p.y, z: p.z } : q; }); }
  var frames = [snap()], every = Math.max(1, Math.floor(iters / 24));
  for (var t = 0; t < iters; t++) {
    var k = t / iters, step = 0.02 * Math.pow(1 - k, 2) + 0.0015, F = P.map(function () { return [0, 0, 0]; }), fmax = 1e-9;
    for (var a = 0; a < n; a++) {
      if (!free[a]) continue;
      for (var b = 0; b < n; b++) {
        if (a === b) continue;
        var d = dist(P[a], P[b]) + 1e-4, w = 1 / Math.pow(d, 4);
        for (var q = 0; q < 3; q++) F[a][q] += (P[a][q] - P[b][q]) * w;
      }
      for (var q2 = 0; q2 < 3; q2++) F[a][q2] -= spring * (P[a][q2] - c[q2]) / (rad[q2] * rad[q2]);
      fmax = Math.max(fmax, Math.hypot(F[a][0], F[a][1], F[a][2]));
    }
    for (var a2 = 0; a2 < n; a2++) {
      if (!free[a2]) continue;
      var m = step / fmax, np = [P[a2][0] + F[a2][0] * m, P[a2][1] + F[a2][1] * m, P[a2][2] + F[a2][2] * m];
      var z = clamp((np[0] - c[0]) / rad[0], -1, 1), x = (np[1] - c[1]) / rad[1], y = (np[2] - c[2]) / rad[2], h = Math.hypot(x, y);
      if (h > 1) { x /= h; y /= h; }
      P[a2] = clipToGamut([c[0] + z * rad[0], c[1] + x * rad[1], c[2] + y * rad[2]]);
    }
    if ((t + 1) % every === 0) frames.push(snap());
  }
  s.pts.forEach(function (p, i) { if (!p.lock) { var q = coordsOf(tr, P[i]); p.x = q.x; p.y = q.y; p.z = q.z; } });
  frames.push(snap());
  return { state: s, frames: frames };
}

/* ---------- reading a palette out of a state ---------- */
export function palette(state) {
  var cols = state.pts.map(function (p, i) {
    var pos = labOf(state.trap, p), hex = labToHex(pos), lab = hexToLab(hex);
    return { idx: i, hex: hex, lab: lab, pos: pos, lch: lchOf(lab), locked: !!p.lock };
  }), dmin = Infinity;
  cols.forEach(function (c, i) { for (var j = i + 1; j < cols.length; j++) dmin = Math.min(dmin, dist(c.lab, cols[j].lab)); });
  return { colors: cols, hexes: cols.map(function (c) { return c.hex; }), dmin: dmin };
}
