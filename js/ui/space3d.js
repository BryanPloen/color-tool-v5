/* Equilibrium Studio: 3D OKLab infographic.
   Renders the sRGB gamut silhouette, the trap cylinder, the lightness-to-hue path curve,
   chroma spokes, and depth-sorted palette points on a HiDPI 2D canvas with interactive orbit. */

import { clamp, clipToGamut, labToHex, contrastRatio } from '../color.js';
import { $, inkFor } from './dom.js';

var canvas = null, ctx = null, infoEl = null;
var yaw = -0.62, pitch = 0.36;
var DEF_YAW = -0.62, DEF_PITCH = 0.36;
var drag = null;
var lastState = null, lastPal = null, lastHot = -1;
var gamutCache = null;

/* Precompute sRGB gamut boundary rings & ribs in OKLab space once. */
function getGamutWireframe() {
  if (gamutCache) return gamutCache;
  var rings = [0.25, 0.50, 0.75].map(function (L) {
    var pts = [], steps = 40;
    for (var i = 0; i <= steps; i++) {
      var ang = (i / steps) * Math.PI * 2;
      var g = clipToGamut([L, 0.36 * Math.cos(ang), 0.36 * Math.sin(ang)]);
      pts.push(g);
    }
    return { L: L, pts: pts };
  });
  var ribs = [0, 1, 2, 3].map(function (k) {
    var ang = (k / 4) * Math.PI * 2 + Math.PI / 4;
    var pts = [];
    for (var j = 0; j <= 16; j++) {
      var L = 0.04 + (j / 16) * 0.92;
      pts.push(clipToGamut([L, 0.36 * Math.cos(ang), 0.36 * Math.sin(ang)]));
    }
    return pts;
  });
  gamutCache = { rings: rings, ribs: ribs };
  return gamutCache;
}

/* Project an OKLab [L, a, b] point into 2D canvas coordinates + camera depth. */
function project(lab, w, h) {
  /* Map OKLab to balanced 3D world coords: x = a, z = b, y = L - 0.5.
     Scale a/b up relative to L so the cylinder has clear visual proportion. */
  var wx = lab[1] * 2.15;
  var wz = lab[2] * 2.15;
  var wy = (lab[0] - 0.5) * 1.15;

  var cy = Math.cos(yaw), sy = Math.sin(yaw);
  var rx = wx * cy - wz * sy;
  var rz = wx * sy + wz * cy;

  var cp = Math.cos(pitch), sp = Math.sin(pitch);
  var ry = wy * cp - rz * sp;
  var depth = wy * sp + rz * cp;

  var camDist = 3.1;
  var persp = camDist / (camDist - depth);
  var scale = Math.min(w, h) * 0.64;

  return {
    x: w * 0.5 + rx * scale * persp,
    y: h * 0.51 - ry * scale * persp,
    depth: depth,
    persp: persp
  };
}

