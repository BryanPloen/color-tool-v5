/* Equilibrium Studio: model.
   A palette is a few points held inside a trap, a cylinder in OKLab (a disc of hue and
   chroma, times a bar of lightness). Each point is stored in trap coordinates, so resizing
   the trap scales the palette with it. A locked point is stored as an absolute color and
   ignores the trap. Layout uses art-directed harmony templates, non-linear value curves,
   lightness-driven hue shifting, and a WCAG contrast floor.

   State shape:
   { seed, temperature, specimen,
     trap: { a, b, radius, lightnessMin, lightnessMax },
     points: [{ x, y, z, lockedLab }] }   x, y in the ring (unit disc), z in -1..1 along the band */

import { clamp, lerp, createSeededRandom, hexToLab, labToHex, clipToGamut, labDistance, contrastRatio } from './color.js';

/* ---------- constants ---------- */
export const EDITOR_AB_HALF_WIDTH = 0.34;   /* half-width of the a-b plane the editor shows */
const TRAP_LIMITS = { radiusMin: 0.02, radiusMax: 0.30, lightnessSpanMin: 0.08, centerMax: 0.30 };
export const SHUFFLE_BAND = { lightnessMin: 0.12, lightnessMax: 0.98, spanMin: 0.40, spanMax: 0.84, lockPadding: 0.03 };
export const WCAG_AA_CONTRAST = 4.5;
export const DEFAULT_TEMPERATURE = 0.55;
export const DEFAULT_SPECIMEN = 'web';
export const MIN_COLOR_COUNT = 3;
export const MAX_COLOR_COUNT = 8;
const HARMONY_NAMES = ['Analogous + Accent', 'Mono + Pop', 'Duotone', 'Triadic'];
const TAU = Math.PI * 2, DEGREE = Math.PI / 180;

/* Minimum contrast between touching roles, per specimen layout (Huemint-style layout graph). */
const SPECIMEN_CONTRAST_TARGETS = {
  web: { groundInk: 7.2, groundAccent: 3.4, inkAccent: 2.0 },
  editorial: { groundInk: 6.0, groundAccent: 2.8, inkAccent: 2.0 },
  brand: { groundInk: 6.6, groundAccent: 3.8, inkAccent: 2.6 }
};

const harmonyIndexForSeed = (seed) => Math.floor(createSeededRandom(`${seed}:meta`)() * HARMONY_NAMES.length);
export const harmonyNameForSeed = (seed) => HARMONY_NAMES[harmonyIndexForSeed(seed)];

/* ---------- the trap ---------- */
export function normalizeTrap(trap) {
  const { radiusMin, radiusMax, lightnessSpanMin, centerMax } = TRAP_LIMITS;
  const lightnessMin = clamp(trap.lightnessMin, 0, 1 - lightnessSpanMin);
  const lightnessMax = clamp(trap.lightnessMax, lightnessMin + lightnessSpanMin, 1);
  return {
    a: clamp(trap.a, -centerMax, centerMax),
    b: clamp(trap.b, -centerMax, centerMax),
    radius: clamp(trap.radius, radiusMin, radiusMax),
    lightnessMin,
    lightnessMax
  };
}
export const cloneState = (state) => structuredClone(state);

const trapLightness = (trap, z) => trap.lightnessMin + (z + 1) / 2 * (trap.lightnessMax - trap.lightnessMin);
const lightnessToZ = (trap, lightness) => (lightness - trap.lightnessMin) / (trap.lightnessMax - trap.lightnessMin) * 2 - 1;
/* round-trip through hex, so a locked color is exactly a color the user can copy */
const quantizeLab = (lab) => hexToLab(labToHex(lab));

/* in-gamut color of a point */
export function pointToLab(trap, point) {
  if (point.lockedLab) return point.lockedLab.slice();
  return clipToGamut([trapLightness(trap, point.z), trap.a + point.x * trap.radius, trap.b + point.y * trap.radius]);
}
function labToTrapCoords(trap, lab) {
  return { x: (lab[1] - trap.a) / trap.radius, y: (lab[2] - trap.b) / trap.radius, z: lightnessToZ(trap, lab[0]) };
}

