# Equilibrium

Perceptual OKLab color palette generator with WCAG role-contrast balancing, plus an interactive studio ([Equilibrium Studio.html](Equilibrium%20Studio.html)).

## CDN Usage (jsDelivr)

Import `generatePalette` directly as an ES module:

```html
<script type="module">
  import { generatePalette } from 'https://cdn.jsdelivr.net/gh/BryanPloen/color-tool-v5@v1.0.0/dist/equilibrium.min.js';

  // Array of hex strings (default)
  const palette = generatePalette({ count: 5, temperature: 0.55 });
  // -> ['#ffe1dc', '#8ec0ca', '#ab4d5b', '#4d1f2b', '#200003']

  // Comma-separated string
  const csv = generatePalette({ count: 5, temperature: 0.9, format: 'string' });
  // -> '#c9edf7,#94c8bc,#1385a0,#483905,#061e25'
</script>
```

To test in a browser DevTools Console:

```js
const { generatePalette } = await import('https://cdn.jsdelivr.net/gh/BryanPloen/color-tool-v5@v1.0.0/dist/equilibrium.min.js');
console.log(generatePalette({ count: 5, temperature: 0.55 }));
```

## API

### `generatePalette(options?)`

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `count` | `number` | `5` | Number of colors (`3` to `8`). |
| `temperature` | `number` | `0.55` | Contrast & chroma energy (`0` to `1`, e.g. `0.2` calm, `0.55` mid, `0.9` wild). |
| `specimen` | `'web' \| 'editorial' \| 'brand'` | `'web'` | Role contrast preset between ground, ink, and accent. |
| `seed` | `string` | random | Deterministic seed; same seed + options returns the same palette. |
| `format` | `'array' \| 'string' \| 'detailed'` | `'array'` | Output format. |

#### Return values by `format`
- **`'array'`** (default): `string[]` of hex colors (e.g. `['#f4f1ea', ...]`).
- **`'string'`**: comma-separated hex string (e.g. `'#f4f1ea,#d6cfc2,...'`).
- **`'detailed'`**: object with `{ seed, harmony, hexes, minPairDistance, roles, colors }`, where `roles` maps `{ ground, ink, accent, supporting }` to hex strings.

#### Additional exports
The CDN bundle also exports `assignColorRoles`, `contrastRatio`, `hexToLab`, and `labToHex`.

## Building & Publishing Updates

1. Install dev dependencies (first time only):
   ```bash
   npm install
   ```
2. Rebuild the minified CDN bundle (`dist/equilibrium.min.js`):
   ```bash
   npm run build
   ```
3. Commit the updated `dist/equilibrium.min.js` and push a new version tag:
   ```bash
   git add dist/equilibrium.min.js
   git commit -m "Build v1.0.1"
   git push origin main
   git tag v1.0.1
   git push origin v1.0.1
   ```
4. Update the version in your CDN import URL (`@v1.0.0` → `@v1.0.1`).

## License

Copyright (c) 2026 Bryan Ploen. All rights reserved. See [LICENSE](LICENSE).

