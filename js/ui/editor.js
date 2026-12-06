/* The editor: a disc of hue and chroma with the trap's ring, and a bar of lightness with the trap's band.
   This module only builds and draws the SVG and canvases; editor-input.js handles the pointer and keys. */

import { clamp, labToHex, labToLinearRgb, linearToSrgb } from '../color.js';
import { EDITOR_AB_HALF_WIDTH } from '../model.js';
import { requireElement, setAttributes, createSvgElement, readableTextColor } from './dom.js';

/* ---------- geometry, in viewBox units (420 x 320) ---------- */
const VIEWBOX_WIDTH = 420, VIEWBOX_HEIGHT = 320;
const DISC_LEFT = 10, DISC_TOP = 10, DISC_SIZE = 300;
const DISC_CENTER_X = DISC_LEFT + DISC_SIZE / 2, DISC_CENTER_Y = DISC_TOP + DISC_SIZE / 2;
export const DISC_UNITS_PER_AB = DISC_SIZE / (2 * EDITOR_AB_HALF_WIDTH);
const BAR_CENTER_X = 384, BAR_LEFT = 362, BAR_WIDTH = 44, BAR_TOP = 10;
export const BAR_HEIGHT = 300;
const BAR_LANE_SPACING = 12, BAR_LANE_COUNT = 3;
const KNOB_EDGE_MARGIN = 8, KNOB_MIN_CLEARANCE = 20;

export const discX = (a) => DISC_CENTER_X + a * DISC_UNITS_PER_AB;
export const discY = (b) => DISC_CENTER_Y - b * DISC_UNITS_PER_AB;
export const discXToA = (x) => (x - DISC_CENTER_X) / DISC_UNITS_PER_AB;
export const discYToB = (y) => -(y - DISC_CENTER_Y) / DISC_UNITS_PER_AB;
export const barY = (lightness) => BAR_TOP + BAR_HEIGHT - lightness * BAR_HEIGHT;
export const barYToLightness = (y) => (BAR_TOP + BAR_HEIGHT - y) / BAR_HEIGHT;

/* ---------- elements ---------- */
const editorSvg = requireElement('#editor');
const sliceFaintCanvas = requireElement('#sliceFaint');      /* the whole slice, faded */
const sliceInRingCanvas = requireElement('#sliceInRing');    /* the same slice, clipped to the ring */
const sliceFaintContext = sliceFaintCanvas.getContext('2d');
const sliceInRingContext = sliceInRingCanvas.getContext('2d');
const SLICE_RESOLUTION = sliceFaintCanvas.width;
const GAMUT_EDGE_FEATHER = 0.012;   /* how far out of gamut (linear RGB) a slice pixel fades to transparent */

let parts = {}, discDots = [], barDots = [];
let lastSliceLightness = -1, lastBarGradientKey = '', knobAngle = -Math.PI / 4;

/* Pointer position in viewBox units, or null while the editor has no size (hidden). */
export function pointerToViewBox(event) {
  const rect = editorSvg.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  return { x: (event.clientX - rect.left) * VIEWBOX_WIDTH / rect.width, y: (event.clientY - rect.top) * VIEWBOX_HEIGHT / rect.height };
}
/* Forget the cached slice and bar gradient, so the next draw repaints them. */
export function resetEditorCache() {
  lastSliceLightness = -1;
  lastBarGradientKey = '';
}

