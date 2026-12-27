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
  'veltins-remix-cola-orange-zero': 'VELTINS Remix Cola-Orange Zero, EINWEG (24 x 0,33 l Dose)',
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
  'paulaner-spezi-zero-0-5-l': 'Paulaner Spezi Zero, Erfrischungsgetränk, Cola & Orange, Dose, Ohne Zucker, EINWEG (24 x 0,5 l)',
  'ob-extraprotect-super-plus': 'o.b. ExtraProtect 5-in-1 Schutz Tampons, 2 x 36 Stk',
  'lenor-amethyst-bluetentraum': 'Lenor Weichspüler Amethyst Blütentraum,12x38 Wäschen',
};
const all = Object.entries(T).map(([id, title], i) => ({ id, asin: 'A' + i, title, price: 10 }));
const extra = [
  { asin: 'X1', title: '7UP Zero 24x0,33l (Packung mit 4)', price: 79.6 },
  { asin: 'X2', title: 'Coca-Cola Zero Sugar 12 x 330 ml', price: 9 },
];
for (const d of drinks.filter((x) => !x.extra && !x.linkOnly)) { // sonstige Artikel werden nie gesucht
  const hits = findMatches(d, [...all, ...extra]).map((r) => r.id || r.asin);
  assert.deepEqual(hits, [d.id], `${d.id} erkennt: ${hits.join(', ')}`);
}
console.log('Suchregeln ok ✔ (jedes Getränk erkennt genau seinen Artikel)');

// Neue Regeln, mit echten Titeln aus dem ersten Lauf auf dem Pi
import { cleanTitle, dedupeName, rankMatches } from './lib.mjs';
const byId = Object.fromEntries(drinks.map((d) => [d.id, d]));
assert.equal(cleanTitle('Gesponserte Anzeige – Paulaner Spezi Zero, Dose'), 'Paulaner Spezi Zero, Dose');
assert.equal(cleanTitle('Gesponsert Pfanner Eistee Pfirsich Zero'), 'Pfanner Eistee Pfirsich Zero');
assert.equal(cleanTitle('Fanta Zero Orange'), 'Fanta Zero Orange');
assert.equal(dedupeName('LieferfruchtLieferfrucht'), 'Lieferfrucht');
assert.equal(dedupeName('Amazon'), 'Amazon');
// Pepsi-Paket darf nicht als Schwip Schwap durchgehen, Spezi Energy nicht als Spezi Zero
assert.deepEqual(findMatches(byId['schwip-schwap-zero-orange'], [{ asin: 'P1', price: 34.23,
  title: 'Pepsi Zero Zucker, Das zuckerfreie Erfrischungsgetränk von Pepsi ohne Kalorien & Schwip Schwap, Das Original – Orange Zero, 24 x 0,33 l' }]), []);
assert.deepEqual(findMatches(byId['spezi-zero'], [{ asin: 'E1', price: 28.39,
  title: 'Spezi Energy Zero 24 x 0,33 l - Zuckerfreier Energy Drink Cola Orange' }]), []);
