/* The editor: a disc of hue and chroma with the trap's ring, and a bar of lightness with the trap's band.
   This module only builds and draws the SVG and canvases; editor-input.js handles the pointer and keys. */

import { clamp, labToHex, labToLin, linearToSrgb } from '../color.js';
import { AB } from '../model.js';
import { $, sv, inkFor } from './dom.js';

/* editor geometry, in viewBox units (420 x 320) */
var VW = 420, VH = 320, PX = 10, PY = 10, PW = 300;
export var CXp = PX + PW / 2, CYp = PY + PW / 2, S = PW / (2 * AB);
var BCX = 384, BX0 = 362, BW = 44, BY0 = 10;
export var BH = 300;
export function px(a) { return CXp + a * S; }
export function py(b) { return CYp - b * S; }
export function by(L) { return BY0 + BH - L * BH; }
export function Lfy(y) { return (BY0 + BH - y) / BH; }

var svg = $('#ed'), g = {}, dotsD = [], dotsB = [], lastSliceL = -1, lastGradKey = '';
var slice = $('#slice'), slice2 = $('#slice2'), sctx = slice.getContext('2d'), sctx2 = slice2.getContext('2d'), SN = slice.width;

export function toSvg(e) { var r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left) * VW / r.width, y: (e.clientY - r.top) * VH / r.height }; }
/* forget the cached slice and bar gradient, so the next draw repaints them */
export function resetEditorCache() { lastSliceL = -1; lastGradKey = ''; }

