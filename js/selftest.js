/* Equilibrium Studio: the engine's self-test. Run it from the console with __studio.tests(). */

import { hexToLab, labToHex, rgbToHex, isLabInGamut, labDistance, contrastRatio, maxPairContrast, createSeededRandom } from './color.js';
import {
  normalizeTrap, cloneState, pointToLab, generateHarmonyPoints, shuffleWithinRing, shuffleNewRegion, setColorCount,
  movePointOnDisc, setPointLightness, setTrapRadius, setLightnessBandEdge, moveTrapCenter, togglePointLock, readPalette,
  refinePigment, buildContrastMatrix, setTemperature, SHUFFLE_BAND, WCAG_AA_CONTRAST, DEFAULT_TEMPERATURE, DEFAULT_SPECIMEN
} from './model.js';

const SEEDS = Array.from({ length: 40 }, (_, i) => `t${i}`);
const TEST_TRAPS = [
  { a: 0.02, b: -0.02, radius: 0.06, lightnessMin: 0.30, lightnessMax: 0.90 },
  { a: 0.03, b: 0.02, radius: 0.09, lightnessMin: 0.30, lightnessMax: 0.88 },
  { a: 0, b: 0.03, radius: 0.17, lightnessMin: 0.45, lightnessMax: 0.75 },
  { a: 0, b: 0, radius: 0.20, lightnessMin: 0.25, lightnessMax: 0.90 }
];
const createTestState = (count, seed, trap = TEST_TRAPS[1]) => ({
  seed, temperature: DEFAULT_TEMPERATURE, specimen: DEFAULT_SPECIMEN, trap: normalizeTrap(trap), points: generateHarmonyPoints(count, seed)
});
const paletteKey = (state) => readPalette(state).hexes.join();
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const spread = (values) => Math.max(...values) - Math.min(...values);
const ringDistance = (point) => Math.hypot(point.x, point.y);

