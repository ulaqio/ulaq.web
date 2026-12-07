import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { minify } from 'terser';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const srcPath = path.join(root, 'src', 'ulaq.js');
const dtsPath = path.join(root, 'src', 'ulaq.d.ts');
const outDir = path.join(root, 'dist');

const rawFactory = fs.readFileSync(srcPath, 'utf8').trim();

const iifeSource = `(function (root) {\n${rawFactory}\n  root.Ulaq = createUlaq(root);\n})(typeof globalThis !== 'undefined' ? globalThis : window);\n`;
const esmSource = `const __root = typeof globalThis !== 'undefined' ? globalThis : window;\n${rawFactory}\nexport const Ulaq = createUlaq(__root);\nexport default Ulaq;\n`;
const cjsSource = `'use strict';\nconst __root = typeof globalThis !== 'undefined' ? globalThis : window;\n${rawFactory}\nconst Ulaq = createUlaq(__root);\nmodule.exports = Ulaq;\nmodule.exports.Ulaq = Ulaq;\nmodule.exports.default = Ulaq;\n`;

async function emit(filename, code, isModule = false) {
  const res = await minify(code, {
    module: isModule,
    compress: { passes: 3, defaults: true },
    mangle: { toplevel: true },
    format: { comments: false },
  });
  if (res.error || !res.code) {
    throw res.error || new Error(`Failed to minify ${filename}`);
  }
  const dest = path.join(outDir, filename);
  fs.writeFileSync(dest, res.code);
  process.stdout.write(`dist/${filename} (${Buffer.byteLength(res.code)} B)\n`);
}

fs.mkdirSync(outDir, { recursive: true });
await emit('ulaq.js', iifeSource, false);
await emit('ulaq.mjs', esmSource, true);
await emit('ulaq.cjs', cjsSource, false);
fs.copyFileSync(dtsPath, path.join(outDir, 'ulaq.d.ts'));
process.stdout.write('dist/ulaq.d.ts copied\n');