// "7 UP" mit Leerzeichen zählt wie "7UP"
assert.equal(findMatches(byId['7up-zero'], [{ asin: 'S1', price: 20, title: '7 UP Zero Zitrone-Limette, 24 x 330 ml Dose' }]).length, 1);
// Der eigene Artikel gewinnt gegen ähnliche Angebote, auch wenn die billiger sind
const cola = rankMatches(byId['coca-cola-zero'], [
  { asin: 'B086X52GJ1', price: 21.69, title: 'Coca-Cola Zero Sugar Coca Cola Zero Sugar 24 x 330 ml Dosen' },
  { asin: 'ORIGINAL', price: 27.02, title: 'Coca-Cola Zero Sugar, Softdrink ohne Zucker, Einweg Dosen, 24 x 330 ml' },
]);
assert.deepEqual(cola.map((r) => r.asin), ['ORIGINAL', 'B086X52GJ1']);
// Ergebnisse ohne Preis werden nie als "günstiger" vorgeschlagen
assert.deepEqual(findMatches(byId['sprite-zero'], [{ asin: 'N1', price: null, title: T['sprite-zero'] }], { cheaperThan: 25 }), []);
// Gespeicherter Artikelname (ref) stimmt mit den Screenshot-Titeln überein
for (const d of drinks.filter((x) => !x.extra && !x.linkOnly)) assert.equal(d.ref, T[d.id], `ref von ${d.id}`);
// Waldbeere = Forest Berries (laut Nutzer dieselbe Sorte), aber nur ohne Zucker
assert.equal(findMatches(byId['fanta-forest-berries-zero'], [{ asin: 'W1', price: 22.34, title: 'Fanta Waldbeere ohne Zucker Halloween-Edition, Limonade, Dose, 24 x 330 ml' }]).length, 1);
assert.equal(findMatches(byId['fanta-forest-berries-zero'], [{ asin: 'W2', price: 19.99, title: 'Fanta Waldbeere, Limonade, Dose, 24 x 330 ml' }]).length, 0);
// Paulaner Spezi Zero: 0,5 l und 0,33 l werden nicht verwechselt, auch nicht als "24er Tray"
assert.deepEqual(parseSize('Paulaner Spezi Zero 0,5L Dose 24er Tray'), { count: 24, each: 0.5, liters: 12 });
assert.equal(findMatches(byId['paulaner-spezi-zero-0-5-l'], [{ asin: 'T1', price: 21.84, title: 'Paulaner Spezi Zero 0,5L Dose 24er Tray' }]).length, 1);
assert.equal(findMatches(byId['paulaner-spezi-zero'], [{ asin: 'T1', price: 21.84, title: 'Paulaner Spezi Zero 0,5L Dose 24er Tray' }]).length, 0);
assert.equal(findMatches(byId['paulaner-spezi-zero-0-5-l'], [{ asin: 'T2', price: 17.49, title: 'Paulaner Spezi Zero 20 x 0,5 l Glas Mehrweg' }]).length, 0);
// Veltins nur als Zero: die normale Remix (mit Zucker) zählt nicht mehr
assert.equal(findMatches(byId['veltins-remix-cola-orange-zero'], [{ asin: 'V1', price: 12.99,
  title: 'VELTINS Remix Cola-Orange Alkoholfrei, EINWEG (24 x 0,33 l Dose) – Cola-Orangen-Limonade mit deutlich mehr Fruchtsaft, 0,0% Alkohol – fruchtig-spritzig im nostalgischen Retro-Design' }]).length, 0);
assert.equal(findMatches(byId['veltins-remix-cola-orange-zero'], [{ asin: 'V2', price: 13.99, title: 'VELTINS Remix Cola-Orange ohne Zucker, EINWEG (24 x 0,33 l Dose)' }]).length, 1);
console.log('Neue Regeln ok ✔');

// Liste "Alle Angebote": echte Antwort von Amazon (7UP Zero, nur ein Händler, Überschrift "Einmaliger Kauf")
import { parseAod } from './aod.mjs';
const aodReal = fs.readFileSync(new URL('./fixtures/alle-angebote-7up.html', import.meta.url), 'utf8');
// "GRATIS Lieferung für qualifizierte Erstbestellung" gilt nur für Neukunden: Der Händler verschickt selbst -> Versand unbekannt
assert.deepEqual(parseAod(aodReal), [{ price: 18.9, shipping: null, total: 18.9, seller: 'Looksogood-eu (60 % positiv)' }]);
const aodOffer = (heading, price, seller, ship) => `<div id="aod-offer"><div id="aod-offer-heading"><span>${heading}</span></div>
  <span class="a-price apex-pricetopay-value"><span class="a-offscreen"> </span><span aria-hidden="true"><span class="a-price-whole">${price.split(',')[0]}<span class="a-price-decimal">,</span></span><span class="a-price-fraction">${price.split(',')[1]}</span></span></span>
  <div id="aod-offer-soldBy"><div class="a-col-right"><a>${seller}</a><span>(1.234 Bewertungen) 98 % positiv</span></div></div>
  <span data-csa-c-delivery-price="${ship}" data-csa-c-delivery-time="Freitag, 18. Dezember"></span></div>`;
