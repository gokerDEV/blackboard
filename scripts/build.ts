import { rmSync } from 'node:fs';

await import('./build-css.js');

rmSync('dist', { recursive: true, force: true });

const shared = {
  outdir: 'dist',
  target: 'browser' as const,
  minify: true,
  sourcemap: 'external' as const,
};

const builds = await Promise.all([
  Bun.build({ ...shared, entrypoints: ['src/index.ts'], format: 'esm', naming: 'blackboard.js' }),
  Bun.build({ ...shared, entrypoints: ['src/index.ts'], format: 'iife', naming: 'blackboard.iife.js' }),
  Bun.build({ ...shared, entrypoints: ['src/element.ts'], format: 'esm', naming: 'element.js' }),
]);

for (const res of builds) {
  if (!res.success) {
    for (const log of res.logs) console.error(log);
    process.exit(1);
  }
}

console.log('Built dist/ bundles with Bun.');
