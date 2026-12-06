/* Pointer and keyboard input on the editor: drag dots, the ring, the knob and the lightness band. */

import { movePointOnDisc, setPointLightness, setTrapRadius, moveTrapCenter, setLightnessBandEdge, shiftLightnessBand } from '../model.js';
import { requireElement } from './dom.js';
import { app } from './store.js';
import { DISC_UNITS_PER_AB, BAR_HEIGHT, discX, discY, discXToA, discYToB, barY, barYToLightness, pointerToViewBox } from './editor.js';
import { drawView, scheduleDraw, selectColor, refreshHighlight } from './render.js';
import { snapshotState, commitHistory, cancelTween } from './history.js';

const KEY_STEP_AB = 0.004, KEY_STEP_AB_WITH_SHIFT = 0.02;
const KEY_STEP_LIGHTNESS = 0.01, KEY_STEP_LIGHTNESS_WITH_SHIFT = 0.05;
/* key -> [a direction, b direction, lightness direction] */
const KEY_DIRECTIONS = {
  ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0], ArrowUp: [0, 1, 0], ArrowDown: [0, -1, 0],
  PageUp: [0, 0, 1], PageDown: [0, 0, -1]
};

export function initEditorInput() {
  const editorSvg = requireElement('#editor');
  let drag = null;

  editorSvg.addEventListener('pointerdown', (event) => {
    const target = event.target.closest('[data-role]');
    const pointer = pointerToViewBox(event);
    if (!target || !pointer) return;
    event.preventDefault();
    cancelTween();
    drawView(app.state);
    const { role } = target.dataset, index = target.dataset.index === undefined ? -1 : Number(target.dataset.index);
    const color = index >= 0 ? app.palette.colors[index] : null, { trap } = app.state;
    drag = { role, index, pointerId: event.pointerId, beforeSnapshot: snapshotState(), offsetX: 0, offsetY: 0, startY: pointer.y, trapAtStart: structuredClone(trap) };
    if (role === 'disc-point') { drag.offsetX = discX(color.position[1]) - pointer.x; drag.offsetY = discY(color.position[2]) - pointer.y; }
    else if (role === 'bar-point') drag.offsetY = barY(color.position[0]) - pointer.y;
    else if (role === 'move-trap') { drag.offsetX = discX(trap.a) - pointer.x; drag.offsetY = discY(trap.b) - pointer.y; }
    if (index >= 0) selectColor(index);
    editorSvg.setPointerCapture(event.pointerId);
    editorSvg.classList.add('dragging');
    scheduleDraw();
  });

  editorSvg.addEventListener('pointermove', (event) => {
    if (drag?.pointerId !== event.pointerId) return;
    const pointer = pointerToViewBox(event);
    if (!pointer) return;
    const { state } = app, x = pointer.x + drag.offsetX, y = pointer.y + drag.offsetY;
    switch (drag.role) {
      case 'disc-point': movePointOnDisc(state, drag.index, discXToA(x), discYToB(y)); break;
      case 'bar-point': setPointLightness(state, drag.index, barYToLightness(y)); break;
      case 'resize-ring': setTrapRadius(state, Math.hypot(pointer.x - discX(state.trap.a), pointer.y - discY(state.trap.b)) / DISC_UNITS_PER_AB); break;
      case 'move-trap': moveTrapCenter(state, discXToA(x), discYToB(y)); break;
      case 'band-top': setLightnessBandEdge(state, 'top', barYToLightness(pointer.y)); break;
      case 'band-bottom': setLightnessBandEdge(state, 'bottom', barYToLightness(pointer.y)); break;
      case 'move-band':
        state.trap = structuredClone(drag.trapAtStart);
        shiftLightnessBand(state, -(pointer.y - drag.startY) / BAR_HEIGHT);
        break;
      default: throw new Error(`editor-input: unknown drag role "${drag.role}"`);
    }
    scheduleDraw();
  });

  /* The browser releases pointer capture by itself after pointerup and pointercancel. */
  const endDrag = (event) => {
    if (drag?.pointerId !== event.pointerId) return;
    const { beforeSnapshot } = drag;
    drag = null;
    editorSvg.classList.remove('dragging');
    if (snapshotState() !== beforeSnapshot) commitHistory(beforeSnapshot);
    drawView(app.state);
  };
  editorSvg.addEventListener('pointerup', endDrag);
  editorSvg.addEventListener('pointercancel', endDrag);

  const setHoveredFrom = (event, isEntering) => {
    const target = event.target.closest('[data-index]');
    if (!target || drag) return;
    app.hoveredIndex = isEntering ? Number(target.dataset.index) : -1;
    refreshHighlight();
  };
  editorSvg.addEventListener('pointerover', (event) => setHoveredFrom(event, true));
  editorSvg.addEventListener('pointerout', (event) => setHoveredFrom(event, false));

  editorSvg.addEventListener('keydown', (event) => {
    const target = event.target.closest('[data-role="disc-point"]'), direction = KEY_DIRECTIONS[event.key];
    if (!target || !direction) return;
    const [aDirection, bDirection, lightnessDirection] = direction;
    const index = Number(target.dataset.index), { position } = app.palette.colors[index], beforeSnapshot = snapshotState();
    if (lightnessDirection) {
      setPointLightness(app.state, index, position[0] + lightnessDirection * (event.shiftKey ? KEY_STEP_LIGHTNESS_WITH_SHIFT : KEY_STEP_LIGHTNESS));
    } else {
      const step = event.shiftKey ? KEY_STEP_AB_WITH_SHIFT : KEY_STEP_AB;
      movePointOnDisc(app.state, index, position[1] + aDirection * step, position[2] + bDirection * step);
    }
    event.preventDefault();
    selectColor(index);
    commitHistory(beforeSnapshot, `key${index}`);
    drawView(app.state);
  });
}
