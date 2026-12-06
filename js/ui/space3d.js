/* Equilibrium Studio: 3D OKLab infographic.
   Renders the sRGB gamut silhouette, the trap cylinder, the lightness-to-hue path curve,
   chroma spokes, and depth-sorted palette points on a HiDPI 2D canvas with interactive orbit. */

import { clamp, clipToGamut, labToHex, contrastRatio, maxPairContrast } from '../color.js';
import { assignColorRoles } from '../model.js';
import { requireElement, readableTextColor, readCssVariable } from './dom.js';

/* ---------- camera ---------- */
const DEFAULT_YAW = -0.62, DEFAULT_PITCH = 0.36, PITCH_LIMIT = 1.15;
const YAW_PER_PIXEL = 0.011, PITCH_PER_PIXEL = 0.009;
const CAMERA_DISTANCE = 3.1;
const AB_TO_WORLD = 2.15, LIGHTNESS_TO_WORLD = 1.15;   /* a and b scaled up so the cylinder reads clearly */
const MAX_PIXEL_RATIO = 2, MIN_DRAWABLE_SIZE = 10;
const FULL_TURN = Math.PI * 2;

/* ---------- drawing constants ---------- */
const GAMUT_RING_LIGHTNESSES = [0.25, 0.50, 0.75], GAMUT_PROBE_CHROMA = 0.36;
const TRAP_RING_STEPS = 44, PATH_SEGMENTS_PER_SPAN = 14;
const GLASS_BODY_GRADIENT = [[0, 'rgba(128,128,136,0.10)'], [0.28, 'rgba(255,255,255,0.06)'], [0.65, 'rgba(128,128,136,0.02)'], [1, 'rgba(128,128,136,0.11)']];
const SPHERE_SHADING_GRADIENT = [[0, 'rgba(255,255,255,0.38)'], [0.45, 'rgba(255,255,255,0.0)'], [1, 'rgba(0,0,0,0.28)']];
const AXIS_LABELS = [
  ['L 1.0', [1.06, 0, 0]], ['L 0.0', [-0.06, 0, 0]],
  ['+A', [0.5, 0.36, 0]], ['-A', [0.5, -0.36, 0]],
  ['+B', [0.5, 0, 0.36]], ['-B', [0.5, 0, -0.36]]
];

let canvas, context, infoElement;
let yaw = DEFAULT_YAW, pitch = DEFAULT_PITCH, orbitDrag = null;
let viewWidth = 0, viewHeight = 0;
let lastDrawArguments = null;
let gamutWireframe = null;

/* sRGB gamut boundary rings and ribs in OKLab, computed once. */
function getGamutWireframe() {
  if (gamutWireframe) return gamutWireframe;
  const probe = (lightness, angle) => clipToGamut([lightness, GAMUT_PROBE_CHROMA * Math.cos(angle), GAMUT_PROBE_CHROMA * Math.sin(angle)]);
  const rings = GAMUT_RING_LIGHTNESSES.map((lightness) => Array.from({ length: 41 }, (_, i) => probe(lightness, i / 40 * FULL_TURN)));
  const ribs = [0, 1, 2, 3].map((k) => {
    const angle = k / 4 * FULL_TURN + Math.PI / 4;
    return Array.from({ length: 17 }, (_, j) => probe(0.04 + j / 16 * 0.92, angle));
  });
  gamutWireframe = { rings, ribs };
  return gamutWireframe;
}

/* Project an OKLab [L, a, b] point to canvas coordinates plus camera depth. World axes: x = a, y = L - 0.5, z = b. */
function project([lightness, a, b]) {
  const worldX = a * AB_TO_WORLD, worldZ = b * AB_TO_WORLD, worldY = (lightness - 0.5) * LIGHTNESS_TO_WORLD;
  const cosYaw = Math.cos(yaw), sinYaw = Math.sin(yaw);
  const rotatedX = worldX * cosYaw - worldZ * sinYaw;
  const rotatedZ = worldX * sinYaw + worldZ * cosYaw;
  const cosPitch = Math.cos(pitch), sinPitch = Math.sin(pitch);
  const rotatedY = worldY * cosPitch - rotatedZ * sinPitch;
  const depth = worldY * sinPitch + rotatedZ * cosPitch;
  const perspective = CAMERA_DISTANCE / (CAMERA_DISTANCE - depth);
  const scale = Math.min(viewWidth, viewHeight) * 0.64;
  return { x: viewWidth * 0.5 + rotatedX * scale * perspective, y: viewHeight * 0.51 - rotatedY * scale * perspective, depth, perspective };
}

