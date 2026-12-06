/* Drawing everything for a view, and which color is current. */

import { readPalette, harmonyNameForSeed, MIN_COLOR_COUNT, MAX_COLOR_COUNT } from '../model.js';
import { requireElement } from './dom.js';
import { app } from './store.js';
import { buildList, drawList, highlightList } from './list.js';
import { buildEditor, drawEditor, highlightEditor, resetEditorCache } from './editor.js';
import { drawSpecimen } from './specimen.js';
import { drawSpace3d } from './space3d.js';

const colorCountOutput = requireElement('#colorCount');
const harmonyNameLabel = requireElement('#harmonyName');
const fewerColorsButton = requireElement('#fewerColors');
const moreColorsButton = requireElement('#moreColors');
const undoButton = requireElement('#undo');
const redoButton = requireElement('#redo');
const temperatureButtons = document.querySelectorAll('#temperatureSegment button[data-temperature]');
const specimenButtons = document.querySelectorAll('#specimenSegment button[data-specimen]');

let builtColorCount = 0, isDrawScheduled = false, lastDrawnView = null;

/* Never draw from a state that holds NaN or Infinity. */
function hasOnlyFiniteNumbers(view) {
  const { trap, points } = view;
  const numbers = [trap.a, trap.b, trap.radius, trap.lightnessMin, trap.lightnessMax, view.temperature,
    ...points.flatMap((point) => point.lockedLab ?? [point.x, point.y, point.z])];
  return numbers.every(Number.isFinite);
}

/* `view` is app.state, or an in-between state while a tween runs. */
export function drawView(view) {
  if (!hasOnlyFiniteNumbers(view)) {
    console.error('drawView: skipped a view with non-finite numbers: ', view);
    return;
  }
  const count = view.points.length;
  if (builtColorCount !== count) {
    buildList(count);
    buildEditor(count);
    resetEditorCache();
    builtColorCount = count;
  }
  if (app.selectedIndex >= count) app.selectedIndex = count - 1;
  lastDrawnView = view;
  app.palette = readPalette(view);
  drawList(app.palette);
  drawSpecimen(app.palette, view.specimen);
  drawEditor(view, app.palette, app.selectedIndex);
  refreshHighlight();

  colorCountOutput.textContent = count;
  harmonyNameLabel.textContent = harmonyNameForSeed(view.seed).toUpperCase();
  fewerColorsButton.disabled = count <= MIN_COLOR_COUNT;
  moreColorsButton.disabled = count >= MAX_COLOR_COUNT;
  undoButton.disabled = !app.undoStack.length;
  redoButton.disabled = !app.redoStack.length;
  for (const button of temperatureButtons) button.setAttribute('aria-pressed', String(Number(button.dataset.temperature) === view.temperature));
  for (const button of specimenButtons) button.setAttribute('aria-pressed', String(button.dataset.specimen === view.specimen));
}
export function scheduleDraw() {
  if (isDrawScheduled) return;
  isDrawScheduled = true;
  requestAnimationFrame(() => {
    isDrawScheduled = false;
    drawView(app.state);
  });
}

/* One color is "current": the one under the pointer, else the selected one. Its row, dots and 3D point light up together. */
export function refreshHighlight() {
  const highlightedIndex = app.hoveredIndex >= 0 ? app.hoveredIndex : app.selectedIndex;
  highlightEditor(highlightedIndex);
  highlightList(highlightedIndex);
  if (app.palette) drawSpace3d(lastDrawnView ?? app.state, app.palette, highlightedIndex);
}
export function selectColor(index) {
  app.selectedIndex = index;
  resetEditorCache();
}
