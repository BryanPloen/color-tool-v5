/* Toast messages and copying to the clipboard. */

import { requireElement, createHtmlElement } from './dom.js';

const TOAST_VISIBLE_MS = 1600;
const COPY_BLOCKED_MESSAGE = 'Copy blocked by the browser.';
const toastElement = requireElement('#toast');
let hideToastTimer = 0;

export function showToast(message) {
  toastElement.textContent = message;
  toastElement.classList.add('show');
  clearTimeout(hideToastTimer);
  hideToastTimer = setTimeout(() => toastElement.classList.remove('show'), TOAST_VISIBLE_MS);
}

/* Fallback for pages without the async Clipboard API (for example plain http on a LAN address). */
function copyWithHiddenTextarea(text, successMessage) {
  const textarea = createHtmlElement('textarea', '', document.body);
  textarea.value = text;
  textarea.readOnly = true;
  textarea.style.cssText = 'position:fixed;opacity:0;top:0;left:0;width:1px;height:1px';
  try {
    textarea.select();
    showToast(document.execCommand('copy') ? successMessage : COPY_BLOCKED_MESSAGE);
  } catch (error) {
    console.error('copyText: hidden-textarea fallback failed: ', error);
    showToast(COPY_BLOCKED_MESSAGE);
  } finally {
    textarea.remove();
  }
}

export async function copyText(text, successMessage) {
  if (!navigator.clipboard?.writeText) {
    copyWithHiddenTextarea(text, successMessage);
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMessage);
  } catch (error) {
    console.error('copyText: Clipboard API refused, trying the fallback: ', error);
    copyWithHiddenTextarea(text, successMessage);
  }
}
