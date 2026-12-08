import { copyFile, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const out = process.env.DUEL_OUT_DIR ?? 'dist';
const client = `${out}/client`;
/** Gzipped size limits in KB: a slow phone in the feed should never wait on us. */
const BUDGET = { splash: 12, total: 340 };

await rm(out, { recursive: true, force: true });
await mkdir(`${client}/fonts`, { recursive: true });
await mkdir(`${client}/music`, { recursive: true });
const shared = { bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'none', define: { 'process.env.NODE_ENV': '"production"' } };
await Promise.all([
  build({ ...shared, entryPoints: ['src/game.tsx', 'src/friend.tsx'], splitting: true, jsx: 'automatic', chunkNames: 'chunk-[hash]', outdir: client }),
  build({ ...shared, entryPoints: ['src/splash.ts'], outdir: client }),
  build({ entryPoints: ['src/server/index.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'node22', outfile: `${out}/server/index.cjs` }),
]);
for (const file of ['index.html', 'friend.html', 'splash.html', 'style.css']) await copyFile(file, `${client}/${file}`);
await copyFile('assets/hero.webp', `${client}/hero.webp`);
await copyFile('assets/music/battle.mp3', `${client}/music/battle.mp3`);
await copyFile('node_modules/@fontsource/lilita-one/files/lilita-one-latin-400-normal.woff2', `${client}/fonts/lilita.woff2`);
await copyFile('node_modules/@fontsource/nunito/files/nunito-latin-900-normal.woff2', `${client}/fonts/nunito-900.woff2`);

const sizes = {};
for (const file of await readdir(client)) {
  if (file.endsWith('.js') || file.endsWith('.css')) sizes[file] = gzipSync(await readFile(`${client}/${file}`)).length / 1024;
}
const total = Object.entries(sizes).filter(([f]) => f !== 'splash.js').reduce((sum, [, kb]) => sum + kb, 0);
for (const [file, kb] of Object.entries(sizes).sort((a, b) => b[1] - a[1])) console.log(`${file.padEnd(24)} ${kb.toFixed(1)} KB gzip`);
console.log(`game total ${total.toFixed(1)} KB gzip (budget ${BUDGET.total}), splash ${sizes['splash.js'].toFixed(1)} KB (budget ${BUDGET.splash})`);
if (total > BUDGET.total || sizes['splash.js'] > BUDGET.splash) {
  console.error('Bundle over budget');
  process.exit(1);
}
