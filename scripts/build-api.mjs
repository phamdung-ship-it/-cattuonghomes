// Bundles an API (run from its folder) into dist/main.js. npm packages stay external and load from
// node_modules; the monorepo's own TypeScript packages (@home/*) are bundled, as Node cannot run them.
import { build } from 'esbuild';

await build({
  // The 3D converter runs as its own Node process (src/bim/worker.ts forks dist/ifc-to-frag.js).
  entryPoints: { main: 'src/main.ts', 'ifc-to-frag': 'src/bim/ifc-to-frag.ts' },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  // Nest's decorators are the legacy kind; every injection names its token, so no metadata is needed.
  tsconfigRaw: { compilerOptions: { experimentalDecorators: true } },
  plugins: [{
    name: 'external-npm',
    setup(b) {
      b.onResolve({ filter: /^[^./]/ }, (args) => (args.path.startsWith('@home/') ? undefined : { path: args.path, external: true }));
    },
  }],
});