export function buildEditor(count) {
  editorSvg.replaceChildren();
  const defs = createSvgElement('defs', {}, editorSvg);
  const barGradient = createSvgElement('linearGradient', { id: 'lightnessGradient', x1: 0, y1: 1, x2: 0, y2: 0 }, defs);
  const gradientStops = Array.from({ length: 9 }, (_, i) => createSvgElement('stop', { offset: `${i / 8 * 100}%`, 'stop-color': '#888' }, barGradient));
  const discClip = createSvgElement('clipPath', { id: 'discClip' }, defs);
  createSvgElement('rect', { x: DISC_LEFT, y: DISC_TOP, width: DISC_SIZE, height: DISC_SIZE, rx: 4 }, discClip);
  const barClip = createSvgElement('clipPath', { id: 'barClip' }, defs);
  createSvgElement('rect', { x: BAR_LEFT, y: BAR_TOP, width: BAR_WIDTH, height: BAR_HEIGHT, rx: 8 }, barClip);

  for (const chroma of [0.1, 0.2, 0.3]) createSvgElement('circle', { cx: DISC_CENTER_X, cy: DISC_CENTER_Y, r: chroma * DISC_UNITS_PER_AB, class: 'guide', 'clip-path': 'url(#discClip)' }, editorSvg);
  createSvgElement('line', { x1: DISC_LEFT, y1: DISC_CENTER_Y, x2: DISC_LEFT + DISC_SIZE, y2: DISC_CENTER_Y, class: 'guide' }, editorSvg);
  createSvgElement('line', { x1: DISC_CENTER_X, y1: DISC_TOP, x2: DISC_CENTER_X, y2: DISC_TOP + DISC_SIZE, class: 'guide' }, editorSvg);
  createSvgElement('rect', { x: DISC_LEFT, y: DISC_TOP, width: DISC_SIZE, height: DISC_SIZE, rx: 4, class: 'frame' }, editorSvg);

  const ringGroup = createSvgElement('g', { 'clip-path': 'url(#discClip)' }, editorSvg);
  parts = {
    gradientStops,
    trapBody: createSvgElement('circle', { class: 'bodyhit', 'data-role': 'move-trap' }, ringGroup),
    ringUnderlay: createSvgElement('circle', { class: 'ringvis u' }, ringGroup),
    ringOutline: createSvgElement('circle', { class: 'ringvis o' }, ringGroup),
    ringHitArea: createSvgElement('circle', { class: 'ringhit', 'data-role': 'resize-ring' }, ringGroup),
    ringKnob: createSvgElement('circle', { class: 'knob', r: 6.5, 'data-role': 'resize-ring' }, editorSvg)
  };
  createSvgElement('rect', { x: BAR_LEFT, y: BAR_TOP, width: BAR_WIDTH, height: BAR_HEIGHT, rx: 8, fill: 'url(#lightnessGradient)', class: 'bar' }, editorSvg);
  const dimGroup = createSvgElement('g', { 'clip-path': 'url(#barClip)' }, editorSvg);
  Object.assign(parts, {
    dimAboveBand: createSvgElement('rect', { x: BAR_LEFT, width: BAR_WIDTH, class: 'dim' }, dimGroup),
    dimBelowBand: createSvgElement('rect', { x: BAR_LEFT, width: BAR_WIDTH, class: 'dim' }, dimGroup),
    bandOutline: createSvgElement('rect', { x: BAR_CENTER_X - 34, width: 68, rx: 8, class: 'bandrect' }, editorSvg),
    bandBody: createSvgElement('rect', { x: BAR_CENTER_X - 34, width: 68, class: 'bandbody', 'data-role': 'move-band' }, editorSvg),
    bandTopEdge: createSvgElement('rect', { x: BAR_CENTER_X - 40, width: 80, height: 20, class: 'edge', 'data-role': 'band-top' }, editorSvg),
    bandBottomEdge: createSvgElement('rect', { x: BAR_CENTER_X - 40, width: 80, height: 20, class: 'edge', 'data-role': 'band-bottom' }, editorSvg),
    bandTopPill: createSvgElement('rect', { x: BAR_CENTER_X - 14, width: 28, height: 9, rx: 4.5, class: 'pill' }, editorSvg),
    bandBottomPill: createSvgElement('rect', { x: BAR_CENTER_X - 14, width: 28, height: 9, rx: 4.5, class: 'pill' }, editorSvg)
  });

  discDots = Array.from({ length: count }, (_, index) => {
    const group = createSvgElement('g', { class: 'pd', 'data-role': 'disc-point', 'data-index': index, tabindex: 0, role: 'button' }, editorSvg);
    const halo = createSvgElement('circle', { class: 'halo' }, group);
    const dot = createSvgElement('circle', { class: 'dot' }, group);
    const lockMark = createSvgElement('circle', { class: 'lockmark', r: 2.6 }, group);
    createSvgElement('circle', { class: 'hit', r: 21 }, group);
    return { group, halo, dot, lockMark };
  });
  barDots = Array.from({ length: count }, (_, index) => {
    const group = createSvgElement('g', { class: 'pb', 'data-role': 'bar-point', 'data-index': index }, editorSvg);
    const halo = createSvgElement('circle', { class: 'halo' }, group);
    const dot = createSvgElement('circle', { class: 'dot' }, group);
    createSvgElement('circle', { class: 'hit', r: 10 }, group);
    return { group, halo, dot };
  });
}

