/* In use: real-world design specimens (Web UI, Editorial Spread, Brand Identity).
   Lightest is ground, darkest is ink, most chromatic midtone is accent, supporting mids fill surfaces. */

import { $, inkFor } from './dom.js';

export function drawPreview(p, mode) {
  var cs = p.colors.slice().sort(function (a, b) { return b.lch.L - a.lch.L; }), n = cs.length;
  var ground = cs[0], ink = cs[n - 1], mids = cs.slice(1, n - 1);
  var acc = mids.length ? mids.slice().sort(function (a, b) { return b.lch.C - a.lch.C; })[0] : cs[Math.floor(n / 2)];
  var rest = mids.filter(function (c) { return c !== acc; }).sort(function (a, b) { return b.lch.L - a.lch.L; });
  var m1 = rest[0] || acc;
  var m2 = rest[1] || rest[0] || ink;
  var m3 = rest[2] || acc;

  var el = $('#poster');
  if (mode) el.dataset.mode = mode;
  var st = el.style;
  st.setProperty('--ground', ground.hex);
  st.setProperty('--pfg', ink.hex);
  st.setProperty('--accent', acc.hex);
  st.setProperty('--accent-fg', inkFor(acc.hex));
  st.setProperty('--m1', m1.hex);
  st.setProperty('--m1-fg', inkFor(m1.hex));
  st.setProperty('--m2', m2.hex);
  st.setProperty('--m2-fg', inkFor(m2.hex));
  st.setProperty('--m3', m3.hex);
  st.setProperty('--m3-fg', inkFor(m3.hex));
}