/* ---------- roles: lightest is ground, darkest is ink, most chromatic midtone is accent ---------- */
export function assignColorRoles(labs) {
  if (labs.length < MIN_COLOR_COUNT) throw new Error(`assignColorRoles: needs at least ${MIN_COLOR_COUNT} colors, got ${labs.length}`);
  const lightToDark = labs
    .map((lab, index) => ({ index, lightness: lab[0], chroma: Math.hypot(lab[1], lab[2]) }))
    .sort((first, second) => second.lightness - first.lightness);
  const midtones = lightToDark.slice(1, -1);
  const accent = midtones.reduce((best, candidate) => (candidate.chroma > best.chroma ? candidate : best));
  return {
    groundIndex: lightToDark[0].index,
    inkIndex: lightToDark.at(-1).index,
    accentIndex: accent.index,
    lightToDarkIndices: lightToDark.map((color) => color.index),
    supportingIndices: midtones.filter((color) => color !== accent).map((color) => color.index)  /* light to dark */
  };
}

/* ---------- pigment taste bias (avoids muddy dark yellow-green & harsh digital cyan) ---------- */
export function refinePigment(lab) {
  const lightness = lab[0], chroma = Math.hypot(lab[1], lab[2]);
  let [, a, b] = lab;
  if (chroma < 1e-4) return lab;
  let hueDegrees = Math.atan2(b, a) * 180 / Math.PI;
  if (hueDegrees < 0) hueDegrees += 360;

  if (lightness < 0.50 && hueDegrees > 78 && hueDegrees < 132 && chroma > 0.025) {
    /* 1. Muddy dark yellow-green zone: nudge warmer toward umber or deeper toward forest */
    const depth = (0.50 - lightness) / 0.38;
    const hueShift = hueDegrees < 110 ? -22 * depth : 16 * depth;
    const newHue = (hueDegrees + hueShift) * DEGREE;
    const newChroma = chroma * (1 - 0.16 * depth);
    a = newChroma * Math.cos(newHue);
    b = newChroma * Math.sin(newHue);
  } else if (hueDegrees > 185 && hueDegrees < 215 && chroma > 0.09) {
    /* 2. Harsh electric digital cyan: cool gently toward editorial teal/cerulean */
    const excess = clamp((chroma - 0.09) / 0.10, 0, 1);
    const newHue = (hueDegrees + 12 * excess) * DEGREE;
    const newChroma = chroma * (1 - 0.14 * excess);
    a = newChroma * Math.cos(newHue);
    b = newChroma * Math.sin(newHue);
  }
  return clipToGamut([lightness, a, b]);
}

/* ---------- layout: role-based harmony templates, non-linear lightness curves & hue shifting ----------
   Index 0 is the lightest (ground), index count-1 is the darkest (ink).
   Ground and ink stay quiet near the trap center; midtones carry the harmony; one hero accent
   sits near the rim for 60-30-10 chroma hierarchy. Hue shifts gently across lightness. */
function lightnessCurve(progress, curveKind, count, temperature) {
  /* progress goes 0 (lightest) -> 1 (darkest); returns z in [0.96, -0.96].
     Higher temperature produces more dramatic value grouping. */
  let curved = progress;
  const exponentBase = count > 6 ? 1.18 : 1.30;
  const exponent = lerp(1.08, exponentBase + 0.18, temperature);
  if (curveKind === 1) curved = progress ** exponent;                         /* high-key: airy lights, anchored dark */
  else if (curveKind === 2) curved = 1 - (1 - progress) ** exponent;          /* low-key: moody darks, crisp light */
  else if (curveKind === 3) curved = lerp(progress, progress * progress * (3 - 2 * progress), lerp(0.25, 0.75, temperature)); /* high-contrast */
  return lerp(0.96, -0.96, curved);
}

