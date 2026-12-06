/* Toast messages and copying to the clipboard. */

import { $, el } from './dom.js';

var toastEl = $('#toast'), toastTimer = 0;

export function toast(msg) {
  toastEl.textContent = msg; toastEl.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1600);
}
export function copyText(text, msg) {
  function fallback() {
    var ta = el('textarea', '', document.body);
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0;width:1px;height:1px';
    try { ta.select(); toast(document.execCommand('copy') ? msg : 'Copy blocked by the browser.'); } catch (e) { toast('Copy blocked by the browser.'); }
    document.body.removeChild(ta);
  }
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { toast(msg); }, fallback);
  else fallback();
}
