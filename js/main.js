/* Equilibrium Studio: entry point. Wires the input, draws the first palette and exposes a console hook. */

import { runSelfTests } from './selftest.js';
import { app } from './ui/store.js';
import { drawView } from './ui/render.js';
import { initEditorInput } from './ui/editor-input.js';
import { initControls } from './ui/controls.js';
import { initSpace3d } from './ui/space3d.js';

initEditorInput();
initSpace3d();
initControls();
drawView(app.state);

/* The engine's self-test is not shown in the page. Run it from the console with __studio.tests(). */
window.__studio = {
  get state() { return app.state; },
  get palette() { return app.palette; },
  tests() {
    const results = runSelfTests();
    console.table(results);
    return results;
  }
};