export function generateHarmonyPoints(count, seed, temperature = DEFAULT_TEMPERATURE) {
  temperature = clamp(temperature, 0, 1);
  const random = createSeededRandom(seed);
  const harmonyIndex = harmonyIndexForSeed(seed);
  const curveKind = Math.floor(random() * 4);
  const phase = random() * TAU;
  const direction = random() < 0.5 ? 1 : -1;
  const hueShiftDirection = random() < 0.5 ? 1 : -1;
  const hueShiftAmount = lerp(10, 28, temperature) * DEGREE + random() * 6 * DEGREE; /* light-to-shadow temperature curve */

  /* pick which midtone slot is the hero accent (never ground=0 or ink=count-1 when count >= 3) */
  const midtoneCount = Math.max(1, count - 2);
  const accentSlot = count <= 2 ? count - 1 : 1 + Math.floor(random() * midtoneCount);
  const accentOffset = (lerp(130, 165, temperature) + random() * lerp(35, 70, temperature)) * DEGREE * direction;
  const spreadScale = lerp(0.72, 1.25, temperature);

  const points = [];
  for (let i = 0; i < count; i++) {
    const z = lightnessCurve(count === 1 ? 0.5 : i / (count - 1), curveKind, count, temperature);
    const isGround = i === 0;
    const isInk = i === count - 1;
    const isAccent = i === accentSlot;
    const parity = i % 2 === 0 ? 1 : -1;

    /* base angle & chroma radius by template and role */
    let angle = phase;
    let ringRadius = 0.55;

    if (harmonyIndex === 0) {
      /* Analogous + Accent */
      if (isAccent) {
        angle = phase + accentOffset;
        ringRadius = 0.92 + random() * 0.08;
      } else if (isGround || isInk) {
        angle = phase + (isGround ? 1 : -1) * (10 + random() * 14) * spreadScale * DEGREE * direction;
        ringRadius = lerp(0.10, 0.20, temperature) + random() * 0.12;
      } else {
        const midtoneFraction = (i - 0.5) / midtoneCount - 0.5;
        angle = phase + midtoneFraction * (46 + random() * 22) * spreadScale * DEGREE * direction;
        ringRadius = 0.52 + parity * 0.14 + (random() - 0.5) * 0.10;
      }
    } else if (harmonyIndex === 1) {
      /* Mono + Pop */
      if (isAccent) {
        angle = phase + (125 + random() * 90) * DEGREE * direction;
        ringRadius = 0.94 + random() * 0.06;
      } else if (isGround || isInk) {
        angle = phase + (random() - 0.5) * 14 * spreadScale * DEGREE;
        ringRadius = lerp(0.09, 0.18, temperature) + random() * 0.11;
      } else {
        angle = phase + parity * (8 + random() * 10) * spreadScale * DEGREE;
        ringRadius = 0.46 + parity * 0.18 + (random() - 0.5) * 0.08;
      }
    } else if (harmonyIndex === 2) {
      /* Duotone: warm/cool split across light & dark halves */
      const splitAngle = (150 + random() * 45) * DEGREE * direction;
      const isInSecondHalf = i >= Math.ceil(count / 2);
      angle = phase + (isInSecondHalf ? splitAngle : 0) + parity * (8 + random() * 12) * spreadScale * DEGREE;
      if (isAccent) ringRadius = 0.92 + random() * 0.08;
      else if (isGround || isInk) ringRadius = lerp(0.12, 0.22, temperature) + random() * 0.12;
      else ringRadius = 0.62 + parity * 0.14 + (random() - 0.5) * 0.10;
    } else {
      /* Triadic Editorial */
      const triadStep = (110 + random() * 22) * DEGREE * direction;
      if (isAccent) {
        angle = phase + triadStep;
        ringRadius = 0.92 + random() * 0.08;
      } else if (isGround || isInk) {
        angle = phase + (isInk ? -triadStep : 0) * 0.5 + (random() - 0.5) * 16 * spreadScale * DEGREE;
        ringRadius = lerp(0.11, 0.20, temperature) + random() * 0.12;
      } else {
        const branch = i % 2 === 0 ? -triadStep : 0;
        angle = phase + branch + (random() - 0.5) * 24 * spreadScale * DEGREE;
        ringRadius = 0.56 + parity * 0.14 + (random() - 0.5) * 0.10;
      }
    }

    /* apply lightness-driven hue shift (highlights vs shadows) */
    angle += z * hueShiftDirection * hueShiftAmount;
    ringRadius = clamp(ringRadius, 0.08, 1);
    points.push({ x: ringRadius * Math.cos(angle), y: ringRadius * Math.sin(angle), z, lockedLab: null });
  }
  return points;
}

