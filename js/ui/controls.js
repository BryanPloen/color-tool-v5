/* The swatch rail (click copies, the lock locks), the buttons, and the keyboard shortcuts. */

import { clamp, createRandomSeed } from '../color.js';
import { shuffleWithinRing, shuffleNewRegion, setColorCount, togglePointLock, setTemperature, MIN_COLOR_COUNT, MAX_COLOR_COUNT } from '../model.js';
import { requireElement } from './dom.js';
import { app } from './store.js';
import { showToast, copyText } from './toast.js';
import { drawView, selectColor, refreshHighlight } from './render.js';
import { snapshotState, commitHistory, undo, redo, cancelTween, tweenToState } from './history.js';

const SHUFFLE_TWEEN_MS = 520;
const TEMPERATURE_TWEEN_MS = 460;
/* Space on one of these activates it, so it must not also shuffle. */
const INTERACTIVE_ELEMENT_SELECTOR = 'button, a, input, textarea, select, [role="button"], [tabindex]';

function copyColor(index) {
  selectColor(index);
  drawView(app.state);
  const hex = app.palette.colors[index].hex.toUpperCase();
  copyText(hex, `Copied ${hex}`);
}
/* keepRing: new lightness range and harmony only; otherwise a whole new region (ring included). */
function shuffle(keepRing) {
  const beforeSnapshot = snapshotState();
  const shuffleOperation = keepRing ? shuffleWithinRing : shuffleNewRegion;
  tweenToState(shuffleOperation(app.state, createRandomSeed()), SHUFFLE_TWEEN_MS);
  commitHistory(beforeSnapshot);
}
function changeColorCount(requestedCount) {
  const count = clamp(requestedCount, MIN_COLOR_COUNT, MAX_COLOR_COUNT);
  if (count === app.state.points.length) return;
  const beforeSnapshot = snapshotState();
  cancelTween();
  app.state = setColorCount(app.state, count, createRandomSeed());
  commitHistory(beforeSnapshot);
  drawView(app.state);
}
function toggleLockAt(index) {
  const { state } = app;
  selectColor(index);
  const lockedCount = state.points.filter((point) => point.lockedLab).length;
  if (!state.points[index].lockedLab && lockedCount >= state.points.length - 1) {
    showToast('Keep one color unlocked.');
    drawView(state);
    return;
  }
  const beforeSnapshot = snapshotState();
  togglePointLock(state, index);
  commitHistory(beforeSnapshot);
  drawView(state);
}

export function initControls() {
  const swatchList = requireElement('#swatchList');

  /* ---------- swatch rail ---------- */
  swatchList.addEventListener('click', (event) => {
    const row = event.target.closest('.row');
    if (!row) return;
    const index = Number(row.dataset.index);
    if (event.target.closest('.r-lock')) toggleLockAt(index);
    else copyColor(index);
  });
  swatchList.addEventListener('pointerover', (event) => {
    const row = event.target.closest('.row');
    if (!row) return;
    app.hoveredIndex = Number(row.dataset.index);
    refreshHighlight();
  });
  swatchList.addEventListener('pointerleave', () => {
    app.hoveredIndex = -1;
    refreshHighlight();
  });

  /* ---------- buttons ---------- */
  requireElement('#temperatureSegment').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-temperature]');
    if (!button) return;
    const temperature = Number(button.dataset.temperature);
    if (temperature === app.state.temperature) return;
    const beforeSnapshot = snapshotState();
    tweenToState(shuffleNewRegion(setTemperature(app.state, temperature), createRandomSeed()), TEMPERATURE_TWEEN_MS);
    commitHistory(beforeSnapshot);
  });
  /* The specimen is part of the state (it sets the contrast targets), so switching it is an undo step. */
  requireElement('#specimenSegment').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-specimen]');
    if (!button || button.dataset.specimen === app.state.specimen) return;
    const beforeSnapshot = snapshotState();
    app.state.specimen = button.dataset.specimen;
    commitHistory(beforeSnapshot);
    drawView(app.state);
  });
  requireElement('#shuffle').addEventListener('click', (event) => shuffle(event.shiftKey));
  requireElement('#fewerColors').addEventListener('click', () => changeColorCount(app.state.points.length - 1));
  requireElement('#moreColors').addEventListener('click', () => changeColorCount(app.state.points.length + 1));
  requireElement('#copyAll').addEventListener('click', () => {
    copyText(app.palette.hexes.map((hex) => hex.toUpperCase()).join('\n'), `Copied ${app.palette.hexes.length} colors`);
  });
  requireElement('#undo').addEventListener('click', undo);
  requireElement('#redo').addEventListener('click', redo);

  /* ---------- keyboard ---------- */
  document.addEventListener('keydown', (event) => {
    const hasCommandModifier = event.metaKey || event.ctrlKey, key = event.key.toLowerCase();
    if (hasCommandModifier && key === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo(); else undo();
      return;
    }
    if (hasCommandModifier && key === 'y') {
      event.preventDefault();
      redo();
      return;
    }
    if (hasCommandModifier || event.altKey) return;
    if (key === 'r' || (key === ' ' && !event.target.closest(INTERACTIVE_ELEMENT_SELECTOR))) {
      event.preventDefault();
      shuffle(event.shiftKey);
    }
  });
}
