/* Small DOM helpers shared by the UI modules. */

import { contrastRatio } from '../color.js';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const DARK_TEXT_ON_SWATCH = '#101216';
const LIGHT_TEXT_ON_SWATCH = '#ffffff';

export const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Fail fast: a missing element means the page is broken, so throw instead of skipping work. */
export function requireElement(selector) {
  const element = document.querySelector(selector);
  if (!element) throw new Error(`requireElement: no element matches "${selector}"`);
  return element;
}
/* Read a custom property from :root; throws if the stylesheet does not define it. */
export function readCssVariable(name) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!value) throw new Error(`readCssVariable: ${name} is not defined in the stylesheet`);
  return value;
}

export function setAttributes(element, attributes) {
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}
export function createHtmlElement(tagName, className, parent) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  parent.append(element);
  return element;
}
export function createSvgElement(tagName, attributes, parent) {
  const element = setAttributes(document.createElementNS(SVG_NAMESPACE, tagName), attributes);
  parent.append(element);
  return element;
}

/* Dark or white text, whichever reads better on the given color. */
export function readableTextColor(hex) {
  return contrastRatio(hex, DARK_TEXT_ON_SWATCH) >= contrastRatio(hex, LIGHT_TEXT_ON_SWATCH) ? DARK_TEXT_ON_SWATCH : LIGHT_TEXT_ON_SWATCH;
}
