// Kleine Selbsttests für die Hilfsfunktionen
import assert from 'node:assert/strict';
import * as cheerio from 'cheerio';
import { parsePrice, parseEuro, parseSize, sameSize, offerInfo, priceFrom, upsertHistory, slugify } from './lib.mjs';

assert.equal(parsePrice('12,99 €'), 12.99);
assert.equal(parsePrice('1.234,56 €'), 1234.56);
assert.equal(parsePrice('12.99'), 12.99);
assert.equal(parsePrice(''), null);
assert.equal(parseEuro('Lieferung Di., 17. Dez. 3,99 €'), 3.99);
assert.equal(parseEuro('GRATIS Lieferung'), null);
assert.equal(parseSize('24 x 0,33 l').liters, 7.92);
assert.equal(parseSize('Coca-Cola Zero, 24er Pack, EINWEG (24 x 330 ml)').liters, 7.92);
assert.equal(parseSize('Pepsi Max 1,5L 6er Pack').liters, 9);
assert.equal(parseSize('Fanta Zero 0,33l x 24').liters, 7.92);
assert.ok(sameSize(parseSize('24 x 0,33 l'), parseSize('24x330ml Dose')));
assert.ok(!sameSize(parseSize('24 x 0,33 l'), parseSize('12 x 0,33 l')));
assert.equal(offerInfo('https://www.amazon.de/Coca-Cola-Zero/dp/B07ABCDEFG/ref=sr_1_3?x=1').key, 'amazon:B07ABCDEFG');
assert.equal(offerInfo('https://amzn.eu/d/abc').needsResolve, true);
assert.equal(offerInfo('https://www.joybuy.de/dp/12345?foo=1').shop, 'joybuy');
assert.equal(offerInfo('https://www.joybuy.de/dp/12345?foo=1').key, offerInfo('https://www.joybuy.de/dp/12345').key);
const $ = cheerio.load('<span class="a-price"><span class="a-offscreen">11,49 €</span></span><span class="a-price b"><span class="a-price-whole">9,</span><span class="a-price-fraction">79</span></span>');
assert.equal(priceFrom($, $('.a-price').first()), 11.49);
assert.equal(priceFrom($, $('.b')), 9.79);
const h = [];
upsertHistory(h, '2026-12-12', 10); upsertHistory(h, '2026-12-13', 11); upsertHistory(h, '2026-12-13', 10.5);
assert.deepEqual(h, [{ d: '2026-12-12', p: 10 }, { d: '2026-12-13', p: 10.5 }]);
assert.equal(slugify('Coca-Cola Zero Süß'), 'coca-cola-zero-suess');
console.log('Alle Tests ok ✔');

// Suchregeln gegen echte Amazon-Titel prüfen
import { findMatches } from './lib.mjs';
import fs from 'node:fs';
const drinks = JSON.parse(fs.readFileSync(new URL('../drinks.json', import.meta.url)));
const T = {
  'fanta-tutti-frutti-zero': 'Fanta Tutti Frutti ohne zucker, Limonade, Einweg Dose, 24 x 330 ml',
  'sprite-zero': 'Sprite Zero Sugar, Limonade ohne Zucker, Einweg Dosen, 24 x 330 ml',
  'veltins-remix-cola-orange': 'VELTINS Remix Cola-Orange Alkoholfrei, EINWEG (24 x 0,33 l Dose) – Cola-Orangen-Limonade',
  'fanta-forest-berries-zero': 'Fanta Forest Berries Zero Sugar, Limonade, Einweg Dose, 24 x 330 ml',
  'coca-cola-zero-vanille': 'Coca-Cola - Zero - Vanille - Dose - 24 x 0,33 l',
  'coca-cola-vanilla': 'Coca-Cola Vanilla, koffeinhaltiger Softdrink, Einweg Dose, 24 x 330 ml',
  'fanta-zero-orange': 'Fanta Zero Orange, Softdrink ohne Zucker, Einweg Dosen, 24 x 330 ml',
  'pfanner-eistee-pfirsich-zero': 'Pfanner Eistee Pfirsich Zero - 8 x 750 ml Vorratspack - Ice Tea Karton ohne Zucker',
  'lipton-ice-tea-sparkling-zitrone-zero': 'LIPTON ICE TEA Sparkling Lemon Zero, Eistee ohne Zucker, EINWEG Dosen (24 x 0.33 l)',
  '7up-zero': '7UP Zero, Zuckerfreie Limonade mit Zitronen- und Limettengeschmack in der Dose, EINWEG (24 x 0,33 l)',
  'coca-cola-zero': 'Coca-Cola Zero Sugar, Softdrink ohne Zucker, Einweg Dosen, 24 x 330 ml',
  'schwip-schwap-zero-orange': 'Schwip Schwap Zero Orange, 24x0,33l – Zuckerfreies Getränk mit Orangengeschmack, Dose',
  'spezi-zero': 'Spezi Zero Dosen – Cola Orangenlimonade ohne Zucker, 24 x 0,33 l',
  'paulaner-spezi-zero': 'Paulaner Spezi Zero, Erfrischungsgetränk, Cola & Orange, Dose, Ohne Zucker, EINWEG (24x0,33l), 24 Stück',
};
const all = Object.entries(T).map(([id, title], i) => ({ id, asin: 'A' + i, title, price: 10 }));
const extra = [
  { asin: 'X1', title: '7UP Zero 24x0,33l (Packung mit 4)', price: 79.6 },
  { asin: 'X2', title: 'Coca-Cola Zero Sugar 12 x 330 ml', price: 9 },
];
for (const d of drinks) {
  const hits = findMatches(d, [...all, ...extra]).map((r) => r.id || r.asin);
  assert.deepEqual(hits, [d.id], `${d.id} erkennt: ${hits.join(', ')}`);
}
console.log('Suchregeln ok ✔ (jedes Getränk erkennt genau seinen Artikel)');
