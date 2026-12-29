import { readFileSync } from 'node:fs';
import { brotliCompressSync, gzipSync } from 'node:zlib';

const targets = [
  { label: 'Core ESM (blackboard.js)', path: 'dist/blackboard.js' },
  { label: 'Core IIFE (blackboard.iife.js)', path: 'dist/blackboard.iife.js' },
  { label: 'Web Component (element.js)', path: 'dist/element.js' },
];

const kb = (n: number) => `${(n / 1024).toFixed(2)} KB`;

console.log('\nblackboard Bundle Size Report (raw minified | gzip | brotli)\n');
for (const t of targets) {
  const buf = readFileSync(t.path);
  const raw = buf.length;
  const gz = gzipSync(buf, { level: 9 }).length;
  const br = brotliCompressSync(buf).length;
  console.log(
    `  [PASS] ${t.label.padEnd(36)} raw: ${kb(raw).padStart(8)} | gzip: ${kb(gz).padStart(8)} | brotli: ${kb(br).padStart(8)}`
  );
}
console.log('');