const aodMix = parseAod(`<div id="aod-offer-list">${aodOffer('Einmaliger Kauf', '22,50', 'Getränke Müller', '4,99 €')}${aodOffer('Spar-Abo', '19,00', 'Amazon', 'GRATIS')}${aodOffer('Gebraucht – Wie neu', '15,00', 'Resteposten', 'GRATIS')}${aodOffer('Neu', '23,90', 'Lieferfrucht', 'GRATIS')}</div>`);
assert.deepEqual(aodMix.map((o) => `${o.seller} ${o.total}`), ['Lieferfrucht 23.9', 'Getränke Müller 27.49']);
// "a|b" in den Suchwörtern
assert.equal(findMatches({ name: 'X', size: '24 x 0,33 l', match: ['fanta', 'forest berries|waldbeere'] },
  [{ asin: 'W1', price: 22.34, title: 'Fanta Waldbeere ohne Zucker, Dose, 24 x 330 ml' }]).length, 1);
// Hauptangebot von Amazon: Name ohne Link, daneben der Link "Rücknahmerichtlinien"
const aodAmazon = parseAod(`<div id="aod-pinned-offer"><span class="a-price apex-pricetopay-value"><span class="a-offscreen">23,76 €</span></span>
  <div id="aod-offer-soldBy"><div class="a-col-left"><span>Verkäufer</span></div><div class="a-col-right"><span class="a-size-small a-color-base">Amazon</span>
  <a href="/gp/help/customer/display.html?nodeId=GKM69DUUYKQWKWX7">Rücknahmerichtlinien</a></div></div>
  <span data-csa-c-delivery-price="GRATIS" data-csa-c-delivery-time="Mittwoch, 16. Dezember"></span></div>`);
assert.deepEqual(aodAmazon.map((o) => o.seller), ['Amazon']);
// Ohne Liefertermin kann man nicht bestellen -> zählt nicht
assert.deepEqual(parseAod(`<div id="aod-offer-list">${aodOffer('Einmaliger Kauf', '22,50', 'Getränke Müller', '4,99 €')
  .replace(' data-csa-c-delivery-time="Freitag, 18. Dezember"', '')}</div>`), []);
console.log('Alle-Angebote-Liste ok ✔');