const placeAt = (group, x, y) => group.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);

/* Keep the ring's resize knob where it was, unless it would sit on a color dot or outside the disc. */
function placeRingKnob(centerX, centerY, ringRadius, palette) {
  const positionAt = (angle) => [centerX + ringRadius * Math.cos(angle), centerY + ringRadius * Math.sin(angle)];
  const clearanceAt = (angle) => {
    const [x, y] = positionAt(angle);
    if (x < DISC_LEFT + KNOB_EDGE_MARGIN || x > DISC_LEFT + DISC_SIZE - KNOB_EDGE_MARGIN ||
      y < DISC_TOP + KNOB_EDGE_MARGIN || y > DISC_TOP + DISC_SIZE - KNOB_EDGE_MARGIN) return -1;
    return Math.min(1e9, ...palette.colors.map((color) => Math.hypot(x - discX(color.position[1]), y - discY(color.position[2]))));
  };
  if (clearanceAt(knobAngle) < KNOB_MIN_CLEARANCE) {
    let bestAngle = knobAngle, bestClearance = -2;
    for (let k = 0; k < 24; k++) {
      const angle = -Math.PI / 4 + k * Math.PI / 12, clearance = clearanceAt(angle);
      if (clearance > bestClearance) { bestClearance = clearance; bestAngle = angle; }
    }
    knobAngle = bestAngle;
  }
  return positionAt(knobAngle);
}

export function drawEditor(view, palette, selectedIndex) {
  const { trap } = view, centerX = discX(trap.a), centerY = discY(trap.b), ringRadius = trap.radius * DISC_UNITS_PER_AB;
  const toDiscPercent = (value) => (value / DISC_SIZE * 100).toFixed(3);
  sliceInRingCanvas.style.clipPath = `circle(${toDiscPercent(ringRadius)}% at ${toDiscPercent(centerX - DISC_LEFT)}% ${toDiscPercent(centerY - DISC_TOP)}%)`;
  for (const circle of [parts.trapBody, parts.ringUnderlay, parts.ringOutline, parts.ringHitArea]) setAttributes(circle, { cx: centerX, cy: centerY, r: ringRadius });
  const [knobX, knobY] = placeRingKnob(centerX, centerY, ringRadius, palette);
  setAttributes(parts.ringKnob, { cx: knobX, cy: knobY });

  const bandTopY = barY(trap.lightnessMax), bandBottomY = barY(trap.lightnessMin);
  setAttributes(parts.dimAboveBand, { y: BAR_TOP, height: Math.max(0, bandTopY - BAR_TOP) });
  setAttributes(parts.dimBelowBand, { y: bandBottomY, height: Math.max(0, BAR_TOP + BAR_HEIGHT - bandBottomY) });
  for (const rect of [parts.bandOutline, parts.bandBody]) setAttributes(rect, { y: bandTopY, height: bandBottomY - bandTopY });
  parts.bandTopEdge.setAttribute('y', bandTopY - 10);
  parts.bandBottomEdge.setAttribute('y', bandBottomY - 10);
  parts.bandTopPill.setAttribute('y', bandTopY - 4.5);
  parts.bandBottomPill.setAttribute('y', bandBottomY - 4.5);

  /* lanes on the bar: neighbors in lightness take different lanes */
  const lightToDark = palette.colors.map((_, i) => i).sort((first, second) => palette.colors[second].position[0] - palette.colors[first].position[0] || first - second);
  const laneOf = [];
  lightToDark.forEach((colorIndex, rank) => { laneOf[colorIndex] = rank % BAR_LANE_COUNT; });
  palette.colors.forEach((color, i) => {
    const discDot = discDots[i], barDot = barDots[i];
    placeAt(discDot.group, discX(color.position[1]), discY(color.position[2]));
    placeAt(barDot.group, BAR_CENTER_X + (laneOf[i] - 1) * BAR_LANE_SPACING, barY(color.position[0]));
    discDot.dot.setAttribute('fill', color.hex);
    barDot.dot.setAttribute('fill', color.hex);
    setAttributes(discDot.lockMark, { fill: readableTextColor(color.hex), visibility: color.isLocked ? 'visible' : 'hidden' });
    discDot.group.setAttribute('aria-label', `Color ${i + 1}, ${color.hex.toUpperCase()}${color.isLocked ? ', locked' : ''}. Arrow keys move it.`);
  });

  /* disc background: every color available at the selected dot's lightness */
  const selected = palette.colors[selectedIndex] ?? null;
  const sliceLightness = selected ? selected.position[0] : (trap.lightnessMin + trap.lightnessMax) / 2;
  if (Math.abs(sliceLightness - lastSliceLightness) > 0.003) {
    drawSlice(sliceLightness);
    lastSliceLightness = sliceLightness;
  }
  const gradientA = selected ? selected.position[1] : trap.a, gradientB = selected ? selected.position[2] : trap.b;
  const gradientKey = `${gradientA.toFixed(3)},${gradientB.toFixed(3)}`;
  if (gradientKey !== lastBarGradientKey) {
    lastBarGradientKey = gradientKey;
    parts.gradientStops.forEach((stop, i) => stop.setAttribute('stop-color', labToHex([i / 8, gradientA, gradientB])));
  }
}