export function createDefaultState(count, seed) {
  const trap = normalizeTrap({ a: 0.025, b: 0.02, radius: 0.12, lightnessMin: 0.24, lightnessMax: 0.92 });
  const state = { seed: String(seed), temperature: DEFAULT_TEMPERATURE, specimen: DEFAULT_SPECIMEN, trap, points: generateHarmonyPoints(count, seed) };
  return solveContrastMatrix(layoutPoints(state, seed));
}

/* New points for every unlocked slot; each locked color claims the nearest slot. Applies pigment refinement. */
function layoutPoints(state, seed) {
  const next = cloneState(state), { trap } = next;
  const freeIndices = [], lockedLabs = [];
  next.points.forEach((point, index) => { if (point.lockedLab) lockedLabs.push(point.lockedLab); else freeIndices.push(index); });
  const candidates = generateHarmonyPoints(next.points.length, seed, next.temperature);
  for (const lockedLab of lockedLabs) {
    let nearestIndex = 0, nearestDistance = Infinity;
    candidates.forEach((candidate, index) => {
      const distance = labDistance(pointToLab(trap, candidate), lockedLab);
      if (distance < nearestDistance) { nearestDistance = distance; nearestIndex = index; }
    });
    candidates.splice(nearestIndex, 1);
  }
  freeIndices.forEach((pointIndex, k) => {
    const coords = labToTrapCoords(trap, refinePigment(pointToLab(trap, candidates[k])));
    const ringDistance = Math.hypot(coords.x, coords.y);
    if (ringDistance > 1) { coords.x /= ringDistance; coords.y /= ringDistance; }
    next.points[pointIndex] = { x: coords.x, y: coords.y, z: clamp(coords.z, -1, 1), lockedLab: null };
  });
  next.seed = String(seed);
  return next;
}

/* A new lightness range: how dark and how light the palette gets, and how wide it is.
   The range is stretched to hold every locked color. */
function rollLightnessBand(seed, lockedLightnesses) {
  const random = createSeededRandom(`${seed}:band`), mode = random();
  const { lightnessMin: bandBottom, lightnessMax: bandTop, spanMin, spanMax, lockPadding } = SHUFFLE_BAND;
  let span, lightnessMin, lightnessMax;
  if (mode < 0.25) {
    /* dark-leaning / nocturnal */
    span = spanMin + random() * 0.22;
    lightnessMin = bandBottom + random() * 0.08;
    lightnessMax = lightnessMin + span;
  } else if (mode < 0.50) {
    /* light-leaning / airy */
    span = spanMin + random() * 0.22;
    lightnessMax = bandTop - random() * 0.06;
    lightnessMin = lightnessMax - span;
  } else {
    /* full-range editorial */
    span = spanMin + random() * (spanMax - spanMin);
    lightnessMin = bandBottom + random() * (bandTop - bandBottom - span);
    lightnessMax = lightnessMin + span;
  }
  for (const lightness of lockedLightnesses) {
    lightnessMin = Math.min(lightnessMin, lightness - lockPadding);
    lightnessMax = Math.max(lightnessMax, lightness + lockPadding);
  }
  return { lightnessMin, lightnessMax };
}