/* Catmull-Rom spline helper in 3D OKLab space for a smooth infographic path. */
function sampleSpline(pts, segs) {
  if (pts.length < 2) return pts.slice();
  var out = [];
  for (var i = 0; i < pts.length - 1; i++) {
    var p0 = pts[Math.max(0, i - 1)];
    var p1 = pts[i];
    var p2 = pts[i + 1];
    var p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (var s = 0; s < segs; s++) {
      var t = s / segs, t2 = t * t, t3 = t2 * t;
      var q = [0, 0, 0];
      for (var d = 0; d < 3; d++) {
        q[d] = 0.5 * (
          (2 * p1[d]) +
          (-p0[d] + p2[d]) * t +
          (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 +
          (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3
        );
      }
      out.push(q);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function getThemeColors() {
  var cs = getComputedStyle(document.documentElement);
  return {
    ink: cs.getPropertyValue('--ink').trim() || '#111113',
    muted: cs.getPropertyValue('--muted').trim() || '#727277',
    line: cs.getPropertyValue('--line').trim() || '#e8e8e5',
    surface: cs.getPropertyValue('--surface').trim() || '#fafaf9',
    card: cs.getPropertyValue('--card').trim() || '#ffffff',
    mono: cs.getPropertyValue('--mono').trim() || 'monospace'
  };
}

/* Depth cue helper: maps camera depth (-0.85..+0.85) to [0..1] where 1 = closest to camera. */
function depthFactor(d) {
  return clamp((d + 0.85) / 1.7, 0, 1);
}

/* Draw a 3D polyline with per-segment depth-cued opacity (front crisp, back faded). */
function drawDepthPolyline(pts3d, w, h, backA, frontA, baseWidth) {
  if (pts3d.length < 2) return;
  for (var i = 0; i < pts3d.length - 1; i++) {
    var p0 = project(pts3d[i], w, h), p1 = project(pts3d[i + 1], w, h);
    var f = depthFactor((p0.depth + p1.depth) * 0.5);
    ctx.globalAlpha = backA + (frontA - backA) * f;
    ctx.lineWidth = baseWidth * (0.75 + 0.45 * f);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  }
}

/* Fill a projected 3D polygon cap (for translucent glass cylinder caps). */
function fillPoly3d(pts3d, w, h) {
  if (!pts3d.length) return;
  ctx.beginPath();
  pts3d.forEach(function (pt, idx) {
    var p = project(pt, w, h);
    if (idx === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.fill();
}

export function initSpace3d() {
  canvas = $('#space3d');
  infoEl = $('#space3dInfo');
  if (!canvas) return;
  ctx = canvas.getContext('2d');

  canvas.addEventListener('pointerdown', function (e) {
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: yaw, pitch: pitch };
    canvas.classList.add('dragging');
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    yaw = drag.yaw + (e.clientX - drag.x) * 0.011;
    pitch = clamp(drag.pitch + (e.clientY - drag.y) * 0.009, -1.15, 1.15);
    if (lastState && lastPal) drawSpace3d(lastState, lastPal, lastHot);
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    canvas.classList.remove('dragging');
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('dblclick', function () {
    yaw = DEF_YAW; pitch = DEF_PITCH;
    if (lastState && lastPal) drawSpace3d(lastState, lastPal, lastHot);
  });

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(function () {
      if (lastState && lastPal) drawSpace3d(lastState, lastPal, lastHot);
    }).observe(canvas);
  }
}

export function drawSpace3d(state, pal, hotIdx) {
  lastState = state; lastPal = pal; lastHot = hotIdx;
  if (!canvas || !ctx) return;

  var rect = canvas.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return;

  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var cw = Math.round(rect.width * dpr), ch = Math.round(rect.height * dpr);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }

  ctx.save();
  ctx.scale(dpr, dpr);
  var w = rect.width, h = rect.height;
  var th = getThemeColors();
  ctx.clearRect(0, 0, w, h);

  var tr = state.trap;
  var gamut = getGamutWireframe();

  /* 1. sRGB gamut silhouette (depth-cued contour rings + vertical ribs) */
  ctx.save();
  ctx.strokeStyle = th.ink;
  gamut.rings.forEach(function (ring) { drawDepthPolyline(ring.pts, w, h, 0.03, 0.14, 0.9); });
  gamut.ribs.forEach(function (rib) { drawDepthPolyline(rib, w, h, 0.03, 0.12, 0.85); });
  ctx.restore();

  /* 2. OKLab coordinate axes (L vertical with ticks, a/b midplane) */
  ctx.save();
  ctx.strokeStyle = th.ink;
  drawDepthPolyline([[0, 0, 0], [1, 0, 0]], w, h, 0.16, 0.28, 1);
  drawDepthPolyline([[0.5, -0.32, 0], [0.5, 0.32, 0]], w, h, 0.10, 0.28, 1);
  drawDepthPolyline([[0.5, 0, -0.32], [0.5, 0, 0.32]], w, h, 0.10, 0.28, 1);

  /* Lightness axis ticks */
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 1;
  [0.2, 0.4, 0.6, 0.8].forEach(function (lt) {
    var pt = project([lt, 0, 0], w, h);
    ctx.beginPath();
    ctx.moveTo(pt.x - 3, pt.y);
    ctx.lineTo(pt.x + 3, pt.y);
    ctx.stroke();
  });

  /* Axis labels */
  ctx.font = '500 9.5px ' + th.mono;
  ctx.fillStyle = th.muted;
  ctx.globalAlpha = 0.85;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  var lblL1 = project([1.06, 0, 0], w, h); ctx.fillText('L 1.0', lblL1.x, lblL1.y);
  var lblL0 = project([-0.06, 0, 0], w, h); ctx.fillText('L 0.0', lblL0.x, lblL0.y);
  var lblAp = project([0.5, 0.36, 0], w, h); ctx.fillText('+A', lblAp.x, lblAp.y);
  var lblAm = project([0.5, -0.36, 0], w, h); ctx.fillText('-A', lblAm.x, lblAm.y);
  var lblBp = project([0.5, 0, 0.36], w, h); ctx.fillText('+B', lblBp.x, lblBp.y);
  var lblBm = project([0.5, 0, -0.36], w, h); ctx.fillText('-B', lblBm.x, lblBm.y);
  ctx.restore();

  /* 3. Shaded translucent trap cylinder (glass volume + depth-cued rings & silhouette edges) */
  var ringSteps = 44, topRing = [], botRing = [];
  for (var ri = 0; ri <= ringSteps; ri++) {
    var ang = (ri / ringSteps) * Math.PI * 2;
    var ca = tr.a + tr.r * Math.cos(ang), cb = tr.b + tr.r * Math.sin(ang);
    topRing.push([tr.l1, ca, cb]);
    botRing.push([tr.l0, ca, cb]);
  }
  ctx.save();
  /* Cylindrical wall shading: find leftmost & rightmost projected silhouette angles */
  var minX = Infinity, maxX = -Infinity, leftIdx = 0, rightIdx = 0;
  var topProj = topRing.map(function (pt, idx) {
    var p = project(pt, w, h);
    if (idx < ringSteps) {
      if (p.x < minX) { minX = p.x; leftIdx = idx; }
      if (p.x > maxX) { maxX = p.x; rightIdx = idx; }
    }
    return p;
  });
  var botProj = botRing.map(function (pt) { return project(pt, w, h); });

  /* Soft cylindrical glass body fill between left and right silhouettes */
  var cylGrad = ctx.createLinearGradient(minX, 0, maxX, 0);
  cylGrad.addColorStop(0.0, 'rgba(128,128,136,0.10)');
  cylGrad.addColorStop(0.28, 'rgba(255,255,255,0.06)');
  cylGrad.addColorStop(0.65, 'rgba(128,128,136,0.02)');
  cylGrad.addColorStop(1.0, 'rgba(128,128,136,0.11)');
  ctx.fillStyle = cylGrad;
  ctx.beginPath();
  ctx.moveTo(topProj[leftIdx].x, topProj[leftIdx].y);
  ctx.lineTo(botProj[leftIdx].x, botProj[leftIdx].y);
  ctx.lineTo(botProj[rightIdx].x, botProj[rightIdx].y);
  ctx.lineTo(topProj[rightIdx].x, topProj[rightIdx].y);
  ctx.closePath();
  ctx.fill();

  /* Subtle translucent glass cap fills */
  ctx.fillStyle = th.ink;
  ctx.globalAlpha = 0.045;
  fillPoly3d(botRing, w, h);
  ctx.globalAlpha = 0.035;
  fillPoly3d(topRing, w, h);

  /* Crisp silhouette edges + faint interior struts */
  ctx.strokeStyle = th.ink;
  [leftIdx, rightIdx].forEach(function (idx) {
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(topProj[idx].x, topProj[idx].y);
    ctx.lineTo(botProj[idx].x, botProj[idx].y);
    ctx.stroke();
  });

  /* Depth-cued top & bottom trap rings (front crisp, back faded) */
  ctx.setLineDash([4, 3]);
  drawDepthPolyline(topRing, w, h, 0.14, 0.56, 1.25);
  drawDepthPolyline(botRing, w, h, 0.14, 0.52, 1.25);

  /* Center tint axis spine of the trap */
  ctx.setLineDash([2, 3]);
  drawDepthPolyline([[tr.l0, tr.a, tr.b], [tr.l1, tr.a, tr.b]], w, h, 0.22, 0.36, 1);
  ctx.restore();

  /* Identify roles (same logic as poster.js) */
  var byLight = pal.colors.slice().sort(function (a, b) { return b.pos[0] - a.pos[0]; });
  var groundIdx = byLight[0].idx;
  var inkIdx = byLight[byLight.length - 1].idx;
  var mids = byLight.slice(1, -1);
  var accentIdx = mids.length
    ? mids.slice().sort(function (a, b) { return b.lch.C - a.lch.C; })[0].idx
    : byLight[Math.floor(byLight.length / 2)].idx;

  /* 4. Vertical drop-lines to bottom cap & radial chroma spokes from trap spine */
  ctx.save();
  pal.colors.forEach(function (c) {
    var pPt = project(c.pos, w, h);
    var pFloor = project([tr.l0, c.pos[1], c.pos[2]], w, h);
    var pSpine = project([c.pos[0], tr.a, tr.b], w, h);

    /* Drop-line to l0 floor */
    ctx.strokeStyle = th.ink;
    ctx.globalAlpha = 0.14;
    ctx.setLineDash([2, 3]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pPt.x, pPt.y);
    ctx.lineTo(pFloor.x, pFloor.y);
    ctx.stroke();

    /* Floor footprint dot */
    ctx.fillStyle = c.hex;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.arc(pFloor.x, pFloor.y, 2.3, 0, Math.PI * 2);
    ctx.fill();

    /* Radial chroma spoke from trap center spine */
    ctx.setLineDash([]);
    ctx.strokeStyle = c.idx === accentIdx ? c.hex : th.ink;
    ctx.globalAlpha = c.idx === accentIdx ? 0.72 : 0.22;
    ctx.lineWidth = c.idx === accentIdx ? 1.8 : 1;
    ctx.beginPath();
    ctx.moveTo(pSpine.x, pSpine.y);
    ctx.lineTo(pPt.x, pPt.y);
    ctx.stroke();
  });
  ctx.restore();

  /* 5. Smooth 3D curve path with depth-cued thickness & glow */
  var splinePts = sampleSpline(byLight.map(function (c) { return c.pos; }), 14);
  ctx.save();
  ctx.lineCap = 'round';
  for (var k = 0; k < splinePts.length - 1; k++) {
    var a3 = splinePts[k], b3 = splinePts[k + 1];
    var pA = project(a3, w, h), pB = project(b3, w, h);
    var df = depthFactor((pA.depth + pB.depth) * 0.5);
    var midLab = [(a3[0] + b3[0]) * 0.5, (a3[1] + b3[1]) * 0.5, (a3[2] + b3[2]) * 0.5];
    ctx.strokeStyle = labToHex(midLab);
    ctx.lineWidth = 1.4 + 2.2 * df;
    ctx.globalAlpha = 0.38 + 0.58 * df;
    ctx.beginPath();
    ctx.moveTo(pA.x, pA.y);
    ctx.lineTo(pB.x, pB.y);
    ctx.stroke();
  }
  ctx.restore();

  /* 5b. Contrast-matrix graph chords (Ground <-> Ink and Ground <-> Accent) */
  ctx.save();
  var cGround = pal.colors[groundIdx], cInk = pal.colors[inkIdx], cAcc = pal.colors[accentIdx];
  [
    [cGround, cInk, 0.36],
    [cGround, cAcc, 0.28]
  ].forEach(function (pair) {
    var a = pair[0], b = pair[1];
    if (!a || !b || a.idx === b.idx) return;
    var p1 = project(a.pos, w, h), p2 = project(b.pos, w, h);
    var mx = (p1.x + p2.x) * 0.5, my = (p1.y + p2.y) * 0.5;
    ctx.strokeStyle = th.ink;
    ctx.globalAlpha = pair[2];
    ctx.lineWidth = 0.9;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '500 9px ' + th.mono;
    ctx.fillStyle = th.muted;
    ctx.globalAlpha = 0.88;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(contrastRatio(a.hex, b.hex).toFixed(1) + ':1', mx, my - 6);
  });
  ctx.restore();

  /* 6. Depth-sorted swatch spheres & callout labels */
  var items = pal.colors.map(function (c) {
    var pr = project(c.pos, w, h);
    var role = c.idx === groundIdx ? 'ground' : (c.idx === inkIdx ? 'ink' : (c.idx === accentIdx ? 'accent' : ''));
    return { c: c, pr: pr, role: role };
  }).sort(function (a, b) { return a.pr.depth - b.pr.depth; });

  items.forEach(function (it) {
    var c = it.c, pr = it.pr;
    var isHot = c.idx === hotIdx;
    var isAccent = c.idx === accentIdx;
    var rDot = (isHot ? 11.5 : (isAccent ? 10 : 8.5)) * clamp(pr.persp, 0.82, 1.2);

    ctx.save();
    /* Outer halo */
    ctx.beginPath();
    ctx.arc(pr.x, pr.y, rDot + (isHot ? 3 : 2), 0, Math.PI * 2);
    ctx.fillStyle = isHot ? th.ink : th.card;
    ctx.globalAlpha = isHot ? 0.92 : 0.88;
    ctx.fill();

    /* Main color sphere with subtle 3D specular highlight & rim shading */
    ctx.beginPath();
    ctx.arc(pr.x, pr.y, rDot, 0, Math.PI * 2);
    ctx.fillStyle = c.hex;
    ctx.globalAlpha = 1;
    ctx.fill();

    var sg = ctx.createRadialGradient(
      pr.x - rDot * 0.34, pr.y - rDot * 0.36, rDot * 0.08,
      pr.x, pr.y, rDot
    );
    sg.addColorStop(0, 'rgba(255,255,255,0.38)');
    sg.addColorStop(0.45, 'rgba(255,255,255,0.0)');
    sg.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = sg;
    ctx.fill();

    ctx.lineWidth = 1.2;
    ctx.strokeStyle = th.ink;
    ctx.globalAlpha = 0.55;
    ctx.stroke();

    /* Index number inside sphere */
    ctx.globalAlpha = 1;
    ctx.fillStyle = inkFor(c.hex);
    ctx.font = '600 ' + Math.round(rDot * 0.95) + 'px ' + th.mono;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(c.idx + 1), pr.x, pr.y + 0.5);

    /* Role callout with technical blueprint leader line */
    if (it.role || isHot) {
      var tag = (it.role ? it.role : c.hex).toUpperCase();
      var lx = pr.x + rDot + 4, lx2 = lx + 12;
      ctx.strokeStyle = th.ink;
      ctx.globalAlpha = isHot ? 0.65 : 0.32;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(lx, pr.y);
      ctx.lineTo(lx2, pr.y);
      ctx.stroke();

      ctx.font = '500 9.5px ' + th.mono;
      ctx.fillStyle = th.ink;
      ctx.globalAlpha = isHot ? 0.95 : 0.72;
      ctx.textAlign = 'left';
      ctx.fillText(tag, lx2 + 4, pr.y + 0.5);
    }
    ctx.restore();
  });

  ctx.restore();

  /* 7. Update blueprint telemetry readout */
  if (infoEl) {
    var bestC = 1;
    for (var i = 0; i < pal.hexes.length; i++) {
      for (var j = i + 1; j < pal.hexes.length; j++) {
        bestC = Math.max(bestC, contrastRatio(pal.hexes[i], pal.hexes[j]));
      }
    }
    infoEl.textContent =
      'L ' + tr.l0.toFixed(2) + '\u2013' + tr.l1.toFixed(2) +
      '  \u00b7  R ' + tr.r.toFixed(2) +
      '  \u00b7  ' + bestC.toFixed(1) + ':1';
  }
}
