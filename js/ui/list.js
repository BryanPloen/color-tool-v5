/* Swatch rail: full-bleed color blocks with hexcode and lock only. */

import { $, el, inkFor } from './dom.js';

var rowsEl = $('#rows'), rows = [];

var LOCK_SVG = '<svg class="open" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7"/></svg>' +
  '<svg class="closed" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none"/></svg>';

export function buildList(n) {
  rowsEl.innerHTML = '';
  for (var i = 0; i < n; i++) {
    var r = el('div', 'row', rowsEl);
    r.dataset.i = i;
    r.setAttribute('role', 'listitem');
    var m = el('button', 'r-main', r);
    m.type = 'button';
    el('span', 'hex', m);
    var l = el('button', 'r-lock', r);
    l.type = 'button';
    l.innerHTML = LOCK_SVG;
    l.setAttribute('aria-pressed', 'false');
  }
  rows = [].slice.call(rowsEl.children);
}

export function drawList(p) {
  p.colors.forEach(function (c, i) {
    var hex = c.hex.toUpperCase(), r = rows[i], m = r.firstChild, l = r.lastChild;
    r.style.setProperty('--c', c.hex);
    r.style.setProperty('--fg', inkFor(c.hex));
    m.firstChild.textContent = hex;
    m.setAttribute('aria-label', 'Copy ' + hex);
    l.setAttribute('aria-pressed', c.locked ? 'true' : 'false');
    l.setAttribute('aria-label', (c.locked ? 'Unlock ' : 'Lock ') + hex);
  });
}

export function highlightList(h) {
  rows.forEach(function (r, i) { r.classList.toggle('cur', i === h); });
}