/* Huemint-inspired role contrast adjacency matrix: target minimum WCAG contrast ratios
   for pairs of roles that touch (Ground<->Ink, Ground<->Accent, Ink<->Accent, neighbors in lightness). */
export function buildContrastMatrix(state) {
  const count = state.points.length;
  const targets = SPECIMEN_CONTRAST_TARGETS[state.specimen];
  if (!targets) throw new Error(`buildContrastMatrix: unknown specimen "${state.specimen}"`);
  const roles = assignColorRoles(state.points.map((point) => pointToLab(state.trap, point)));
  const { groundIndex, inkIndex, accentIndex, lightToDarkIndices } = roles;

  const matrix = Array.from({ length: count }, () => new Array(count).fill(0));
  const requirePairContrast = (first, second, ratio) => {
    if (first === second) return;
    matrix[first][second] = Math.max(matrix[first][second], ratio);
    matrix[second][first] = Math.max(matrix[second][first], ratio);
  };
  requirePairContrast(groundIndex, inkIndex, lerp(targets.groundInk, Math.max(4.8, targets.groundInk - 1.8), state.temperature));
  requirePairContrast(groundIndex, accentIndex, lerp(targets.groundAccent, Math.max(2.4, targets.groundAccent - 0.8), state.temperature));
  requirePairContrast(inkIndex, accentIndex, targets.inkAccent);
  for (let k = 0; k < count - 1; k++) requirePairContrast(lightToDarkIndices[k], lightToDarkIndices[k + 1], 1.32);

  return { matrix, groundIndex, inkIndex, accentIndex };
}

/* Solve the pairwise contrast matrix by nudging unlocked points' lightness (and widening
   the lightness band only if needed to meet the Ground<->Ink legibility target). */
function solveContrastMatrix(state) {
  const next = cloneState(state);
  if (next.points.every((point) => point.lockedLab)) return next;
  const { matrix, groundIndex, inkIndex } = buildContrastMatrix(next), count = next.points.length;

  /* Step 1: ensure the band can support the Ground <-> Ink minimum contrast */
  const bandMiddle = (next.trap.lightnessMin + next.trap.lightnessMax) / 2;
  const widenDown = bandMiddle < 0.50 ? 0.05 : 0.025;
  const widenUp = bandMiddle > 0.60 ? 0.05 : 0.025;
  const groundInkTarget = Math.max(WCAG_AA_CONTRAST, matrix[groundIndex][inkIndex]);
  for (let step = 0; step < 14; step++) {
    const groundHex = labToHex(pointToLab(next.trap, next.points[groundIndex]));
    const inkHex = labToHex(pointToLab(next.trap, next.points[inkIndex]));
    if (contrastRatio(groundHex, inkHex) >= groundInkTarget) break;
    next.trap = normalizeTrap({
      ...next.trap,
      lightnessMin: Math.max(SHUFFLE_BAND.lightnessMin, next.trap.lightnessMin - widenDown),
      lightnessMax: Math.min(SHUFFLE_BAND.lightnessMax, next.trap.lightnessMax + widenUp)
    });
  }

  /* Step 2: pairwise lightness relaxation against the matrix + minimum perceptual separation */
  for (let iteration = 0; iteration < 18; iteration++) {
    let hasMoved = false;
    const labs = next.points.map((point) => pointToLab(next.trap, point));
    const hexes = labs.map(labToHex);
    for (let first = 0; first < count; first++) {
      for (let second = first + 1; second < count; second++) {
        const requiredRatio = matrix[first][second];
        const currentRatio = contrastRatio(hexes[first], hexes[second]);
        const needsContrast = requiredRatio > 0 && currentRatio < requiredRatio;
        const isTooClose = labDistance(labs[first], labs[second]) < 0.048;
        if (!needsContrast && !isTooClose) continue;
        const isFirstLighter = labs[first][0] >= labs[second][0];
        const push = needsContrast ? clamp((requiredRatio - currentRatio) / requiredRatio * 0.14, 0.015, 0.09) : 0.03;
        if (!next.points[first].lockedLab) {
          next.points[first].z = clamp(next.points[first].z + (isFirstLighter ? push : -push), -1, 1);
          hasMoved = true;
        }
        if (!next.points[second].lockedLab) {
          next.points[second].z = clamp(next.points[second].z + (isFirstLighter ? -push : push), -1, 1);
          hasMoved = true;
        }
      }
    }
    if (!hasMoved) break;
  }
  return next;
}