/* Catmull-Rom spline through 3D OKLab points, for a smooth path. */
function sampleSpline(points, segmentsPerSpan) {
  if (points.length < 2) return points.slice();
  const samples = [];
  for (let i = 0; i < points.length - 1; i++) {
    const before = points[Math.max(0, i - 1)], start = points[i], end = points[i + 1], after = points[Math.min(points.length - 1, i + 2)];
    for (let s = 0; s < segmentsPerSpan; s++) {
      const t = s / segmentsPerSpan, t2 = t * t, t3 = t2 * t;
      samples.push([0, 1, 2].map((axis) => 0.5 * (
        2 * start[axis] +
        (-before[axis] + end[axis]) * t +
        (2 * before[axis] - 5 * start[axis] + 4 * end[axis] - after[axis]) * t2 +
        (-before[axis] + 3 * start[axis] - 3 * end[axis] + after[axis]) * t3
      )));
    }
  }
  samples.push(points.at(-1));
  return samples;
}

const readTheme = () => ({ ink: readCssVariable('--ink'), muted: readCssVariable('--muted'), background: readCssVariable('--bg'), mono: readCssVariable('--mono') });

/* Maps camera depth (-0.85..+0.85) to 0..1, where 1 is closest to the camera. */
const depthNearness = (depth) => clamp((depth + 0.85) / 1.7, 0, 1);

/* ---------- canvas primitives ---------- */
function strokeSegment(from, to) {
  context.beginPath();
  context.moveTo(from.x, from.y);
  context.lineTo(to.x, to.y);
  context.stroke();
}
function fillCircle(center, radius) {
  context.beginPath();
  context.arc(center.x, center.y, radius, 0, FULL_TURN);
  context.fill();
}
function setTextStyle(theme, weightAndSize, color, alpha, align) {
  context.font = `${weightAndSize} ${theme.mono}`;
  context.fillStyle = color;
  context.globalAlpha = alpha;
  context.textAlign = align;
  context.textBaseline = 'middle';
}
/* A 3D polyline whose segments fade and thin with distance (front crisp, back faded). */
function strokeDepthPolyline(labPoints, backAlpha, frontAlpha, baseWidth) {
  for (let i = 0; i < labPoints.length - 1; i++) {
    const from = project(labPoints[i]), to = project(labPoints[i + 1]);
    const nearness = depthNearness((from.depth + to.depth) * 0.5);
    context.globalAlpha = backAlpha + (frontAlpha - backAlpha) * nearness;
    context.lineWidth = baseWidth * (0.75 + 0.45 * nearness);
    strokeSegment(from, to);
  }
}
function fillPolygon3d(labPoints) {
  context.beginPath();
  labPoints.map(project).forEach((point, i) => (i === 0 ? context.moveTo(point.x, point.y) : context.lineTo(point.x, point.y)));
  context.closePath();
  context.fill();
}

/* ---------- scene sections, back to front ---------- */
function drawGamutWireframe(theme) {
  const { rings, ribs } = getGamutWireframe();
  context.save();
  context.strokeStyle = theme.ink;
  for (const ring of rings) strokeDepthPolyline(ring, 0.03, 0.14, 0.9);
  for (const rib of ribs) strokeDepthPolyline(rib, 0.03, 0.12, 0.85);
  context.restore();
}

