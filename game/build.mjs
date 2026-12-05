// Bundles the game into dist/: index.html + game.js + textures/fonts.
// Usage: node build.mjs            (production build)
//        node build.mjs --serve    (rebuild on change, serve on http://localhost:8080)
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.dirname(new URL(import.meta.url).pathname);
const dist = path.join(root, 'dist');
fs.mkdirSync(dist, { recursive: true });

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
  }
}

const opts = {
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'es2020',
  outfile: path.join(dist, 'game.js'),
  logLevel: 'info',
};

copyDir(path.join(root, 'public'), dist);
fs.copyFileSync(path.join(root, 'src/index.html'), path.join(dist, 'index.html'));

if (process.argv.includes('--serve')) {
  const ctx = await esbuild.context(opts);
  await ctx.watch();
  const { port } = await ctx.serve({ servedir: dist, port: 8080 });
  console.log(`Serving on http://localhost:${port}`);
} else {
  await esbuild.build(opts);
}