// lib.mjs wird auch von der App im Browser geladen: dort gehen keine Node-Pakete
const libSrc = fs.readFileSync(new URL('./lib.mjs', import.meta.url), 'utf8');
assert.ok(!/^\s*import\s[^;]*from\s+['"][^./]/m.test(libSrc), 'lib.mjs darf keine Pakete wie cheerio importieren (App im Browser)');
console.log('Browser-tauglich ✔');

// Echte Antworten mit Hauptangebot (Amazon selbst bzw. Händler) und mehreren Verkäufern
const fx = (name, opts) => parseAod(fs.readFileSync(new URL(`./fixtures/alle-angebote-${name}.html`, import.meta.url), 'utf8'), opts);
assert.deepEqual(fx('cola-vanilla').map((o) => [o.seller, o.total]), [['Amazon', 17.99], ['IremVI (83 % positiv)', 33.99]]);
// Versand: "GRATIS … für qualifizierte Erstbestellung" -> unbekannt (null), echtes "GRATIS" -> 0, Betrag -> Betrag
assert.deepEqual(fx('cola-zero', { prime: true }).map((o) => [o.seller, o.price, o.shipping, o.total]), [
  ['Shishamour (62 % positiv)', 24.9, null, 24.9], ['Good4 you (62 % positiv)', 25.2, null, 25.2],
  ['Getränkeland Online (77 % positiv)', 29.86, null, 29.86], ['Italian Delivery SRL (37 % positiv)', 31.6, 0, 31.6],
  ['Looksogood-eu (60 % positiv)', 18.6, 15.99, 34.59], ['B.L.K (69 % positiv)', 36.13, null, 36.13],
]);
// Von Amazon verschickt: mit Prime gratis, ohne Prime unbekannt (hängt vom Bestellwert ab)
assert.deepEqual(fx('cola-vanilla', { prime: true }).map((o) => [o.seller, o.shipping, !!o.fba]), [['Amazon', 0, true], ['IremVI (83 % positiv)', null, false]]);
assert.deepEqual(fx('cola-vanilla').map((o) => [o.seller, o.shipping]), [['Amazon', null], ['IremVI (83 % positiv)', null]]);
assert.equal(fx('7up').length, 1);
// Amazon selbst steht in der Liste (15,99 €), aber ohne Liefertermin – auf dem Handy gibt es das Angebot nicht
const ohneTermin = fx('cola-zero-ohne-termin', { prime: true });
assert.ok(!ohneTermin.some((o) => o.seller === 'Amazon'), 'Amazon-Angebot ohne Liefertermin darf nicht zählen');
assert.deepEqual(ohneTermin.slice(0, 2).map((o) => [o.seller, o.total]), [['Shishamour (62 % positiv)', 24.9], ['Good4 you (62 % positiv)', 25.2]]);
console.log('Echte Angebotslisten ok ✔');

// Ersatzsuche nur für automatisch gefundene Links, die seit Tagen keinen Preis liefern
import { staleAuto } from './lib.mjs';
const now = Date.parse('2026-12-20T06:00:00Z');
const auto = { offers: [{ url: 'https://www.amazon.de/dp/B0FKMSGBJT', auto: true }] };
const recs = (since, lastOk) => ({ 'amazon:B0FKMSGBJT': { since, lastOk } });
assert.equal(staleAuto(auto, recs('2026-12-13T10:00:00Z', '2026-12-14T06:00:00Z'), now), true);   // 6 Tage ohne Preis
assert.equal(staleAuto(auto, recs('2026-12-13T10:00:00Z', '2026-12-19T06:00:00Z'), now), false);  // gestern noch Preis
assert.equal(staleAuto(auto, recs('2026-12-19T10:00:00Z', null), now), false);                    // erst seit gestern beobachtet
assert.equal(staleAuto({ offers: [{ url: 'https://www.amazon.de/dp/B0FKMSGBJT' }] }, recs('2026-12-01T00:00:00Z', null), now), false); // selbst eingetragen
console.log('Ersatzsuche ok ✔');

// Dosen-Getränke: keine Flaschen-Angebote (Glas, PET, Mehrweg) übernehmen
{
  const drinks = JSON.parse(fs.readFileSync(new URL('../drinks.json', import.meta.url), 'utf8'));
  const byId = Object.fromEntries(drinks.map((d) => [d.id, d]));
  const r = (title, asin = 'B000000001') => ({ asin, title, price: 15 });
  const zero = byId['coca-cola-zero'];
  assert.equal(findMatches(zero, [r('Coca-Cola Zero Sugar, Einweg Dosen, 24 x 330 ml')]).length, 1);
  for (const t of ['Coca-Cola Zero Sugar 24 x 0,33 l Glasflasche', 'Coca-Cola Zero Sugar, 24 x 0,33 l Mehrweg',
    'Coca-Cola Zero Sugar PET-Flasche 24 x 0,33 l', 'Coca-Cola Zero 24 x 330 ml Glas']) {
    assert.equal(findMatches(zero, [r(t)]).length, 0, t);
  }
  assert.equal(findMatches(byId['veltins-remix-cola-orange-zero'], [r('VELTINS Remix Cola-Orange Zero 24 x 0,33 l Flasche')]).length, 0);
  // Pfanner gibt es im Karton – dort gilt die Dosen-Regel nicht
  assert.equal(findMatches(byId['pfanner-eistee-pfirsich-zero'], [r('Pfanner Eistee Pfirsich Zero 8 x 750 ml Karton')]).length, 1);
  console.log('Dosen statt Flaschen ok ✔');
}

// Automatisch mitverfolgte günstigere Angebote: höchstens 3, nicht lieferbare fliegen nach 3 Tagen raus
import { pruneAlts } from './lib.mjs';
{
  const now = Date.parse('2026-12-20T06:00:00Z');
  const u = (a) => `https://www.amazon.de/dp/B00000000${a}`;
  const d = { offers: [
    { url: u(1), auto: true },                 // Hauptartikel – bleibt immer
    { url: u(2) },                             // selbst eingetragen – bleibt immer
    { url: u(3), auto: true, alt: true },      // 19,99
    { url: u(4), auto: true, alt: true },      // 21,00
    { url: u(5), auto: true, alt: true },      // 18,50
    { url: u(6), auto: true, alt: true },      // 23,00 → zu viele, teuerstes fliegt
    { url: u(7), auto: true, alt: true },      // seit 5 Tagen nicht lieferbar → fliegt
    { url: u(8), auto: true, alt: true },      // noch ohne Preis → bei zu vielen als Erstes raus
  ] };
  const ok = (total) => ({ status: 'ok', total, since: '2026-12-10T06:00:00Z', lastOk: '2026-12-20T05:00:00Z' });
  const offers = {
    'amazon:B000000001': { status: 'unavailable', since: '2026-12-01T00:00:00Z', lastOk: '2026-12-02T00:00:00Z' },
    'amazon:B000000002': { status: 'unavailable', since: '2026-12-01T00:00:00Z' },
    'amazon:B000000003': ok(19.99), 'amazon:B000000004': ok(21), 'amazon:B000000005': ok(18.5), 'amazon:B000000006': ok(23),
    'amazon:B000000007': { status: 'unavailable', since: '2026-12-10T06:00:00Z', lastOk: '2026-12-15T06:00:00Z' },
  };
  const kept = pruneAlts(d, offers, now).map((o) => o.url.slice(-1));
  assert.deepEqual(kept, ['1', '2', '3', '4', '5']);
  // gestern noch lieferbar → bleibt
  offers['amazon:B000000007'].lastOk = '2026-12-19T06:00:00Z';
  assert.ok(pruneAlts(d, offers, now, { maxAlts: 9 }).some((o) => o.url.endsWith('7')));
  console.log('Günstigere Angebote mitverfolgen ok ✔');
}

// Händler-Bewertungen: schlecht bewertete Händler zählen nicht als bester Preis
import { sellerRating, sellerName, trustedSeller, applyTrust } from './lib.mjs';
{
  assert.equal(sellerRating('Lieferfrucht (61 % positiv)'), 61);
  assert.equal(sellerRating('Amazon'), null);
  assert.equal(sellerName('Lieferfrucht (61 % positiv)'), 'Lieferfrucht');
  assert.equal(trustedSeller('Amazon'), true);
  assert.equal(trustedSeller('IremVI (83 % positiv)'), true);
  assert.equal(trustedSeller('Getränkeland Online (77 % positiv)'), false);
  // Coca-Cola Zero von heute: günstigster Händler 61 %, erster gut bewerteter 34,49 €
  const rec = { sellers: [
    { seller: 'Lieferfrucht (61 % positiv)', price: 19.99, shipping: 0, total: 19.99 },
    { seller: 'Five-Star-Trading-Holland (78 % positiv)', price: 27.99, shipping: 0, total: 27.99 },
    { seller: 'Fooody4u GmbH', price: 34.49, shipping: 0, total: 34.49 },
  ] };
  applyTrust(rec);
  assert.deepEqual([rec.total, rec.seller, rec.untrusted, rec.cheapest], [34.49, 'Fooody4u GmbH', undefined, { total: 19.99, seller: 'Lieferfrucht (61 % positiv)' }]);
  // nur schlecht bewertete Händler: günstigster Preis, aber markiert
  const only = applyTrust({ sellers: [{ seller: 'Looksogood-eu (60 % positiv)', price: 18.9, shipping: 0, total: 18.9 }] });
  assert.deepEqual([only.total, only.untrusted, only.cheapest], [18.9, true, undefined]);
  // Amazon selbst am günstigsten: kein Hinweis
  const amz = applyTrust({ sellers: [{ seller: 'Amazon', price: 17.99, shipping: 0, total: 17.99 }, { seller: 'IremVI (83 % positiv)', price: 33.99, shipping: 0, total: 33.99 }] });
  assert.deepEqual([amz.total, amz.untrusted, amz.cheapest], [17.99, undefined, undefined]);
  // Beim Aussortieren zählen gut bewertete Angebote vor billigen schlecht bewerteten
  const u = (a) => `https://www.amazon.de/dp/B00000001${a}`;
  const d = { offers: [{ url: u(0), auto: true }, ...[1, 2, 3, 4].map((a) => ({ url: u(a), auto: true, alt: true }))] };
  const ok = (total, untrusted) => ({ status: 'ok', total, untrusted, since: '2026-12-19T06:00:00Z', lastOk: '2026-12-20T05:00:00Z' });
  const offers = { 'amazon:B000000011': ok(15, true), 'amazon:B000000012': ok(30), 'amazon:B000000013': ok(28), 'amazon:B000000014': ok(33) };
  assert.deepEqual(pruneAlts(d, offers, Date.parse('2026-12-20T06:00:00Z')).map((o) => o.url.slice(-1)), ['0', '2', '3', '4']);
  console.log('Händler-Bewertungen ok ✔');
}

// Kaufempfehlung
import { buyAdvice } from './lib.mjs';
{
  const NOW = Date.parse('2026-12-24T09:00:00Z');
  const days = (n, p, start = 13) => Array.from({ length: n }, (_, i) => ({ d: `2026-12-${String(start + i).padStart(2, '0')}`, p: typeof p === 'function' ? p(i) : p }));
  const entry = (hist, best = {}) => ({ history: hist, best: { total: hist.at(-1).p, fresh: true, lastOk: '2026-12-24T06:30:00Z', ...best } });
  // Ohne Verlauf: keine Empfehlung, aber mit Wunschpreis sofort
  const cold = entry([{ d: '2026-12-13', p: 17.99 }], { lastOk: '2026-12-13T06:30:00Z' });
  const c = buyAdvice(cold, { now: Date.parse('2026-12-13T12:00:00Z') });
  assert.equal(c.buy, false); assert.equal(c.needDays, 6); assert.equal(c.usual, null);
  const w = buyAdvice(cold, { wish: 18, now: Date.parse('2026-12-13T12:00:00Z') });
  assert.equal(w.buy, true); assert.deepEqual(w.reasons, [{ type: 'wish', wish: 18 }]);
  assert.equal(buyAdvice(cold, { wish: 17.5, now: Date.parse('2026-12-13T12:00:00Z') }).buy, false);
  // Gleichbleibender Preis: nie eine Empfehlung
  assert.equal(buyAdvice(entry(days(12, 20)), { now: NOW }).buy, false);
  // Deutlich unter dem üblichen Preis und so tief wie noch nie
  const deal = buyAdvice(entry([...days(11, 20), { d: '2026-12-24', p: 17.5 }]), { now: NOW });
  assert.equal(deal.buy, true); assert.equal(deal.usual, 20);
  assert.deepEqual(deal.reasons, [{ type: 'deal', usual: 20, save: 2.5, pct: 13 }, { type: 'low', days: 11, pct: 13 }]);
  // Nur 5–10 % günstiger, aber neuer Tiefstpreis → Empfehlung; nicht neuer Tiefstpreis → keine
  const low = buyAdvice(entry([...days(11, 20), { d: '2026-12-24', p: 18.9 }]), { now: NOW });
  assert.deepEqual(low.reasons.map((r) => r.type), ['low']);
  const notLow = buyAdvice(entry([...days(10, 20), { d: '2026-12-23', p: 18.5 }, { d: '2026-12-24', p: 18.9 }]), { now: NOW });
  assert.equal(notLow.buy, false);
  // Kleines Getränk: 10 % sind weniger als 1 € → nur als Tiefstpreis
  const small = buyAdvice(entry([...days(8, 9.5), { d: '2026-12-21', p: 8.6 }], { lastOk: '2026-12-21T06:30:00Z' }), { now: Date.parse('2026-12-21T09:00:00Z') });
  assert.deepEqual(small.reasons.map((r) => r.type), ['low']);
  // Ausreißer nach oben verschieben den üblichen Preis nicht (Median)
  const spike = buyAdvice(entry([...days(8, (i) => i === 3 ? 35 : 20), { d: '2026-12-21', p: 20 }], { lastOk: '2026-12-21T06:30:00Z' }), { now: Date.parse('2026-12-21T09:00:00Z') });
  assert.equal(spike.usual, 20); assert.equal(spike.buy, false);
  // Tage mit nur schlecht bewerteten Händlern zählen nicht als üblicher Preis
  const untrustedDays = [...days(6, 30).map((h) => ({ ...h, u: 1 })), ...days(5, 20, 19), { d: '2026-12-24', p: 19.5 }];
  const ut = buyAdvice(entry(untrustedDays), { now: NOW });
  assert.equal(ut.usual, null); assert.equal(ut.needDays, 1); assert.equal(ut.buy, false);
  // Kein Rat bei schlecht bewertetem Händler, veraltetem oder fehlendem Preis
  assert.equal(buyAdvice(entry(days(12, 15), { untrusted: true }), { wish: 99, now: NOW }), null);
  assert.equal(buyAdvice(entry(days(12, 15), { fresh: false }), { wish: 99, now: NOW }), null);
  assert.equal(buyAdvice(entry(days(12, 15), { lastOk: '2026-12-21T06:30:00Z' }), { wish: 99, now: NOW }), null);
  assert.equal(buyAdvice({ history: [], best: null }, { wish: 99 }), null);
  console.log('Kaufempfehlung ok ✔');
}

// Tagsüber etwa stündlich alle Preise neu abrufen
import { berlinHour, refreshDue } from './lib.mjs';
{
  const at = (s) => Date.parse(s);
  assert.equal(berlinHour(new Date('2026-12-14T10:30:00Z')), 11); // Winterzeit: UTC+1
  assert.equal(berlinHour(new Date('2026-07-14T10:30:00Z')), 12); // Sommerzeit: UTC+2
  assert.equal(berlinHour(new Date('2026-12-14T23:10:00Z')), 0);  // Mitternacht ist 0, nicht 24
  const noon = at('2026-12-14T11:00:00Z'); // 12 Uhr in Berlin
  assert.equal(refreshDue({ now: noon }), true); // noch nie aktualisiert
  assert.equal(refreshDue({ now: noon, lastRefresh: '2026-12-14T10:00:00Z' }), true);   // vor 60 Minuten
  assert.equal(refreshDue({ now: noon, lastRefresh: '2026-12-14T10:04:00Z' }), true);   // vor 56 Minuten (Spielraum)
  assert.equal(refreshDue({ now: noon, lastRefresh: '2026-12-14T10:30:00Z' }), false);  // vor 30 Minuten
  assert.equal(refreshDue({ now: noon, every: 0 }), false); // ausgeschaltet
  assert.equal(refreshDue({ now: noon, pauseUntil: '2026-12-14T15:00:00Z' }), false);   // Pause nach Sperre
  assert.equal(refreshDue({ now: noon, pauseUntil: '2026-12-14T10:59:00Z' }), true);    // Pause vorbei
  assert.equal(refreshDue({ now: at('2026-12-14T05:30:00Z') }), false); // 6:30 Uhr: vor 7 Uhr nicht
  assert.equal(refreshDue({ now: at('2026-12-14T06:00:00Z') }), true);  // 7:00 Uhr
  assert.equal(refreshDue({ now: at('2026-12-14T21:59:00Z') }), true);  // 22:59 Uhr
  assert.equal(refreshDue({ now: at('2026-12-14T22:00:00Z') }), false); // 23 Uhr: Nachtruhe
  console.log('Stündliche Aktualisierung ok ✔');
}

// Günstigerer, schlecht bewerteter Händler: merkt sich, dass noch Versand dazukommt
{
  const { applyTrust } = await import('./lib.mjs');
  const r = applyTrust({ sellers: [
    { seller: 'Shishamour (62 % positiv)', price: 24.9, shipping: null, total: 24.9 },
    { seller: 'Infinity Commerce s.r.o (83 % positiv)', price: 28.9, shipping: null, total: 28.9 },
  ] });
  assert.equal(r.seller, 'Infinity Commerce s.r.o (83 % positiv)'); assert.equal(r.shipping, null);
  assert.deepEqual(r.cheapest, { total: 24.9, seller: 'Shishamour (62 % positiv)', shipUnknown: true });
  console.log('Versand bei Prime ok ✔');
}

// Sonstige Artikel: kurzer Name aus dem Amazon-Titel, Kurzlinks über Weiterleitungen auflösen
import { shortTitle, resolveShort } from './lib.mjs';
{
  assert.equal(shortTitle('Coca-Cola Zero Sugar, Erfrischungsgetränk mit Cola-Geschmack, 24 x 330 ml'), 'Coca-Cola Zero Sugar');
  assert.equal(shortTitle('Diymore ESP32 Board – 3 Stück'), 'Diymore ESP32 Board');
  assert.equal(shortTitle('(Neu) Lampe'), '(Neu) Lampe');
  const long = shortTitle('Sehr langer Produktname ohne irgendein Komma der einfach immer weiter und weiter geht');
  assert.ok(long.length <= 49 && long.endsWith('…'), long);
  const hops = {
    'https://amzn.eu/d/abc': 'https://www.amazon.de/dp/B0TEST0001?ref=cm_sw_r_x&social_share=y',
    'https://amzn.eu/d/two': '/zwischenschritt',
    'https://amzn.eu/zwischenschritt': 'https://www.amazon.de/-/de/Testartikel/dp/B0TEST0002/ref=x',
  };
  const fakeFetch = async (u) => ({ headers: { get: (k) => (k === 'location' ? hops[u] ?? null : null) }, body: null });
  const r1 = await resolveShort('https://amzn.eu/d/abc', { fetchImpl: fakeFetch });
  assert.equal(offerInfo(r1).key, 'amazon:B0TEST0001');
  assert.equal(offerInfo(r1).url, 'https://www.amazon.de/dp/B0TEST0001'); // gespeichert wird nur der saubere Link
  assert.equal(offerInfo(await resolveShort('https://amzn.eu/d/two', { fetchImpl: fakeFetch })).key, 'amazon:B0TEST0002');
  assert.equal(await resolveShort('https://amzn.eu/d/kaputt', { fetchImpl: fakeFetch }), null);
  assert.equal(await resolveShort('https://amzn.eu/d/x', { fetchImpl: async () => { throw new Error('offline'); } }), null);
  console.log('Sonstige Artikel ok ✔');
}

// App-Version für die Admin-Ansicht
import { VERSION, BUILT } from './version.mjs';
assert.ok(Number.isInteger(VERSION) && VERSION > 0, 'VERSION');
assert.ok(!Number.isNaN(Date.parse(BUILT)), 'BUILT');
console.log(`App-Version ${VERSION} ok ✔`);

// Befristete Angebote
import { parseDeal } from './lib.mjs';
{
  const now = Date.parse('2026-12-27T10:00:00Z');
  const a = parseDeal('Blitzangebot -23% 12,99 € Endet in 02:30:00', now);
  assert.equal(a.label, 'Blitzangebot'); assert.equal(a.ends, '2026-12-27T12:30:00.000Z');
  assert.equal(parseDeal('Angebot Endet in 1 Tag, 03:00:00', now).ends, '2026-12-28T13:00:00.000Z');
  assert.equal(parseDeal('Endet in 2 Tagen', now).ends, '2026-12-29T10:00:00.000Z');
  assert.equal(parseDeal('Angebot gültig bis 31.12.', now).ends, '2026-12-31T22:59:00.000Z');
  assert.equal(parseDeal('Aktion endet am 3. Januar', now).ends, '2027-01-03T22:59:00.000Z');
  assert.deepEqual(parseDeal('Zeitlich begrenztes Angebot', now), { label: 'Zeitlich begrenztes Angebot' });
  assert.equal(parseDeal('GRATIS Lieferung bis 30.12. Preisangaben inkl. USt.', now), null);
  assert.equal(parseDeal('', now), null);
  console.log('Befristete Angebote ok ✔');
}