function drawAxes(theme) {
  context.save();
  context.strokeStyle = theme.ink;
  strokeDepthPolyline([[0, 0, 0], [1, 0, 0]], 0.16, 0.28, 1);
  strokeDepthPolyline([[0.5, -0.32, 0], [0.5, 0.32, 0]], 0.10, 0.28, 1);
  strokeDepthPolyline([[0.5, 0, -0.32], [0.5, 0, 0.32]], 0.10, 0.28, 1);
  context.globalAlpha = 0.28;
  context.lineWidth = 1;
  for (const lightness of [0.2, 0.4, 0.6, 0.8]) {
    const tick = project([lightness, 0, 0]);
    strokeSegment({ x: tick.x - 3, y: tick.y }, { x: tick.x + 3, y: tick.y });
  }
  setTextStyle(theme, '500 9.5px', theme.muted, 0.85, 'center');
  for (const [text, lab] of AXIS_LABELS) {
    const position = project(lab);
    context.fillText(text, position.x, position.y);
  }
  context.restore();
}

/* Translucent glass cylinder: shaded body, caps, silhouette edges, dashed rings and the center spine. */
function drawTrapCylinder(trap, theme) {
  const topRing = [], bottomRing = [];
  for (let step = 0; step <= TRAP_RING_STEPS; step++) {
    const angle = step / TRAP_RING_STEPS * FULL_TURN;
    const a = trap.a + trap.radius * Math.cos(angle), b = trap.b + trap.radius * Math.sin(angle);
    topRing.push([trap.lightnessMax, a, b]);
    bottomRing.push([trap.lightnessMin, a, b]);
  }
  const topProjected = topRing.map(project), bottomProjected = bottomRing.map(project);
  /* silhouette: the leftmost and rightmost points of the top ring (its last point repeats the first) */
  let leftIndex = 0, rightIndex = 0;
  for (let i = 1; i < TRAP_RING_STEPS; i++) {
    if (topProjected[i].x < topProjected[leftIndex].x) leftIndex = i;
    if (topProjected[i].x > topProjected[rightIndex].x) rightIndex = i;
  }

  context.save();
  const bodyGradient = context.createLinearGradient(topProjected[leftIndex].x, 0, topProjected[rightIndex].x, 0);
  for (const [offset, color] of GLASS_BODY_GRADIENT) bodyGradient.addColorStop(offset, color);
  context.fillStyle = bodyGradient;
  context.beginPath();
  context.moveTo(topProjected[leftIndex].x, topProjected[leftIndex].y);
  context.lineTo(bottomProjected[leftIndex].x, bottomProjected[leftIndex].y);
  context.lineTo(bottomProjected[rightIndex].x, bottomProjected[rightIndex].y);
  context.lineTo(topProjected[rightIndex].x, topProjected[rightIndex].y);
  context.closePath();
  context.fill();

  context.fillStyle = theme.ink;
  context.globalAlpha = 0.045;
  fillPolygon3d(bottomRing);
  context.globalAlpha = 0.035;
  fillPolygon3d(topRing);

  context.strokeStyle = theme.ink;
  context.globalAlpha = 0.34;
  context.lineWidth = 1.1;
  for (const index of [leftIndex, rightIndex]) strokeSegment(topProjected[index], bottomProjected[index]);

  context.setLineDash([4, 3]);
  strokeDepthPolyline(topRing, 0.14, 0.56, 1.25);
  strokeDepthPolyline(bottomRing, 0.14, 0.52, 1.25);
  context.setLineDash([2, 3]);
  strokeDepthPolyline([[trap.lightnessMin, trap.a, trap.b], [trap.lightnessMax, trap.a, trap.b]], 0.22, 0.36, 1);
  context.restore();
}

