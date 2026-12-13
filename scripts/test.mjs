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
