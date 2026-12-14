// Zählt die App-Version eins hoch und setzt die Uhrzeit des Hochladens: node scripts/bump-version.mjs
import fs from 'node:fs';
const file = new URL('./version.mjs', import.meta.url);
const src = fs.readFileSync(file, 'utf8');
const next = Number(/VERSION = (\d+)/.exec(src)[1]) + 1;
fs.writeFileSync(file, src
  .replace(/VERSION = \d+/, `VERSION = ${next}`)
  .replace(/BUILT = '[^']*'/, `BUILT = '${new Date().toISOString()}'`));
console.log(`Version ${next}`);