/* Per color: a drop-line to the bottom cap with a footprint dot, and a chroma spoke from the spine. */
function drawDropLinesAndSpokes(colors, trap, accentIndex, theme) {
  context.save();
  for (const color of colors) {
    const [lightness, a, b] = color.position, isAccent = color.index === accentIndex;
    const point = project(color.position), floor = project([trap.lightnessMin, a, b]), spine = project([lightness, trap.a, trap.b]);

    context.strokeStyle = theme.ink;
    context.globalAlpha = 0.14;
    context.setLineDash([2, 3]);
    context.lineWidth = 1;
    strokeSegment(point, floor);

    context.fillStyle = color.hex;
    context.globalAlpha = 0.45;
    fillCircle(floor, 2.3);

    context.setLineDash([]);
    context.strokeStyle = isAccent ? color.hex : theme.ink;
    context.globalAlpha = isAccent ? 0.72 : 0.22;
    context.lineWidth = isAccent ? 1.8 : 1;
    strokeSegment(spine, point);
  }
  context.restore();
}

/* Smooth path from lightest to darkest, colored along its length, thicker near the camera. */
function drawPathCurve(lightToDarkPositions) {
  const samples = sampleSpline(lightToDarkPositions, PATH_SEGMENTS_PER_SPAN);
  context.save();
  context.lineCap = 'round';
  for (let k = 0; k < samples.length - 1; k++) {
    const from = samples[k], to = samples[k + 1], fromProjected = project(from), toProjected = project(to);
    const nearness = depthNearness((fromProjected.depth + toProjected.depth) * 0.5);
    context.strokeStyle = labToHex(from.map((value, axis) => (value + to[axis]) * 0.5));
    context.lineWidth = 1.4 + 2.2 * nearness;
    context.globalAlpha = 0.38 + 0.58 * nearness;
    strokeSegment(fromProjected, toProjected);
  }
  context.restore();
}

/* Dashed chords Ground <-> Ink and Ground <-> Accent, labeled with their contrast ratio. */
function drawContrastChords(colors, roles, theme) {
  const ground = colors[roles.groundIndex], groundProjected = project(ground.position);
  context.save();
  for (const [other, alpha] of [[colors[roles.inkIndex], 0.36], [colors[roles.accentIndex], 0.28]]) {
    const otherProjected = project(other.position);
    context.strokeStyle = theme.ink;
    context.globalAlpha = alpha;
    context.lineWidth = 0.9;
    context.setLineDash([3, 3]);
    strokeSegment(groundProjected, otherProjected);
    context.setLineDash([]);
    setTextStyle(theme, '500 9px', theme.muted, 0.88, 'center');
    context.fillText(`${contrastRatio(ground.hex, other.hex).toFixed(1)}:1`, (groundProjected.x + otherProjected.x) * 0.5, (groundProjected.y + otherProjected.y) * 0.5 - 6);
  }
  context.restore();
}

/* Depth-sorted color spheres with index numbers and role callouts. */
function drawPalettePoints(colors, roles, highlightedIndex, theme) {
  const roleNames = { [roles.groundIndex]: 'ground', [roles.inkIndex]: 'ink', [roles.accentIndex]: 'accent' };
  const backToFront = colors
    .map((color) => ({ color, projected: project(color.position), role: roleNames[color.index] ?? '' }))
    .sort((first, second) => first.projected.depth - second.projected.depth);

  for (const { color, projected, role } of backToFront) {
    const isHighlighted = color.index === highlightedIndex, isAccent = color.index === roles.accentIndex;
    const sphereRadius = (isHighlighted ? 11.5 : isAccent ? 10 : 8.5) * clamp(projected.perspective, 0.82, 1.2);
    context.save();

    context.fillStyle = isHighlighted ? theme.ink : theme.background;
    context.globalAlpha = isHighlighted ? 0.92 : 0.88;
    fillCircle(projected, sphereRadius + (isHighlighted ? 3 : 2));

    context.fillStyle = color.hex;
    context.globalAlpha = 1;
    fillCircle(projected, sphereRadius);
    const shading = context.createRadialGradient(
      projected.x - sphereRadius * 0.34, projected.y - sphereRadius * 0.36, sphereRadius * 0.08,
      projected.x, projected.y, sphereRadius
    );
    for (const [offset, shade] of SPHERE_SHADING_GRADIENT) shading.addColorStop(offset, shade);
    context.fillStyle = shading;
    context.fill();          /* same sphere path as the fillCircle above */
    context.lineWidth = 1.2;
    context.strokeStyle = theme.ink;
    context.globalAlpha = 0.55;
    context.stroke();

    setTextStyle(theme, `600 ${Math.round(sphereRadius * 0.95)}px`, readableTextColor(color.hex), 1, 'center');
    context.fillText(String(color.index + 1), projected.x, projected.y + 0.5);

    if (role || isHighlighted) {
      const leaderStart = projected.x + sphereRadius + 4, leaderEnd = leaderStart + 12;
      context.strokeStyle = theme.ink;
      context.globalAlpha = isHighlighted ? 0.65 : 0.32;
      context.lineWidth = 0.9;
      strokeSegment({ x: leaderStart, y: projected.y }, { x: leaderEnd, y: projected.y });
      setTextStyle(theme, '500 9.5px', theme.ink, isHighlighted ? 0.95 : 0.72, 'left');
      context.fillText((role || color.hex).toUpperCase(), leaderEnd + 4, projected.y + 0.5);
    }
    context.restore();
  }
}

