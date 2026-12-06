/* Small DOM helpers shared by the UI modules. */

import { contrastRatio } from '../color.js';

var SVGNS = 'http://www.w3.org/2000/svg';

export var $ = function (s) { return document.querySelector(s); };
export var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function el(tag, cls, parent) { var e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; }
export function sv(tag, attrs, parent) {
  var e = document.createElementNS(SVGNS, tag);
  for (var k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e); return e;
}
export function inkFor(hex) { return contrastRatio(hex, '#101216') >= contrastRatio(hex, '#ffffff') ? '#101216' : '#ffffff'; }