/* ---------- whole-palette operations (these return a new state) ---------- */
export function setTemperature(state, temperature) {
  state.temperature = clamp(temperature, 0, 1);
  return state;
}
/* Shuffle: a new lightness range, then a new harmony inside it. The ring (hue and chroma) stays as the user set it. */
export function shuffleWithinRing(state, seed) {
  const next = cloneState(state);
  const band = rollLightnessBand(seed, next.points.filter((point) => point.lockedLab).map((point) => point.lockedLab[0]));
  next.trap = normalizeTrap({ ...next.trap, ...band });
  return solveContrastMatrix(layoutPoints(next, seed));
}
/* Shuffle to a new region: a new ring (tint and chroma) and lightness range, scaled by temperature. */
export function shuffleNewRegion(state, seed) {
  const random = createSeededRandom(`${seed}:region`), next = cloneState(state);
  const temperature = clamp(next.temperature, 0, 1);
  const lockedLabs = next.points.filter((point) => point.lockedLab).map((point) => point.lockedLab);
  const band = rollLightnessBand(seed, lockedLabs.map((lab) => lab[0]));
  const hue = random() * TAU;
  /* Temperature scales trap tint distance and chroma radius */
  const tintDistanceMax = lerp(0.025, 0.095, temperature);
  const tintDistance = random() * tintDistanceMax;
  const radiusMin = lerp(0.05, 0.12, temperature);
  const radiusMax = lerp(0.115, 0.24, temperature);
  const radius = radiusMin + random() * (radiusMax - radiusMin);
  let a = tintDistance * Math.cos(hue), b = tintDistance * Math.sin(hue);
  /* If colors are locked, anchor the new mood near their average tint */
  if (lockedLabs.length) {
    const averageA = lockedLabs.reduce((sum, lab) => sum + lab[1], 0) / lockedLabs.length;
    const averageB = lockedLabs.reduce((sum, lab) => sum + lab[2], 0) / lockedLabs.length;
    a = lerp(averageA, a, lerp(0.30, 0.60, temperature));
    b = lerp(averageB, b, lerp(0.30, 0.60, temperature));
  }
  next.trap = normalizeTrap({ a, b, radius, ...band });
  return solveContrastMatrix(layoutPoints(next, seed));
}
/* Add the candidate farthest from every existing color, or remove the unlocked color with the closest neighbor. */
export function setColorCount(state, count, seed) {
  const next = cloneState(state), { trap } = next;
  while (next.points.length < count) {
    const labs = next.points.map((point) => pointToLab(trap, point));
    let farthestCandidate = null, farthestDistance = -1;
    for (const candidate of generateHarmonyPoints(32, `${seed}:grow${next.points.length}`)) {
      const candidateLab = pointToLab(trap, candidate);
      const distance = Math.min(...labs.map((lab) => labDistance(candidateLab, lab)));
      if (distance > farthestDistance) { farthestDistance = distance; farthestCandidate = candidate; }
    }
    next.points.push(farthestCandidate);
  }
  while (next.points.length > count) {
    const labs = next.points.map((point) => pointToLab(trap, point));
    let removeIndex = -1, removeDistance = Infinity;
    labs.forEach((lab, i) => {
      if (next.points[i].lockedLab) return;
      let nearest = Infinity;
      labs.forEach((other, j) => { if (j !== i) nearest = Math.min(nearest, labDistance(lab, other)); });
      if (nearest <= removeDistance) { removeDistance = nearest; removeIndex = i; }
    });
    if (removeIndex < 0) break;
    next.points.splice(removeIndex, 1);
  }
  return next;
}

