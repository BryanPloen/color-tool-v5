/* Equilibrium Studio: headless palette API for CDN / library consumption. */

import { clamp, createRandomSeed, contrastRatio, hexToLab, labToHex } from './color.js';
import {
  DEFAULT_TEMPERATURE,
  DEFAULT_SPECIMEN,
  MIN_COLOR_COUNT,
  MAX_COLOR_COUNT,
  createDefaultState,
  setTemperature,
  shuffleNewRegion,
  harmonyNameForSeed,
  assignColorRoles,
  readPalette
} from './model.js';

const VALID_SPECIMENS = new Set(['web', 'editorial', 'brand']);

/**
 * Generate an Equilibrium color palette.
 *
 * @param {object} [options]
 * @param {number} [options.count=5] - Number of colors (3..8).
 * @param {number} [options.temperature=0.55] - Contrast/chroma energy in 0..1 (0.2 calm, 0.55 mid, 0.9 wild).
 * @param {'web'|'editorial'|'brand'} [options.specimen='web'] - Role contrast target preset.
 * @param {string} [options.seed] - Deterministic seed; random if omitted.
 * @param {'array'|'string'|'detailed'} [options.format='array'] - Return hex array, comma-separated string, or full metadata.
 * @returns {string[]|string|object}
 */
export function generatePalette({
  count = 5,
  temperature = DEFAULT_TEMPERATURE,
  specimen = DEFAULT_SPECIMEN,
  seed,
  format = 'array'
} = {}) {
  const safeCount = Number.isFinite(Number(count))
    ? Math.round(clamp(Number(count), MIN_COLOR_COUNT, MAX_COLOR_COUNT))
    : 5;
  const safeTemperature = Number.isFinite(Number(temperature))
    ? clamp(Number(temperature), 0, 1)
    : DEFAULT_TEMPERATURE;
  if (!VALID_SPECIMENS.has(specimen)) {
    throw new Error(`generatePalette: specimen must be "web", "editorial", or "brand", got "${specimen}"`);
  }

  const resolvedSeed = seed !== undefined && seed !== null && String(seed).length > 0
    ? String(seed)
    : createRandomSeed();

  const baseState = createDefaultState(safeCount, resolvedSeed);
  setTemperature(baseState, safeTemperature);
  baseState.specimen = specimen;

  const solved = shuffleNewRegion(baseState, resolvedSeed);
  const { colors, hexes, minPairDistance } = readPalette(solved);

  if (format === 'string') return hexes.join(',');
  if (format === 'array') return hexes;
  if (format !== 'detailed') {
    throw new Error(`generatePalette: format must be "array", "string", or "detailed", got "${format}"`);
  }

  const roles = assignColorRoles(colors.map((color) => color.lab));
  return {
    seed: resolvedSeed,
    harmony: harmonyNameForSeed(resolvedSeed),
    hexes,
    minPairDistance,
    roles: {
      ground: hexes[roles.groundIndex],
      ink: hexes[roles.inkIndex],
      accent: hexes[roles.accentIndex],
      supporting: roles.supportingIndices.map((index) => hexes[index])
    },
    colors
  };
}

export { assignColorRoles, contrastRatio, hexToLab, labToHex };
