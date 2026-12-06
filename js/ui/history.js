/* Undo and redo, and the tween between two states. */

import { clamp, lerp } from '../color.js';
import { prefersReducedMotion } from './dom.js';
import { app } from './store.js';
import { drawView } from './render.js';

const HISTORY_LIMIT = 120;
const MERGE_WINDOW_MS = 700;
const UNDO_TWEEN_MS = 260;

let lastMerge = { key: '', time: 0 }, tweenFrame = 0;

/* ---------- history ---------- */
export const snapshotState = () => JSON.stringify(app.state);

/* Record the state from before an edit. Edits with the same mergeKey inside MERGE_WINDOW_MS become one undo step. */
export function commitHistory(beforeSnapshot, mergeKey = '') {
  const now = performance.now();
  if (mergeKey && lastMerge.key === mergeKey && now - lastMerge.time < MERGE_WINDOW_MS) {
    lastMerge.time = now;
    app.redoStack = [];
    return;
  }
  lastMerge = { key: mergeKey, time: mergeKey ? now : 0 };
  app.undoStack.push(beforeSnapshot);
  if (app.undoStack.length > HISTORY_LIMIT) app.undoStack.shift();
  app.redoStack = [];
}
export function undo() {
  if (!app.undoStack.length) return;
  app.redoStack.push(snapshotState());
  tweenToState(JSON.parse(app.undoStack.pop()), UNDO_TWEEN_MS);
}
export function redo() {
  if (!app.redoStack.length) return;
  app.undoStack.push(snapshotState());
  tweenToState(JSON.parse(app.redoStack.pop()), UNDO_TWEEN_MS);
}

/* ---------- motion ---------- */
export function cancelTween() {
  if (!tweenFrame) return;
  cancelAnimationFrame(tweenFrame);
  tweenFrame = 0;
}
function interpolateStates(from, to, amount) {
  const trap = Object.fromEntries(Object.keys(to.trap).map((key) => [key, lerp(from.trap[key], to.trap[key], amount)]));
  const points = to.points.map((target, i) => {
    const start = from.points[i];
    if (start.lockedLab || target.lockedLab) return target;
    return { x: lerp(start.x, target.x, amount), y: lerp(start.y, target.y, amount), z: lerp(start.z, target.z, amount), lockedLab: null };
  });
  return { ...to, trap, points };
}
/* app.state becomes `next` at once; only the drawing eases toward it. */
export function tweenToState(next, durationMs) {
  cancelTween();
  const from = app.state;
  app.state = next;
  if (prefersReducedMotion || from.points.length !== next.points.length) {
    drawView(app.state);
    return;
  }
  const startTime = performance.now();
  const drawFrame = (now) => {
    const progress = clamp((now - startTime) / durationMs, 0, 1), eased = 1 - (1 - progress) ** 3;
    if (progress < 1) {
      drawView(interpolateStates(from, next, eased));
      tweenFrame = requestAnimationFrame(drawFrame);
    } else {
      tweenFrame = 0;
      drawView(app.state);
    }
  };
  drawFrame(startTime);
}
