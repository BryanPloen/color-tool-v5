/* Drawing everything for a view, and which color is current. */

import { palette, harmonyName } from '../model.js';
import { $ } from './dom.js';
import { app } from './store.js';
import { buildList, drawList, highlightList } from './list.js';
import { buildEditor, drawEditor, highlightEditor, resetEditorCache } from './editor.js';
import { drawPreview } from './poster.js';
import { drawSpace3d } from './space3d.js';

var builtCount = 0, pending = false, lastView = null;

export function draw(v) {
  var n = v.pts.length;
  if (builtCount !== n) { buildList(n); buildEditor(n); resetEditorCache(); builtCount = n; }
  if (app.sel >= n) app.sel = n - 1;
  lastView = v;
  app.pal = palette(v);
  var specMode = v.specimen || 'web';
  drawList(app.pal); drawPreview(app.pal, specMode); drawEditor(v, app.pal, app.sel); updateHot();
  $('#cnt').textContent = n;
  $('#meta').textContent = harmonyName(v.seed).toUpperCase();
  $('#dec').disabled = n <= 3; $('#inc').disabled = n >= 8;
  $('#undo').disabled = !app.past.length; $('#redo').disabled = !app.future.length;
  var curTemp = v.temp === undefined ? 0.55 : v.temp;
  var segBtns = document.querySelectorAll('#tempSeg button[data-temp]');
  for (var i = 0; i < segBtns.length; i++) {
    segBtns[i].setAttribute('aria-pressed', Math.abs(parseFloat(segBtns[i].dataset.temp) - curTemp) < 0.15 ? 'true' : 'false');
  }
  var specBtns = document.querySelectorAll('#specSeg button[data-spec]');
  for (var j = 0; j < specBtns.length; j++) {
    specBtns[j].setAttribute('aria-pressed', specBtns[j].dataset.spec === specMode ? 'true' : 'false');
  }
}
export function schedule() { if (pending) return; pending = true; requestAnimationFrame(function () { pending = false; draw(app.state); }); }

/* one color is "current": the one under the pointer, else the selected one. Its swatch, row and dots light up together. */
export function updateHot() {
  var h = app.hover >= 0 ? app.hover : app.sel;
  highlightEditor(h); highlightList(h);
  if (app.pal) drawSpace3d(lastView || app.state, app.pal, h);
}
export function select(i) { app.sel = i; resetEditorCache(); }
