/* The color bar and table (click copies, the lock locks), the buttons, and the keyboard shortcuts. */

import { clamp, newSeed } from '../color.js';
import { shuffle, newRegion, setCount, toggleLock, setTemp, setSpecimen } from '../model.js';
import { $ } from './dom.js';
import { app } from './store.js';
import { toast, copyText } from './toast.js';
import { draw, select, updateHot } from './render.js';
import { snap, commit, undo, redo, cancelAnim, tweenTo } from './history.js';

function pick(i) { select(i); draw(app.state); copyText(app.pal.colors[i].hex.toUpperCase(), 'Copied ' + app.pal.colors[i].hex.toUpperCase()); }
function shuffleNow(keepRing) {
  if (app.state.pts.every(function (p) { return p.lock; })) return;
  var before = snap();
  var next = keepRing ? shuffle(app.state, newSeed()) : newRegion(app.state, newSeed());
  tweenTo(next, 520);
  commit(before);
}
function setN(k) {
  k = clamp(k, 3, 8); if (k === app.state.pts.length) return;
  var before = snap(); cancelAnim(); app.state = setCount(app.state, k, newSeed()); commit(before); draw(app.state);
}

export function initControls() {
  var rowsEl = $('#rows');

  /* ---------- swatch rail ---------- */
  rowsEl.addEventListener('click', function (e) {
    var r = e.target.closest('.row'); if (!r) return;
    var i = +r.dataset.i, state = app.state;
    if (e.target.closest('.r-lock')) {
      select(i);
      var locked = state.pts.filter(function (p) { return p.lock; }).length;
      if (!state.pts[i].lock && locked >= state.pts.length - 1) { toast('Keep one color unlocked.'); draw(state); return; }
      var before = snap(); toggleLock(state, i); commit(before); draw(state);
    } else pick(i);
  });
  rowsEl.addEventListener('pointerover', function (e) {
    var t = e.target.closest && e.target.closest('.row');
    if (t) { app.hover = +t.dataset.i; updateHot(); }
  });
  rowsEl.addEventListener('pointerleave', function () { app.hover = -1; updateHot(); });

  /* ---------- buttons ---------- */
  $('#tempSeg').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-temp]'); if (!b) return;
    var val = parseFloat(b.dataset.temp);
    if (Math.abs((app.state.temp === undefined ? 0.55 : app.state.temp) - val) < 0.01) return;
    var before = snap();
    var next = newRegion(setTemp(app.state, val), newSeed());
    tweenTo(next, 460);
    commit(before);
  });
  $('#specSeg').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-spec]'); if (!b) return;
    var mode = b.dataset.spec;
    if ((app.state.specimen || 'web') === mode) return;
    setSpecimen(app.state, mode);
    draw(app.state);
  });
  $('#shuffle').addEventListener('click', function (e) { shuffleNow(e.shiftKey); });
  $('#dec').addEventListener('click', function () { setN(app.state.pts.length - 1); });
  $('#inc').addEventListener('click', function () { setN(app.state.pts.length + 1); });
  $('#copyAll').addEventListener('click', function () { copyText(app.pal.hexes.map(function (h) { return h.toUpperCase(); }).join('\n'), 'Copied ' + app.pal.hexes.length + ' colors'); });
  $('#undo').addEventListener('click', undo); $('#redo').addEventListener('click', redo);

  /* ---------- keyboard ---------- */
  document.addEventListener('keydown', function (e) {
    var tg = e.target && e.target.tagName; if (tg === 'INPUT' || tg === 'TEXTAREA') return;
    var mod = e.metaKey || e.ctrlKey;
    if (mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); redo(); return; }
    if (mod || e.altKey) return;
    if (e.key === 'r' || e.key === 'R') { e.preventDefault(); shuffleNow(e.shiftKey); return; }
    if (e.key === ' ' && !(e.target.closest && e.target.closest('button, a, input, textarea, select, [role="button"], [tabindex]'))) { e.preventDefault(); shuffleNow(e.shiftKey); }
  });
}