export function buildEditor(n) {
  svg.innerHTML = ''; dotsD = []; dotsB = [];
  var defs = sv('defs', {}, svg);
  g.lg = sv('linearGradient', { id: 'lg', x1: 0, y1: 1, x2: 0, y2: 0 }, defs);
  g.stops = []; for (var i = 0; i <= 8; i++) g.stops.push(sv('stop', { offset: (i / 8 * 100) + '%', 'stop-color': '#888' }, g.lg));
  var cp = sv('clipPath', { id: 'pclip' }, defs); sv('rect', { x: PX, y: PY, width: PW, height: PW, rx: 4 }, cp);
  var cb = sv('clipPath', { id: 'bclip' }, defs); sv('rect', { x: BX0, y: BY0, width: BW, height: BH, rx: 8 }, cb);

  [0.1, 0.2, 0.3].forEach(function (c) { sv('circle', { cx: CXp, cy: CYp, r: c * S, 'class': 'guide', 'clip-path': 'url(#pclip)' }, svg); });
  sv('line', { x1: PX, y1: CYp, x2: PX + PW, y2: CYp, 'class': 'guide' }, svg);
  sv('line', { x1: CXp, y1: PY, x2: CXp, y2: PY + PW, 'class': 'guide' }, svg);
  sv('rect', { x: PX, y: PY, width: PW, height: PW, rx: 4, 'class': 'frame' }, svg);

  var gr = sv('g', { 'clip-path': 'url(#pclip)' }, svg);
  g.body = sv('circle', { 'class': 'bodyhit', 'data-role': 'move' }, gr);
  g.ringU = sv('circle', { 'class': 'ringvis u' }, gr);
  g.ringO = sv('circle', { 'class': 'ringvis o' }, gr);
  g.ringHit = sv('circle', { 'class': 'ringhit', 'data-role': 'ring' }, gr);
  g.knob = sv('circle', { 'class': 'knob', r: 6.5, 'data-role': 'ring' }, svg);

  g.bar = sv('rect', { x: BX0, y: BY0, width: BW, height: BH, rx: 8, fill: 'url(#lg)', 'class': 'bar' }, svg);
  var bg = sv('g', { 'clip-path': 'url(#bclip)' }, svg);
  g.dimT = sv('rect', { x: BX0, width: BW, 'class': 'dim' }, bg);
  g.dimB = sv('rect', { x: BX0, width: BW, 'class': 'dim' }, bg);
  g.bandRect = sv('rect', { x: BCX - 34, width: 68, rx: 8, 'class': 'bandrect' }, svg);
  g.bandBody = sv('rect', { x: BCX - 34, width: 68, 'class': 'bandbody', 'data-role': 'bmove' }, svg);
  g.edgeT = sv('rect', { x: BCX - 40, width: 80, height: 20, 'class': 'edge', 'data-role': 'btop' }, svg);
  g.edgeB = sv('rect', { x: BCX - 40, width: 80, height: 20, 'class': 'edge', 'data-role': 'bbot' }, svg);
  g.pillT = sv('rect', { x: BCX - 14, width: 28, height: 9, rx: 4.5, 'class': 'pill' }, svg);
  g.pillB = sv('rect', { x: BCX - 14, width: 28, height: 9, rx: 4.5, 'class': 'pill' }, svg);

  for (var k = 0; k < n; k++) {
    var d = sv('g', { 'class': 'pd', 'data-role': 'pd', 'data-i': k, tabindex: 0, role: 'button' }, svg);
    sv('circle', { 'class': 'halo' }, d); sv('circle', { 'class': 'dot' }, d); sv('circle', { 'class': 'lockmark', r: 2.6 }, d); sv('circle', { 'class': 'hit', r: 21 }, d);
    dotsD.push(d);
  }
  for (var m = 0; m < n; m++) {
    var b = sv('g', { 'class': 'pb', 'data-role': 'pb', 'data-i': m }, svg);
    sv('circle', { 'class': 'halo' }, b); sv('circle', { 'class': 'dot' }, b); sv('circle', { 'class': 'hit', r: 10 }, b);
    dotsB.push(b);
  }
}
function setPos(grp, x, y) { grp.setAttribute('transform', 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ')'); }
var knobAng = -Math.PI / 4;
function knobPos(cx, cy, rr, p) {
  function pos(a) { return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)]; }
  function clearance(a) {
    var q = pos(a); if (q[0] < PX + 8 || q[0] > PX + PW - 8 || q[1] < PY + 8 || q[1] > PY + PW - 8) return -1;
    var m = 1e9; p.colors.forEach(function (c) { m = Math.min(m, Math.hypot(q[0] - px(c.pos[1]), q[1] - py(c.pos[2]))); }); return m;
  }
  if (clearance(knobAng) < 20) {
    var best = knobAng, bc = -2;
    for (var k = 0; k < 24; k++) { var a = -Math.PI / 4 + k * Math.PI / 12, c = clearance(a); if (c > bc) { bc = c; best = a; } }
    knobAng = best;
  }
  return pos(knobAng);
}
export function drawEditor(v, p, sel) {
  var tr = v.trap, cx = px(tr.a), cy = py(tr.b), rr = tr.r * S;
  slice2.style.clipPath = 'circle(' + (rr / PW * 100).toFixed(3) + '% at ' + ((cx - PX) / PW * 100).toFixed(3) + '% ' + ((cy - PY) / PW * 100).toFixed(3) + '%)';
  [g.body, g.ringU, g.ringO, g.ringHit].forEach(function (c) { c.setAttribute('cx', cx); c.setAttribute('cy', cy); c.setAttribute('r', rr); });
  var kp = knobPos(cx, cy, rr, p);
  g.knob.setAttribute('cx', kp[0]); g.knob.setAttribute('cy', kp[1]);

  var yt = by(tr.l1), yb = by(tr.l0);
  g.dimT.setAttribute('y', BY0); g.dimT.setAttribute('height', Math.max(0, yt - BY0));
  g.dimB.setAttribute('y', yb); g.dimB.setAttribute('height', Math.max(0, BY0 + BH - yb));
  [g.bandRect, g.bandBody].forEach(function (r) { r.setAttribute('y', yt); r.setAttribute('height', yb - yt); });
  g.edgeT.setAttribute('y', yt - 10); g.edgeB.setAttribute('y', yb - 10);
  g.pillT.setAttribute('y', yt - 4.5); g.pillB.setAttribute('y', yb - 4.5);

  /* lanes on the bar: neighbors in lightness take different lanes */
  var order = p.colors.map(function (c, i) { return i; }).sort(function (a, b) { return p.colors[b].pos[0] - p.colors[a].pos[0] || a - b; });
  var lane = []; order.forEach(function (i, rank) { lane[i] = rank % 3; });
  p.colors.forEach(function (c, i) {
    var lock = c.locked, ink = inkFor(c.hex);
    var d = dotsD[i], b = dotsB[i];
    setPos(d, px(c.pos[1]), py(c.pos[2])); setPos(b, BCX + (lane[i] - 1) * 12, by(c.pos[0]));
    d.firstChild.nextSibling.setAttribute('fill', c.hex); b.firstChild.nextSibling.setAttribute('fill', c.hex);
    var lm = d.children[2]; lm.setAttribute('fill', ink); lm.setAttribute('visibility', lock ? 'visible' : 'hidden');
    d.setAttribute('aria-label', 'Color ' + (i + 1) + ', ' + c.hex.toUpperCase() + (lock ? ', locked' : '') + '. Arrow keys move it.');
  });

  /* disc background: every color available at the selected dot's lightness */
  var s = sel >= 0 && sel < p.colors.length ? p.colors[sel] : null;
  var L = s ? s.pos[0] : (tr.l0 + tr.l1) / 2;
  if (Math.abs(L - lastSliceL) > 0.003) { drawSlice(L); lastSliceL = L; }
  var ga = s ? s.pos[1] : tr.a, gb = s ? s.pos[2] : tr.b, gk = ga.toFixed(3) + ',' + gb.toFixed(3);
  if (gk !== lastGradKey) { lastGradKey = gk; g.stops.forEach(function (st, i) { st.setAttribute('stop-color', labToHex([i / 8, ga, gb])); }); }
}
/* enlarge the current color's dots on the disc and the bar */
export function highlightEditor(h) {
  dotsD.forEach(function (d, i) { var on = i === h; d.firstChild.setAttribute('r', on ? 13.5 : 11.5); d.firstChild.nextSibling.setAttribute('r', on ? 11 : 9); });
  dotsB.forEach(function (d, i) { var on = i === h; d.firstChild.setAttribute('r', on ? 10 : 8.5); d.firstChild.nextSibling.setAttribute('r', on ? 8 : 6.5); });
}
function drawSlice(L) {
  var img = sctx.createImageData(SN, SN), d = img.data, k = 0;
  for (var j = 0; j < SN; j++) {
    var b = -((j + 0.5) / SN * 2 - 1) * AB;
    for (var i = 0; i < SN; i++, k += 4) {
      var a = ((i + 0.5) / SN * 2 - 1) * AB, c = labToLin(L, a, b);
      var over = Math.max(c[0], c[1], c[2], 1) - 1, under = -Math.min(c[0], c[1], c[2], 0), miss = Math.max(over, under);
      if (miss > 0.012) { d[k + 3] = 0; continue; }
      d[k] = Math.round(clamp(linearToSrgb(clamp(c[0], 0, 1)), 0, 1) * 255);
      d[k + 1] = Math.round(clamp(linearToSrgb(clamp(c[1], 0, 1)), 0, 1) * 255);
      d[k + 2] = Math.round(clamp(linearToSrgb(clamp(c[2], 0, 1)), 0, 1) * 255);
      d[k + 3] = miss <= 0 ? 255 : Math.round(255 * (1 - miss / 0.012));
    }
  }
  sctx.putImageData(img, 0, 0);
  sctx2.clearRect(0, 0, SN, SN); sctx2.drawImage(slice, 0, 0);
}
