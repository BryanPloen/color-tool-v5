/* In use: real-world design specimens (Web UI, Editorial Spread, Brand Identity).
   Lightest is ground, darkest is ink, most chromatic midtone is accent, supporting midtones fill surfaces. */

import { assignColorRoles } from '../model.js';
import { requireElement, readableTextColor } from './dom.js';

const specimenStage = requireElement('#specimenStage');

export function drawSpecimen(palette, specimen) {
  const { colors } = palette;
  const roles = assignColorRoles(colors.map((color) => color.position));
  const ground = colors[roles.groundIndex], ink = colors[roles.inkIndex], accent = colors[roles.accentIndex];
  const supporting = roles.supportingIndices.map((index) => colors[index]);
  /* small palettes have fewer supporting colors; reuse the accent or ink in their place */
  const supportOne = supporting[0] ?? accent;
  const supportTwo = supporting[1] ?? supporting[0] ?? ink;
  const supportThree = supporting[2] ?? accent;

  specimenStage.dataset.mode = specimen;
  const { style } = specimenStage;
  style.setProperty('--specimen-ground', ground.hex);
  style.setProperty('--specimen-ink', ink.hex);
  for (const [name, color] of [['--specimen-accent', accent], ['--specimen-support-1', supportOne], ['--specimen-support-2', supportTwo], ['--specimen-support-3', supportThree]]) {
    style.setProperty(name, color.hex);
    style.setProperty(`${name}-text`, readableTextColor(color.hex));
  }
}
