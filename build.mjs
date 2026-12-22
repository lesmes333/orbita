// Une los módulos de src/ en orbita.js, el único archivo que se pega en la consola.
//   npm run build            genera orbita.js
//   npm run build -- --check comprueba que orbita.js está al día
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const src = new URL('src/', import.meta.url), out = new URL('orbita.js', import.meta.url);
const text = (name, base = src) => readFileSync(new URL(name, base), 'utf8').replace(/\r\n/g, '\n');
const css = text('estilos.css').trim(), font = readFileSync(new URL('unbounded.woff2', src)).toString('base64');
const code = readdirSync(src).filter(f => /^\d\d-.+\.js$/.test(f)).sort().map(f => text(f)).join('')
  .replace("'{{estilos.css}}'", () => '`\n' + css.replace(/[\\`]|\$\{/g, '\\$&') + '\n`')
  .replace('{{unbounded.woff2}}', () => font);
if (code.includes('{{')) throw new Error('Queda un hueco sin rellenar');
new Function(code); // error de sintaxis: no se escribe nada
if (process.argv.includes('--check')) {
  if (text('orbita.js', new URL('.', import.meta.url)) !== code) { console.error('orbita.js no está al día: ejecuta npm run build'); process.exit(1); }
} else { writeFileSync(out, code); console.log(`orbita.js: ${(code.length / 1024).toFixed(0)} KB`); }
