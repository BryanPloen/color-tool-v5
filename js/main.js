/* Equilibrium Studio: entry point. Wires the input, draws the first palette and exposes a console hook. */

import { testSuite, runTest } from './selftest.js';
import { app } from './ui/store.js';
import { draw } from './ui/render.js';
import { initEditorInput } from './ui/editor-input.js';
import { initControls } from './ui/controls.js';
import { initSpace3d } from './ui/space3d.js';

initEditorInput();
initSpace3d();
initControls();
draw(app.state);

/* The engine's self-test is not shown in the page. Run it from the console with __studio.tests(). */
window.__studio = {
  get state() { return app.state; },
  get palette() { return app.pal; },
  tests: function () {
    var results = testSuite().map(runTest);
    console.table(results.map(function (r) { return { test: r.name, ok: r.ok, detail: r.detail }; }));
    return results;
  }
};
