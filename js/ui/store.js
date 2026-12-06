/* The shared, mutable app state: the palette being edited, its colors as last drawn,
   the selected and hovered color, and the undo history (JSON snapshots). */

import { defaultState } from '../model.js';

export var app = { state: defaultState(5, 'a8ne'), pal: null, sel: 0, hover: -1, past: [], future: [] };