const SELF_TESTS = [
  ['OKLab matches known values', () => {
    const white = hexToLab('#ffffff'), black = hexToLab('#000000'), red = hexToLab('#ff0000');
    const ok = Math.abs(white[0] - 1) < 1e-3 && Math.abs(white[1]) < 1e-3 && Math.abs(black[0]) < 1e-6 &&
      Math.abs(red[0] - 0.628) < 2e-3 && Math.abs(red[1] - 0.2249) < 2e-3 && Math.abs(red[2] - 0.1258) < 2e-3;
    return { ok, detail: `red is L ${red[0].toFixed(3)} a ${red[1].toFixed(3)} b ${red[2].toFixed(3)}` };
  }],
  ['hex to OKLab to hex is lossless', () => {
    const random = createSeededRandom('roundtrip');
    let mismatches = 0;
    for (let i = 0; i < 500; i++) { const hex = rgbToHex([random(), random(), random()]); if (labToHex(hexToLab(hex)) !== hex) mismatches++; }
    return { ok: mismatches === 0, detail: `500 random colors, ${mismatches} mismatches` };
  }],
  ['same seed, same palette. Different seeds differ', () => {
    const distinct = new Set();
    let repeatsDiffer = 0;
    for (const seed of SEEDS) {
      const first = paletteKey(createTestState(5, seed)), second = paletteKey(createTestState(5, seed));
      if (first !== second) repeatsDiffer++;
      distinct.add(first);
    }
    return { ok: repeatsDiffer === 0 && distinct.size === SEEDS.length, detail: `${repeatsDiffer} repeats differ, ${distinct.size} distinct of ${SEEDS.length}` };
  }],
  ['every layout point sits inside the trap', () => {
    let outside = 0;
    for (let count = 3; count <= 8; count++) {
      for (const seed of SEEDS) {
        for (const point of generateHarmonyPoints(count, seed)) if (ringDistance(point) > 1 + 1e-9 || Math.abs(point.z) > 1) outside++;
      }
    }
    return { ok: outside === 0, detail: `counts 3 to 8, 40 seeds, ${outside} outside` };
  }],
  ['every color is a real sRGB color', () => {
    const widestTrap = { a: 0, b: 0, radius: 0.3, lightnessMin: 0, lightnessMax: 1 };
    let outside = 0;
    for (const seed of SEEDS) for (const color of readPalette(createTestState(8, seed, widestTrap)).colors) if (!isLabInGamut(color.position, 1e-3)) outside++;
    return { ok: outside === 0, detail: `widest trap, 8 colors, 40 seeds, ${outside} outside the gamut` };
  }],
  ['harmony templates keep swatches distinct', () => {
    const distances = [];
    for (const count of [3, 5, 8]) for (const trap of TEST_TRAPS) for (const seed of SEEDS.slice(0, 20)) distances.push(readPalette(createTestState(count, seed, trap)).minPairDistance);
    const closest = Math.min(...distances);
    return { ok: closest > 0.035 && mean(distances) > 0.12, detail: `closest pair in 720 palettes: ${closest.toFixed(3)} (mean ${mean(distances).toFixed(3)})` };
  }],
  ['60-30-10 chroma hierarchy: accent out-chromas ground and ink', () => {
    let passing = 0;
    for (const seed of SEEDS) {
      const points = generateHarmonyPoints(5, seed);
      const strongestMidtone = Math.max(...points.slice(1, 4).map(ringDistance));
      if (strongestMidtone >= 0.90 && ringDistance(points[0]) <= 0.35 && ringDistance(points[4]) <= 0.35) passing++;
    }
    return { ok: passing === SEEDS.length, detail: `${passing} of ${SEEDS.length} palettes have quiet ground/ink and a rim hero accent` };
  }],
  ['shuffled palettes meet the WCAG AA contrast floor', () => {
    let lowest = Infinity, below = 0;
    for (const seed of SEEDS) {
      const best = maxPairContrast(readPalette(shuffleNewRegion(createTestState(5, 'x'), seed)).hexes);
      lowest = Math.min(lowest, best);
      if (best < WCAG_AA_CONTRAST) below++;
    }
    return { ok: below === 0, detail: `40 mood shuffles, lowest max contrast ${lowest.toFixed(2)}:1 (${below} below ${WCAG_AA_CONTRAST}:1)` };
  }],
  ['shuffleNewRegion explores varied moods (tint and chroma)', () => {
    const traps = SEEDS.map((seed) => shuffleNewRegion(createTestState(5, 'x'), seed).trap);
    const radiusSpread = spread(traps.map((trap) => trap.radius)), tintSpread = spread(traps.map((trap) => Math.hypot(trap.a, trap.b)));
    return { ok: radiusSpread > 0.08 && tintSpread > 0.04, detail: `radius spans ${radiusSpread.toFixed(3)}, tint spans ${tintSpread.toFixed(3)}` };
  }],
  ['resizing is smooth and reversible', () => {
    const state = createTestState(6, 'smooth', { a: 0.02, b: 0.01, radius: 0.10, lightnessMin: 0.3, lightnessMax: 0.9 }), base = readPalette(state);
    const nudged = setTrapRadius(cloneState(state), 0.11);
    const largestMove = Math.max(...readPalette(nudged).colors.map((color, i) => labDistance(color.lab, base.colors[i].lab)));
    const outAndBack = setTrapRadius(setTrapRadius(cloneState(state), 0.25), 0.10);
    return { ok: largestMove < 0.02 && paletteKey(outAndBack) === paletteKey(state), detail: `a 0.01 change in radius moved a color by at most ${largestMove.toFixed(4)}; out and back gives the same palette` };
  }],
  ['a dragged point lands where you drop it', () => {
    const state = createTestState(5, 'drag', { a: 0.02, b: 0.01, radius: 0.12, lightnessMin: 0.3, lightnessMax: 0.9 }), random = createSeededRandom('drop');
    let misses = 0;
    for (let k = 0; k < 40; k++) {
      const index = k % 5, lightness = pointToLab(state.trap, state.points[index])[0];
      const a = state.trap.a + (random() - 0.5) * 0.14, b = state.trap.b + (random() - 0.5) * 0.14;
      if (!isLabInGamut([lightness, a, b])) continue;
      movePointOnDisc(state, index, a, b);
      const landed = pointToLab(state.trap, state.points[index]);
      if (Math.abs(landed[1] - a) > 1e-6 || Math.abs(landed[2] - b) > 1e-6 || Math.abs(landed[0] - lightness) > 1e-9) misses++;
    }
    const farDrop = movePointOnDisc(cloneState(state), 0, 0.5, 0.5);
    const staysInRing = ringDistance(farDrop.points[0]) <= 1 + 1e-9;
    const barDrag = setPointLightness(cloneState(state), 1, 0.55), barLab = pointToLab(barDrag.trap, barDrag.points[1]);
    const barOk = Math.abs(barLab[0] - 0.55) < 1e-9 || isLabInGamut(barLab);
    return { ok: misses === 0 && staysInRing && barOk, detail: 'on-target drops exact, drops outside the ring stop at the ring, bar drags set lightness' };
  }],
  ['locked colors never move', () => {
    const state = togglePointLock(togglePointLock(createTestState(6, 'lock'), 1), 4);
    const { hexes } = readPalette(state), lockedHexes = [hexes[1], hexes[4]];
    const variants = [
      setTrapRadius(cloneState(state), 0.2),
      moveTrapCenter(cloneState(state), -0.1, 0.1),
      setLightnessBandEdge(cloneState(state), 'bottom', 0.5),
      shuffleWithinRing(state, 'zz'),
      shuffleNewRegion(state, 'yy')
    ];
    const moved = variants.filter((variant) => { const after = readPalette(variant).hexes; return after[1] !== lockedHexes[0] || after[4] !== lockedHexes[1]; }).length;
    return { ok: moved === 0, detail: `survive resize, move, band edit, Shuffle, New region (${moved} moved)` };
  }],
  ['Shuffle re-rolls the lightness range, not the ring', () => {
    const state = createTestState(5, 'band');
    const minimums = [], maximums = [], spans = [];
    let problems = 0, ringMoved = 0;
    for (const seed of SEEDS) {
      const first = shuffleWithinRing(state, seed), second = shuffleWithinRing(state, seed), { trap } = first;
      const span = trap.lightnessMax - trap.lightnessMin;
      minimums.push(trap.lightnessMin); maximums.push(trap.lightnessMax); spans.push(span);
      if (paletteKey(first) !== paletteKey(second)) problems++;
      if (trap.a !== state.trap.a || trap.b !== state.trap.b || trap.radius !== state.trap.radius) ringMoved++;
      if (trap.lightnessMin < SHUFFLE_BAND.lightnessMin - 1e-9 || trap.lightnessMax > SHUFFLE_BAND.lightnessMax + 1e-9 ||
        span < SHUFFLE_BAND.spanMin - 1e-9 || span > SHUFFLE_BAND.spanMax + 1e-9) problems++;
    }
    const minSpread = spread(minimums), maxSpread = spread(maximums), spanSpread = spread(spans);
    return {
      ok: problems === 0 && ringMoved === 0 && minSpread > 0.3 && maxSpread > 0.3 && spanSpread > 0.25,
      detail: `over 40 seeds the darkest tone ranges over ${minSpread.toFixed(2)}, the lightest over ${maxSpread.toFixed(2)}, the width over ${spanSpread.toFixed(2)}; same seed repeats; ring unchanged`
    };
  }],
  ['Shuffle reaches dark, light and mixed palettes', () => {
    const state = createTestState(5, 'kinds');
    let dark = 0, light = 0, mixed = 0;
    for (let k = 0; k < 200; k++) {
      const { trap } = shuffleWithinRing(state, `k${k}`), middle = (trap.lightnessMin + trap.lightnessMax) / 2;
      if (middle < 0.45) dark++; else if (middle > 0.65) light++; else mixed++;
    }
    return { ok: dark >= 20 && light >= 20 && mixed >= 20, detail: `of 200 shuffles: ${dark} dark, ${mixed} mixed, ${light} light` };
  }],
  ['shuffled palettes stay distinct and in-gamut at any lightness range', () => {
    const distances = [];
    let outOfGamut = 0;
    for (const count of [3, 5, 8]) {
      for (const seed of SEEDS) {
        const palette = readPalette(shuffleWithinRing(createTestState(count, 'x'), seed));
        distances.push(palette.minPairDistance);
        if (!palette.colors.every((color) => isLabInGamut(color.position, 1e-3))) outOfGamut++;
      }
    }
    const closest = Math.min(...distances);
    return { ok: closest > 0.03 && mean(distances) > 0.12 && outOfGamut === 0, detail: `closest pair in 120 shuffles: ${closest.toFixed(3)} (mean ${mean(distances).toFixed(3)})` };
  }],
  ['a shuffled lightness range always holds the locked colors', () => {
    let leftOutside = 0;
    SEEDS.forEach((seed, k) => {
      const state = togglePointLock(createTestState(5, `lk${k}`), k % 5);
      const lockedLightness = state.points[k % 5].lockedLab[0], { trap } = shuffleWithinRing(state, seed);
      if (trap.lightnessMin > lockedLightness - SHUFFLE_BAND.lockPadding + 1e-9 || trap.lightnessMax < lockedLightness + SHUFFLE_BAND.lockPadding - 1e-9) leftOutside++;
    });
    return { ok: leftOutside === 0, detail: `40 shuffles with one locked color, ${leftOutside} left it outside the range` };
  }],
  ['a locked color claims its neighborhood', () => {
    const state = createTestState(5, 'claim'), lockedHex = readPalette(state).colors[2].hex;
    togglePointLock(state, 2);
    const shuffled = readPalette(shuffleWithinRing(state, 'other'));
    const appearances = shuffled.hexes.filter((hex) => hex === lockedHex).length;
    return { ok: appearances === 1 && shuffled.minPairDistance > 0.05, detail: `locked color appears once, closest pair after shuffle ${shuffled.minPairDistance.toFixed(3)}` };
  }],
  ['count changes keep the other colors', () => {
    const state = createTestState(4, 'count'), grown = setColorCount(state, 7, 'c'), shrunk = setColorCount(createTestState(8, 'count'), 5, 'c');
    const grownHexes = readPalette(grown).hexes;
    const keepsFirstFour = grown.points.length === 7 && readPalette(state).hexes.every((hex, i) => grownHexes[i] === hex);
    const lockedShrink = setColorCount(togglePointLock(togglePointLock(createTestState(6, 'cl'), 0), 3), 3, 'c');
    const keepsLocks = lockedShrink.points.filter((point) => point.lockedLab).length === 2;
    return { ok: keepsFirstFour && shrunk.points.length === 5 && keepsLocks, detail: '4 to 7 keeps the first four; 8 to 5 and a locked 6 to 3 behave' };
  }],
  ['a saved state restores exactly', () => {
    const state = movePointOnDisc(togglePointLock(createTestState(7, 'save', TEST_TRAPS[2]), 2), 4, 0.05, 0.05);
    const restored = JSON.parse(JSON.stringify(state));
    return { ok: paletteKey(restored) === paletteKey(state), detail: '7 colors, one locked, one dragged' };
  }],
  ['contrast ratio math', () => {
    const blackOnWhite = contrastRatio('#000000', '#ffffff'), sameOnSame = contrastRatio('#7a3b9c', '#7a3b9c');
    return { ok: Math.abs(blackOnWhite - 21) < 1e-9 && Math.abs(sameOnSame - 1) < 1e-9, detail: `black on white ${blackOnWhite.toFixed(1)}, same on same ${sameOnSame.toFixed(1)}` };
  }],
  ['pairwise contrast matrix keeps Ground<->Ink and Ground<->Accent legible', () => {
    let groundInkFails = 0, groundAccentPasses = 0;
    for (const seed of SEEDS) {
      const state = shuffleNewRegion(createTestState(5, 'm'), seed), { hexes } = readPalette(state);
      const { groundIndex, inkIndex, accentIndex } = buildContrastMatrix(state);
      if (contrastRatio(hexes[groundIndex], hexes[inkIndex]) < WCAG_AA_CONTRAST) groundInkFails++;
      if (contrastRatio(hexes[groundIndex], hexes[accentIndex]) >= 2.2) groundAccentPasses++;
    }
    return { ok: groundInkFails === 0 && groundAccentPasses >= 34, detail: `40 shuffles: ${groundInkFails} Ground-Ink fails, ${groundAccentPasses}/40 Ground-Accent >= 2.2:1` };
  }],
  ['temperature scales chroma radius from Calm to Wild', () => {
    const meanRadius = (temperature) => mean(SEEDS.slice(0, 25).map((seed) => shuffleNewRegion(setTemperature(createTestState(5, 't'), temperature), seed).trap.radius));
    const calm = meanRadius(0.2), wild = meanRadius(0.9);
    return { ok: wild > calm * 1.6, detail: `mean radius Calm ${calm.toFixed(3)} vs Wild ${wild.toFixed(3)}` };
  }],
  ['pigment bias rescues muddy dark yellow-green', () => {
    const muddy = [0.34, -0.01, 0.08]; /* dark yellow-green around h=97 deg */
    const refined = refinePigment(muddy);
    const hueBefore = Math.atan2(muddy[2], muddy[1]) * 180 / Math.PI, hueAfter = Math.atan2(refined[2], refined[1]) * 180 / Math.PI;
    const chromaBefore = Math.hypot(muddy[1], muddy[2]), chromaAfter = Math.hypot(refined[1], refined[2]);
    return { ok: hueAfter < hueBefore - 5 && chromaAfter < chromaBefore, detail: `hue shifted ${hueBefore.toFixed(1)} -> ${hueAfter.toFixed(1)} deg, chroma ${chromaBefore.toFixed(3)} -> ${chromaAfter.toFixed(3)}` };
  }]
];

/* Runs every test; a test that throws is reported as failed with the error message. */
export function runSelfTests() {
  return SELF_TESTS.map(([name, runTest]) => {
    try {
      const { ok, detail = '' } = runTest();
      return { name, ok, detail };
    } catch (error) {
      console.error(`Self-test "${name}" threw: `, error);
      return { name, ok: false, detail: `threw: ${error.message}` };
    }
  });
}