/* ---------- direct edits (these mutate the state they are given) ---------- */
export function movePointOnDisc(state, index, a, b) {
  const point = state.points[index], { trap } = state;
  if (point.lockedLab) {
    point.lockedLab = quantizeLab([point.lockedLab[0], clamp(a, -EDITOR_AB_HALF_WIDTH, EDITOR_AB_HALF_WIDTH), clamp(b, -EDITOR_AB_HALF_WIDTH, EDITOR_AB_HALF_WIDTH)]);
    return state;
  }
  let x = (a - trap.a) / trap.radius, y = (b - trap.b) / trap.radius;
  const ringDistance = Math.hypot(x, y);
  if (ringDistance > 1) { x /= ringDistance; y /= ringDistance; }
  const lab = clipToGamut([trapLightness(trap, point.z), trap.a + x * trap.radius, trap.b + y * trap.radius]);
  point.x = (lab[1] - trap.a) / trap.radius;
  point.y = (lab[2] - trap.b) / trap.radius;
  return state;
}
export function setPointLightness(state, index, lightness) {
  const point = state.points[index], { trap } = state;
  if (point.lockedLab) {
    point.lockedLab = quantizeLab([clamp(lightness, 0, 1), point.lockedLab[1], point.lockedLab[2]]);
    return state;
  }
  point.z = lightnessToZ(trap, clamp(lightness, trap.lightnessMin, trap.lightnessMax));
  return state;
}
export function setTrapRadius(state, radius) {
  state.trap = normalizeTrap({ ...state.trap, radius });
  return state;
}
/* Move the top or bottom edge of the lightness band; the other edge stays. */
export function setLightnessBandEdge(state, edge, lightness) {
  const { trap } = state, span = TRAP_LIMITS.lightnessSpanMin;
  if (edge === 'top') state.trap = normalizeTrap({ ...trap, lightnessMax: clamp(lightness, trap.lightnessMin + span, 1) });
  else if (edge === 'bottom') state.trap = normalizeTrap({ ...trap, lightnessMin: clamp(lightness, 0, trap.lightnessMax - span) });
  else throw new Error(`setLightnessBandEdge: edge must be "top" or "bottom", got "${edge}"`);
  return state;
}
export function shiftLightnessBand(state, lightnessDelta) {
  const { trap } = state, span = trap.lightnessMax - trap.lightnessMin;
  const lightnessMin = clamp(trap.lightnessMin + lightnessDelta, 0, 1 - span);
  state.trap = normalizeTrap({ ...trap, lightnessMin, lightnessMax: lightnessMin + span });
  return state;
}
export function moveTrapCenter(state, a, b) {
  state.trap = normalizeTrap({ ...state.trap, a, b });
  return state;
}
export function togglePointLock(state, index) {
  const point = state.points[index], { trap } = state;
  if (point.lockedLab) {
    Object.assign(point, labToTrapCoords(trap, point.lockedLab), { lockedLab: null });
  } else {
    point.lockedLab = quantizeLab(pointToLab(trap, point));
  }
  return state;
}

/* ---------- reading a palette out of a state ---------- */
export function readPalette(state) {
  const colors = state.points.map((point, index) => {
    const position = pointToLab(state.trap, point), hex = labToHex(position);
    return { index, hex, lab: hexToLab(hex), position, isLocked: Boolean(point.lockedLab) };
  });
  let minPairDistance = Infinity;
  colors.forEach((color, i) => {
    for (const other of colors.slice(i + 1)) minPairDistance = Math.min(minPairDistance, labDistance(color.lab, other.lab));
  });
  return { colors, hexes: colors.map((color) => color.hex), minPairDistance };
}
