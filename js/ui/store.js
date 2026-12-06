/* The shared, mutable app state: the palette being edited, its colors as last drawn,
   the selected and hovered color, and the undo history (JSON snapshots). */

import { createDefaultState } from '../model.js';

const INITIAL_COLOR_COUNT = 5;
const INITIAL_SEED = 'a8ne';

export const app = {
  state: createDefaultState(INITIAL_COLOR_COUNT, INITIAL_SEED),
  palette: null,
  selectedIndex: 0,
  hoveredIndex: -1,
  undoStack: [],
  redoStack: []
};
