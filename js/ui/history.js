/* Undo and redo, and the tween between two states. */

import { clamp, lerp } from '../color.js';
import { reduceMotion } from './dom.js';
import { app } from './store.js';
import { draw } from './render.js';

var lastMerge = { key: '', t: 0 }, anim = 0;

/* ---------- history ---------- */
export function snap() { return JSON.stringify(app.state); }
export function commit(before, key) {
  var now = performance.now();
  if (key && lastMerge.key === key && now - lastMerge.t < 700) { lastMerge.t = now; app.future = []; return; }
  lastMerge = { key: key || '', t: key ? now : 0 };
  app.past.push(before); if (app.past.length > 120) app.past.shift(); app.future = [];
}
export function undo() { if (!app.past.length) return; cancelAnim(); app.future.push(snap()); tweenTo(JSON.parse(app.past.pop()), 260); }
export function redo() { if (!app.future.length) return; cancelAnim(); app.past.push(snap()); tweenTo(JSON.parse(app.future.pop()), 260); }

/* ---------- motion ---------- */
export function cancelAnim() { if (anim) { cancelAnimationFrame(anim); anim = 0; } }
function lerpState(a, b, t) {
  return {
    seed: b.seed,
    temp: b.temp,
    specimen: b.specimen,
    trap: { a: lerp(a.trap.a, b.trap.a, t), b: lerp(a.trap.b, b.trap.b, t), r: lerp(a.trap.r, b.trap.r, t), l0: lerp(a.trap.l0, b.trap.l0, t), l1: lerp(a.trap.l1, b.trap.l1, t) },
    pts: b.pts.map(function (q, i) {
      var p = a.pts[i];
      if (p.lock || q.lock) return q;
      return { x: lerp(p.x, q.x, t), y: lerp(p.y, q.y, t), z: lerp(p.z, q.z, t), lock: null };
    })
  };
}
export function tweenTo(next, ms) {
  cancelAnim();
  var from = app.state; app.state = next;
  if (reduceMotion || from.pts.length !== next.pts.length || !ms) { draw(app.state); return; }
  var t0 = performance.now();
  (function tick(now) {
    var t = clamp((now - t0) / ms, 0, 1), e = 1 - Math.pow(1 - t, 3);
    if (t < 1) { draw(lerpState(from, next, e)); anim = requestAnimationFrame(tick); } else { anim = 0; draw(app.state); }
  })(t0);
}
