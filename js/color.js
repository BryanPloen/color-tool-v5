/* Equilibrium Studio: color math (sRGB, OKLab, gamut, contrast) and a seeded random generator. */

export function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function frac(x) { return x - Math.floor(x); }
export function srgbToLinear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
export function linearToSrgb(c) { return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; }
export function hexToRgb(hex) {
  var h = String(hex).replace('#', '');
  return [0, 2, 4].map(function (i) { return parseInt(h.slice(i, i + 2), 16) / 255; });
}
export function rgbToHex(rgb) {
  return '#' + rgb.map(function (v) { return Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0'); }).join('');
}
export function isHex(s) { return /^#?[0-9a-f]{6}$/i.test(String(s).trim()); }
export function linToLab(r, g, b) {
  var l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  var m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  var s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
  ];
}
export function labToLin(L, a, b) {
  var l = L + 0.3963377774 * a + 0.2158037573 * b;
  var m = L - 0.1055613458 * a - 0.0638541728 * b;
  var s = L - 0.0894841775 * a - 1.2914855480 * b;
  l = l * l * l; m = m * m * m; s = s * s * s;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  ];
}
export function hexToLab(hex) { var c = hexToRgb(hex).map(srgbToLinear); return linToLab(c[0], c[1], c[2]); }
export function labInGamut(lab, eps) {
  eps = eps === undefined ? 1e-4 : eps;
  var c = labToLin(lab[0], lab[1], lab[2]);
  return c[0] >= -eps && c[0] <= 1 + eps && c[1] >= -eps && c[1] <= 1 + eps && c[2] >= -eps && c[2] <= 1 + eps;
}
/* Keep lightness and hue, reduce chroma until the color fits sRGB. */
export function clipToGamut(lab) {
  var L = clamp(lab[0], 0, 1), a = lab[1], b = lab[2];
  if (labInGamut([L, a, b])) return [L, a, b];
  var C = Math.hypot(a, b);
  if (C < 1e-9) return [L, 0, 0];
  var ca = a / C, cb = b / C, lo = 0, hi = C;
  for (var i = 0; i < 22; i++) {
    var mid = (lo + hi) / 2;
    if (labInGamut([L, ca * mid, cb * mid])) lo = mid; else hi = mid;
  }
  return [L, ca * lo, cb * lo];
}
export function labToHex(lab) {
  var g = clipToGamut(lab), c = labToLin(g[0], g[1], g[2]);
  return rgbToHex(c.map(linearToSrgb));
}
export function dist(p, q) {
  var x = p[0] - q[0], y = p[1] - q[1], z = p[2] - q[2];
  return Math.sqrt(x * x + y * y + z * z);
}
export function lchOf(lab) {
  var h = Math.atan2(lab[2], lab[1]) * 180 / Math.PI;
  return { L: lab[0], C: Math.hypot(lab[1], lab[2]), h: h < 0 ? h + 360 : h };
}
export function relLuminance(hex) { var c = hexToRgb(hex).map(srgbToLinear); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
export function contrastRatio(h1, h2) {
  var a = relLuminance(h1), b = relLuminance(h2);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
export function makeRng(seed) {
  var str = String(seed), h = 1779033703 ^ str.length;
  for (var i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
  var a = (h ^ (h >>> 16)) >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function newSeed(rng) {
  rng = rng || Math.random;
  var chars = 'abcdefghjkmnpqrstuvwxyz23456789', out = '';
  for (var i = 0; i < 4; i++) out += chars[Math.floor(rng() * chars.length)];
  return out;
}