/* Enlarge the current color's dots on the disc and the bar. */
export function highlightEditor(highlightedIndex) {
  discDots.forEach(({ halo, dot }, i) => {
    const isOn = i === highlightedIndex;
    halo.setAttribute('r', isOn ? 13.5 : 11.5);
    dot.setAttribute('r', isOn ? 11 : 9);
  });
  barDots.forEach(({ halo, dot }, i) => {
    const isOn = i === highlightedIndex;
    halo.setAttribute('r', isOn ? 10 : 8.5);
    dot.setAttribute('r', isOn ? 8 : 6.5);
  });
}

const toByte = (linearChannel) => Math.round(clamp(linearToSrgb(clamp(linearChannel, 0, 1)), 0, 1) * 255);

function drawSlice(lightness) {
  const image = sliceFaintContext.createImageData(SLICE_RESOLUTION, SLICE_RESOLUTION), pixels = image.data;
  let offset = 0;
  for (let row = 0; row < SLICE_RESOLUTION; row++) {
    const b = -((row + 0.5) / SLICE_RESOLUTION * 2 - 1) * EDITOR_AB_HALF_WIDTH;
    for (let column = 0; column < SLICE_RESOLUTION; column++, offset += 4) {
      const a = ((column + 0.5) / SLICE_RESOLUTION * 2 - 1) * EDITOR_AB_HALF_WIDTH;
      const [red, green, blue] = labToLinearRgb(lightness, a, b);
      const overshoot = Math.max(red, green, blue, 1) - 1, undershoot = -Math.min(red, green, blue, 0);
      const outOfGamut = Math.max(overshoot, undershoot);
      if (outOfGamut > GAMUT_EDGE_FEATHER) { pixels[offset + 3] = 0; continue; }
      pixels[offset] = toByte(red);
      pixels[offset + 1] = toByte(green);
      pixels[offset + 2] = toByte(blue);
      pixels[offset + 3] = outOfGamut <= 0 ? 255 : Math.round(255 * (1 - outOfGamut / GAMUT_EDGE_FEATHER));
    }
  }
  sliceFaintContext.putImageData(image, 0, 0);
  sliceInRingContext.clearRect(0, 0, SLICE_RESOLUTION, SLICE_RESOLUTION);
  sliceInRingContext.drawImage(sliceFaintCanvas, 0, 0);
}