/* ---------- public ---------- */
const redrawLast = () => { if (lastDrawArguments) drawSpace3d(...lastDrawArguments); };

export function initSpace3d() {
  canvas = requireElement('#space3d');
  infoElement = requireElement('#space3dInfo');
  context = canvas.getContext('2d');

  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    orbitDrag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, startYaw: yaw, startPitch: pitch };
    canvas.classList.add('dragging');
  });
  canvas.addEventListener('pointermove', (event) => {
    if (orbitDrag?.pointerId !== event.pointerId) return;
    yaw = orbitDrag.startYaw + (event.clientX - orbitDrag.startX) * YAW_PER_PIXEL;
    pitch = clamp(orbitDrag.startPitch + (event.clientY - orbitDrag.startY) * PITCH_PER_PIXEL, -PITCH_LIMIT, PITCH_LIMIT);
    redrawLast();
  });
  const endOrbit = (event) => {
    if (orbitDrag?.pointerId !== event.pointerId) return;
    orbitDrag = null;
    canvas.classList.remove('dragging');
  };
  canvas.addEventListener('pointerup', endOrbit);
  canvas.addEventListener('pointercancel', endOrbit);
  canvas.addEventListener('dblclick', () => {
    yaw = DEFAULT_YAW;
    pitch = DEFAULT_PITCH;
    redrawLast();
  });
  new ResizeObserver(redrawLast).observe(canvas);
}

export function drawSpace3d(state, palette, highlightedIndex) {
  lastDrawArguments = [state, palette, highlightedIndex];
  const rect = canvas.getBoundingClientRect();
  if (rect.width < MIN_DRAWABLE_SIZE || rect.height < MIN_DRAWABLE_SIZE) return;   /* not laid out yet; the ResizeObserver redraws */

  const pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  const canvasWidth = Math.round(rect.width * pixelRatio), canvasHeight = Math.round(rect.height * pixelRatio);
  if (canvas.width !== canvasWidth || canvas.height !== canvasHeight) { canvas.width = canvasWidth; canvas.height = canvasHeight; }
  viewWidth = rect.width;
  viewHeight = rect.height;

  const theme = readTheme(), { trap } = state, { colors } = palette;
  const roles = assignColorRoles(colors.map((color) => color.position));
  context.save();
  context.scale(pixelRatio, pixelRatio);
  context.clearRect(0, 0, viewWidth, viewHeight);
  drawGamutWireframe(theme);
  drawAxes(theme);
  drawTrapCylinder(trap, theme);
  drawDropLinesAndSpokes(colors, trap, roles.accentIndex, theme);
  drawPathCurve(roles.lightToDarkIndices.map((index) => colors[index].position));
  drawContrastChords(colors, roles, theme);
  drawPalettePoints(colors, roles, highlightedIndex, theme);
  context.restore();

  infoElement.textContent = `L ${trap.lightnessMin.toFixed(2)}–${trap.lightnessMax.toFixed(2)}  ·  R ${trap.radius.toFixed(2)}  ·  ${maxPairContrast(palette.hexes).toFixed(1)}:1`;
}
