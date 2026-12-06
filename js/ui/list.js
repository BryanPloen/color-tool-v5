/* Swatch rail: full-bleed color blocks with hexcode and lock only. */

import { requireElement, createHtmlElement, readableTextColor } from './dom.js';

const swatchList = requireElement('#swatchList');
let swatchRows = [];   /* [{ row, copyButton, hexLabel, lockButton }] */

const LOCK_ICONS = '<svg class="open" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7"/></svg>' +
  '<svg class="closed" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none"/></svg>';

export function buildList(count) {
  swatchList.replaceChildren();
  swatchRows = Array.from({ length: count }, (_, index) => {
    const row = createHtmlElement('li', 'row', swatchList);
    row.dataset.index = index;
    const copyButton = createHtmlElement('button', 'r-main', row);
    copyButton.type = 'button';
    const hexLabel = createHtmlElement('span', 'hex', copyButton);
    const lockButton = createHtmlElement('button', 'r-lock', row);
    lockButton.type = 'button';
    lockButton.innerHTML = LOCK_ICONS;
    lockButton.setAttribute('aria-pressed', 'false');
    return { row, copyButton, hexLabel, lockButton };
  });
}

export function drawList(palette) {
  palette.colors.forEach((color, i) => {
    const { row, copyButton, hexLabel, lockButton } = swatchRows[i], hex = color.hex.toUpperCase();
    row.style.setProperty('--swatch-color', color.hex);
    row.style.setProperty('--swatch-text', readableTextColor(color.hex));
    hexLabel.textContent = hex;
    copyButton.setAttribute('aria-label', `Copy ${hex}`);
    lockButton.setAttribute('aria-pressed', String(color.isLocked));
    lockButton.setAttribute('aria-label', `${color.isLocked ? 'Unlock' : 'Lock'} ${hex}`);
  });
}

export function highlightList(highlightedIndex) {
  swatchRows.forEach(({ row }, i) => row.classList.toggle('cur', i === highlightedIndex));
}
