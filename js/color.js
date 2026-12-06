/* Equilibrium Studio: color math (sRGB, OKLab, gamut, contrast) and a seeded random generator. */

export const clamp = (value, min, max) => (value < min ? min : value > max ? max : value);
export const lerp = (from, to, amount) => from + (to - from) * amount;

const srgbToLinear = (channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
export const linearToSrgb = (channel) => (channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055);

function hexToRgb(hex) {
  const digits = String(hex).replace('#', '');
  return [0, 2, 4].map((offset) => parseInt(digits.slice(offset, offset + 2), 16) / 255);
}
export function rgbToHex(rgb) {
  return '#' + rgb.map((channel) => Math.round(clamp(channel, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
}

function linearRgbToLab(red, green, blue) {
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
  ];
}
export function labToLinearRgb(lightness, a, b) {
  let l = lightness + 0.3963377774 * a + 0.2158037573 * b;
  let m = lightness - 0.1055613458 * a - 0.0638541728 * b;
  let s = lightness - 0.0894841775 * a - 1.2914855480 * b;
  l = l * l * l; m = m * m * m; s = s * s * s;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  ];
}
export function hexToLab(hex) {
  const [red, green, blue] = hexToRgb(hex).map(srgbToLinear);
  return linearRgbToLab(red, green, blue);
}
export function isLabInGamut(lab, tolerance = 1e-4) {
  return labToLinearRgb(...lab).every((channel) => channel >= -tolerance && channel <= 1 + tolerance);
}
/* Keep lightness and hue, reduce chroma until the color fits sRGB. */
export function clipToGamut(lab) {
  const lightness = clamp(lab[0], 0, 1), [, a, b] = lab;
  if (isLabInGamut([lightness, a, b])) return [lightness, a, b];
  const chroma = Math.hypot(a, b);
  if (chroma < 1e-9) return [lightness, 0, 0];
  const unitA = a / chroma, unitB = b / chroma;
  let fitsChroma = 0, failsChroma = chroma;
  for (let step = 0; step < 22; step++) {
    const middle = (fitsChroma + failsChroma) / 2;
    if (isLabInGamut([lightness, unitA * middle, unitB * middle])) fitsChroma = middle; else failsChroma = middle;
  }
  return [lightness, unitA * fitsChroma, unitB * fitsChroma];
}
export function labToHex(lab) {
  const [lightness, a, b] = clipToGamut(lab);
  return rgbToHex(labToLinearRgb(lightness, a, b).map(linearToSrgb));
}
export function labDistance(first, second) {
  const dL = first[0] - second[0], dA = first[1] - second[1], dB = first[2] - second[2];
  return Math.sqrt(dL * dL + dA * dA + dB * dB);
}

function relativeLuminance(hex) {
  const [red, green, blue] = hexToRgb(hex).map(srgbToLinear);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
export function contrastRatio(firstHex, secondHex) {
  const first = relativeLuminance(firstHex), second = relativeLuminance(secondHex);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}
/* The highest WCAG contrast ratio of any pair in the list. */
export function maxPairContrast(hexes) {
  let best = 1;
  hexes.forEach((first, i) => { for (const second of hexes.slice(i + 1)) best = Math.max(best, contrastRatio(first, second)); });
  return best;
}

export function createSeededRandom(seed) {
  const text = String(seed);
  let hash = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) { hash = Math.imul(hash ^ text.charCodeAt(i), 3432918353); hash = (hash << 13) | (hash >>> 19); }
  hash = Math.imul(hash ^ (hash >>> 16), 2246822507); hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
  let generatorState = (hash ^ (hash >>> 16)) >>> 0;
  return () => {
    generatorState = (generatorState + 0x6D2B79F5) | 0;
    let mixed = Math.imul(generatorState ^ (generatorState >>> 15), 1 | generatorState);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
const SEED_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export function createRandomSeed() {
  let seed = '';
  for (let i = 0; i < 4; i++) seed += SEED_ALPHABET[Math.floor(Math.random() * SEED_ALPHABET.length)];
  return seed;
}
