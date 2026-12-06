/* Pointer and keyboard input on the editor: drag dots, the ring, the knob and the lightness band. */

import { normTrap, dragDisc, dragBar, setRadius, moveTrap, setBand, shiftBand } from '../model.js';
import { $ } from './dom.js';
import { app } from './store.js';
import { CXp, CYp, S, BH, px, py, by, Lfy, toSvg } from './editor.js';
import { draw, schedule, select, updateHot } from './render.js';
import { snap, commit, cancelAnim } from './history.js';

export function initEditorInput() {
  var svg = $('#ed'), drag = null;

  svg.addEventListener('pointerdown', function (e) {
    var t = e.target.closest && e.target.closest('[data-role]'); if (!t) return;
    e.preventDefault(); cancelAnim(); draw(app.state);
    var role = t.getAttribute('data-role'), i = t.hasAttribute('data-i') ? +t.getAttribute('data-i') : -1, pt = toSvg(e), c = i >= 0 ? app.pal.colors[i] : null, tr = app.state.trap;
    drag = { role: role, i: i, id: e.pointerId, before: snap(), ox: 0, oy: 0, y0: pt.y, trap0: JSON.parse(JSON.stringify(tr)) };
    if (role === 'pd') { drag.ox = px(c.pos[1]) - pt.x; drag.oy = py(c.pos[2]) - pt.y; }
    else if (role === 'pb') drag.oy = by(c.pos[0]) - pt.y;
    else if (role === 'move') { drag.ox = px(tr.a) - pt.x; drag.oy = py(tr.b) - pt.y; }
    if (i >= 0) select(i);
    try { svg.setPointerCapture(e.pointerId); } catch (err) { /* capture is optional */ }
    svg.classList.add('dragging'); schedule();
  });
  svg.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    var pt = toSvg(e), d = drag, state = app.state;
    if (d.role === 'pd') dragDisc(state, d.i, (pt.x + d.ox - CXp) / S, -(pt.y + d.oy - CYp) / S);
    else if (d.role === 'pb') dragBar(state, d.i, Lfy(pt.y + d.oy));
    else if (d.role === 'ring') setRadius(state, Math.hypot(pt.x - px(state.trap.a), pt.y - py(state.trap.b)) / S);
    else if (d.role === 'move') moveTrap(state, (pt.x + d.ox - CXp) / S, -(pt.y + d.oy - CYp) / S);
    else if (d.role === 'btop') setBand(state, 0, Lfy(pt.y), 'top');
    else if (d.role === 'bbot') setBand(state, Lfy(pt.y), 0, 'bottom');
    else if (d.role === 'bmove') { state.trap = normTrap(d.trap0); shiftBand(state, -(pt.y - d.y0) / BH); }
    schedule();
  });
  function endDrag(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    var d = drag; drag = null; svg.classList.remove('dragging');
    try { svg.releasePointerCapture(d.id); } catch (err) { /* already released */ }
    if (snap() !== d.before) commit(d.before);
    draw(app.state);
  }
  svg.addEventListener('pointerup', endDrag); svg.addEventListener('pointercancel', endDrag);
  svg.addEventListener('pointerover', function (e) { var t = e.target.closest && e.target.closest('[data-i]'); if (t && !drag) { app.hover = +t.getAttribute('data-i'); updateHot(); } });
  svg.addEventListener('pointerout', function (e) { var t = e.target.closest && e.target.closest('[data-i]'); if (t && !drag) { app.hover = -1; updateHot(); } });

  svg.addEventListener('keydown', function (e) {
    var t = e.target.closest && e.target.closest('[data-role="pd"]'); if (!t) return;
    var i = +t.getAttribute('data-i'), c = app.pal.colors[i], k = e.key, step = e.shiftKey ? 0.02 : 0.004, before = snap(), moved = true, state = app.state;
    if (k === 'ArrowLeft') dragDisc(state, i, c.pos[1] - step, c.pos[2]);
    else if (k === 'ArrowRight') dragDisc(state, i, c.pos[1] + step, c.pos[2]);
    else if (k === 'ArrowUp') dragDisc(state, i, c.pos[1], c.pos[2] + step);
    else if (k === 'ArrowDown') dragDisc(state, i, c.pos[1], c.pos[2] - step);
    else if (k === 'PageUp') dragBar(state, i, c.pos[0] + (e.shiftKey ? 0.05 : 0.01));
    else if (k === 'PageDown') dragBar(state, i, c.pos[0] - (e.shiftKey ? 0.05 : 0.01));
    else moved = false;
    if (!moved) return;
    e.preventDefault(); select(i); commit(before, 'key' + i); draw(app.state);
  });
}
