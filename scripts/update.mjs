// Holt die aktuellen Preise aller Getränke und schreibt data/prices.json.
//   node scripts/update.mjs              -> alle Getränke (einmal am Tag auch Suche nach günstigeren Angeboten)
//   node scripts/update.mjs --search     -> Suche nach günstigeren Angeboten erzwingen
//   node scripts/update.mjs --only <id>  -> nur ein Getränk
//   node scripts/update.mjs --new        -> nur neu eingetragene Getränke/Links (schnell, für häufige Läufe);
//                                           tagsüber etwa stündlich zusätzlich alle bekannten Preise neu
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cheerio from 'cheerio';
import {
  parsePrice, parseEuro, priceFrom, parseSize, sameSize, nameTokens, normalize,
  offerInfo, upsertHistory, today, sleep, round2, findMatches, rankMatches, cleanTitle, dedupeName, staleAuto, pruneAlts, applyTrust, trustedSeller,
  refreshDue, shortTitle, resolveShort, parseDeal,
} from './lib.mjs';
import { parseAod } from './aod.mjs';
import { VERSION } from './version.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const forceSearch = args.includes('--search');
const newOnly = args.includes('--new');
const log = (...a) => console.log(...a);

const config = JSON.parse(await fs.readFile(path.join(ROOT, 'config.json'), 'utf8'));
const minRating = Number(config.minBewertung ?? 80); // Händler darunter zählen nicht als bester Preis
const PRIME = config.prime === true; // mit Prime: Versand gratis, wenn Amazon verschickt
const drinksFile = path.join(ROOT, 'drinks.json');
const drinks = JSON.parse(await fs.readFile(drinksFile, 'utf8'));
const dataFile = path.join(ROOT, 'data', 'prices.json');
let data;
try { data = JSON.parse(await fs.readFile(dataFile, 'utf8')); } catch { data = {}; }
data.offers ||= {};
data.drinks ||= {};

const day = today();
data.searchTried ||= {};
data.altSearched ||= {};
data.dropped ||= {}; // aussortierte Angebote: 14 Tage nicht wieder aufnehmen
// Ändern sich die Regeln für den besten Preis, rechnet der nächste Lauf alles neu (ohne neu abzurufen)
const RULES = 3; // 3: Preise nur von schlecht bewerteten Händlern im Verlauf markieren
const rulesChanged = data.rules !== RULES;
delete data.suggestions; // früher Vorschläge zum Übernehmen – jetzt wird automatisch mitverfolgt

// Tagsüber (7–23 Uhr) ruft ein --new-Lauf etwa jede Stunde auch alle bekannten Preise neu ab –
// sonst fallen kurze Angebote und ausverkaufte Artikel erst am nächsten Morgen auf.
// Gesucht wird dabei nicht zusätzlich. Hat Amazon zuletzt blockiert, pausiert das (Captchas werden nie umgangen).
const startedAt = new Date().toISOString();
const PAUSE_HOURS = 6;
// Ändert sich, wie die Angebote gelesen werden, ruft der nächste Lauf einmal alles neu ab (auch nachts)
const PARSER = 2; // 2: Angebote ohne Liefertermin zählen nicht
const paused = !!data.pauseUntil && Date.now() < Date.parse(data.pauseUntil);
const refresh = newOnly && !only && !paused && (data.parser !== PARSER || refreshDue({
  lastRefresh: data.lastRefresh, pauseUntil: data.pauseUntil, every: Number(config.preiseAlleMinuten ?? 60),
}));
const quick = newOnly && !refresh; // nur neu eingetragene Getränke/Links

// Welche Getränke werden in diesem Lauf bearbeitet?
const needsWork = (d) => {
  if (!(d.offers || []).length) return data.searchTried[d.id] !== day; // ohne Link: höchstens 1 Suchversuch pro Tag
  return d.offers.some((o) => { const k = offerInfo(o.url)?.key; return !k || !data.offers[k] || data.offers[k].refresh; });
};
// Sonstige Artikel (keine Getränke, "extra") werden nur über ihre Links verfolgt – ohne Suche nach Alternativen
const altDue = (d) => !d.extra && !d.linkOnly && (d.offers || []).length > 0 && (forceSearch || data.altSearched[d.id] !== day);
const targets = new Set(drinks.filter((d) => (!only || d.id === only) && (!quick || rulesChanged || needsWork(d) || altDue(d))).map((d) => d.id));
if (quick && !targets.size) process.exit(3); // nichts zu tun
if (refresh) log(data.parser !== PARSER ? '⏱ Neue Leseregel: alle Preise einmal neu abrufen' : '⏱ Tagsüber-Aktualisierung: alle Preise neu abrufen');

// ---------- Browser ----------
const { chromium } = await import('playwright');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const browser = await chromium.launch({
  args: ['--disable-blink-features=AutomationControlled', '--disable-dev-shm-usage'],
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
const context = await browser.newContext({
  locale: 'de-DE',
  timezoneId: 'Europe/Berlin',
  userAgent: UA,
  viewport: { width: 1366, height: 900 },
  extraHTTPHeaders: { 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.5' },
});
await context.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => undefined }));
const page = await context.newPage();
await page.route('**/*', (r) =>
  ['image', 'font', 'media'].includes(r.request().resourceType()) ? r.abort() : r.continue());

const isBlocked = (html) =>
  /validateCaptcha|Geben Sie die Zeichen unten ein|Enter the characters you see|api-services-support@amazon/i.test(html);

// ---------- Amazon ----------
let amazonReady = false;
async function amazonSetup() {
  if (amazonReady) return;
  amazonReady = true;
  try {
    await page.goto('https://www.amazon.de/', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.locator('#sp-cc-accept').click({ timeout: 4000 }).catch(() => {});
    // Lieferadresse auf deutsche PLZ setzen, sonst zeigt Amazon evtl. keine Preise (Server stehen in den USA)
    await page.locator('#nav-global-location-popover-link').click({ timeout: 8000 });
    await page.locator('#GLUXZipUpdateInput').fill(String(config.plz || '10115'), { timeout: 8000 });
    await page.locator('#GLUXZipUpdate').click({ timeout: 5000 });
    await sleep(2500);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const loc = (await page.locator('#glow-ingress-line2').textContent({ timeout: 5000 }).catch(() => '')) || '';
    log('Amazon Lieferort:', loc.trim() || '(unbekannt)');
  } catch (e) {
    log('Amazon: Lieferort setzen fehlgeschlagen:', e.message.split('\n')[0]);
  }
}

const AOD_URLS = (asin) => [
  `https://www.amazon.de/gp/product/ajax/aodAjaxMain/?asin=${asin}&pc=dp&experienceId=aodAjaxMain`,
  `https://www.amazon.de/gp/aod/ajax/?asin=${asin}&pc=dp&experienceId=aodAjaxMain`,
];

async function scrapeAmazon(asin) {
  await amazonSetup();
  const url = `https://www.amazon.de/dp/${asin}`;
  const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(1200);
  const html = await page.content();
  if (isBlocked(html)) return { status: 'blocked' };
  if (resp && resp.status() === 404) return { status: 'notfound' };
  const $ = cheerio.load(html);
  const title = $('#productTitle').first().text().trim();
  const img = $('#landingImage').first();
  const image = img.attr('data-old-hires') || img.attr('src') || $('#imgTagWrapperId img').first().attr('src') || null;

  const buybox =
    priceFrom($, $('#corePrice_feature_div .a-price').first()) ??
    priceFrom($, $('#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price)').first()) ??
    priceFrom($, $('#apex_desktop .a-price:not(.a-text-price)').first()) ??
    parsePrice($('#price_inside_buybox').first().text());
  // Befristetes Angebot? (gilt für das Hauptangebot auf der Produktseite)
  const dealText = $('#dealBadge_feature_div, #dealBadgeSupportingText, #corePriceDisplay_desktop_feature_div, #corePrice_feature_div, #apex_desktop, #promoPriceBlockMessage_feature_div, #dealsAccordionRow, #gb-tag-container').text();
  const deal = buybox != null ? parseDeal(dealText) : null;
  const buyboxSeller = dedupeName(
    $('#sellerProfileTriggerId').first().text() ||
    $('#merchantInfoFeature_feature_div .offer-display-feature-text-message').first().text() ||
    '',
  );

  // Alle Verkäufer aus der Liste "Alle Angebote"
  let offers = [];
  let via = 'alle Angebote';
  let ajaxHtml = '';
  for (const u of AOD_URLS(asin)) {
    try {
      const r = await context.request.get(u, { headers: { 'x-requested-with': 'XMLHttpRequest', referer: url }, timeout: 30000 });
      ajaxHtml = await r.text();
      if (!isBlocked(ajaxHtml)) offers = parseAod(ajaxHtml, { prime: PRIME });
      if (offers.length) break;
    } catch (e) {
      log('  AOD-Fehler:', e.message.split('\n')[0]);
    }
  }
  if (!offers.length) {
    await saveAodDebug(asin, $, ajaxHtml);
    if (buybox != null) {
      const fromAmazon = /^amazon/i.test(buyboxSeller || 'Amazon');
      offers = [{ price: buybox, shipping: fromAmazon && PRIME ? 0 : null, total: buybox, seller: buyboxSeller || 'Amazon' }];
      via = 'nur Hauptangebot';
    }
  }
  if (DEBUG_ASINS.has(asin)) await saveAsinDebug(asin, $, ajaxHtml, offers, buybox, buyboxSeller);
  if (!title && !offers.length) return { status: 'error', error: 'Seite nicht erkannt' };
  if (!offers.length) return { status: 'unavailable', title, image };
  return { status: 'ok', title, image, offers, via, ...(deal ? { deal: { ...deal, price: buybox } } : {}) };
}

// Fehlersuche für einzelne Artikel (debugAsins in config.json): einmal speichern, wenn Amazon selbst anbietet
const DEBUG_ASINS = new Set(config.debugAsins || []);
async function saveAsinDebug(asin, $, ajaxHtml, offers, buybox, buyboxSeller) {
  log(`  [Fehlersuche] Hauptangebot auf der Produktseite: ${buybox ?? '–'} € (${buyboxSeller || '?'})`);
  if (!offers.some((o) => /^amazon$/i.test(o.seller))) return;
  const file = path.join(ROOT, 'data', 'debug', `${asin}.html`);
  if (await fs.access(file).then(() => true, () => false)) return;
  const box = ['#desktop_buybox', '#buybox', '#apex_desktop', '#availability', '#corePrice_feature_div']
    .map((s) => `<!-- ${s} -->\n${$.html($(s).first()) || '(fehlt)'}`).join('\n');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `<!-- ${asin} ${new Date().toISOString()} | Produktseite: -->\n${box.slice(0, 300000)}\n<!-- Alle Angebote: -->\n${ajaxHtml.slice(0, 300000)}\n`);
  log(`  [Fehlersuche] Seite gespeichert: data/debug/${asin}.html`);
}

// Einmal pro Lauf den Teil "Alle Angebote" speichern, falls er nicht gelesen werden konnte
let aodDebugSaved = false;
async function saveAodDebug(asin, $, ajaxHtml) {
  const file = path.join(ROOT, 'data', 'debug', 'alle-angebote.html');
  if (aodDebugSaved || await fs.access(file).then(() => true, () => false)) return; // nur ein Beispiel behalten
  aodDebugSaved = true;
  const panel = $.html($('#aod-container, #all-offers-display').first()) || '(kein Angebots-Fenster auf der Seite)';
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `<!-- ${asin} | Seite: -->\n${panel.slice(0, 300000)}\n<!-- Abfrage: -->\n${ajaxHtml.slice(0, 300000)}\n`);
  log('  (Alle-Angebote-Teil zur Fehlersuche gespeichert: data/debug/alle-angebote.html)');
}

let debugSaved = 0;
async function saveDebug(name, html) {
  if (debugSaved >= 2) return;
  debugSaved++;
  const dir = path.join(ROOT, 'data', 'debug');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name + '.html'), html);
  log(`  (Seite zur Fehlersuche gespeichert: data/debug/${name}.html)`);
}

async function searchAmazon(query) {
  await amazonSetup();
  await page.goto(`https://www.amazon.de/s?k=${encodeURIComponent(query)}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(1500);
  const html = await page.content();
  if (isBlocked(html)) { await saveDebug('blockiert', html); return null; }
  const $ = cheerio.load(html);
  const out = [];
  const raw = $('div[data-component-type="s-search-result"]');
  raw.each((_, el) => {
    const e = $(el);
    const asin = e.attr('data-asin');
    const h2 = e.find('h2').first();
    const title = cleanTitle(h2.attr('aria-label') || e.find('[data-cy="title-recipe"]').text() || h2.text() || '');
    const price = priceFrom($, e.find('.a-price:not(.a-text-price)').first());
    if (asin && title) out.push({ asin, title, price, image: e.find('img.s-image').attr('src') || null });
  });
  log(`  Amazon-Seite: „${$('title').text().trim().slice(0, 60)}“ – ${raw.length} Ergebnisse, ${out.filter((r) => r.price != null).length} mit Preis`);
  if (!out.length) await saveDebug('suche-leer', html);
  return out; // auch Ergebnisse ohne Preis (z. B. gerade nicht lieferbar)
}

const searchQuery = (d) => d.search || `${d.name} ${d.size || ''}`.trim();

// ---------- Andere Shops (Joybuy usw.) ----------
async function scrapeGeneric(url) {
  const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
  if (resp && resp.status() === 404) return { status: 'notfound' };
  const html = await page.content();
  if (/captcha/i.test(html) && html.length < 20000) return { status: 'blocked' };
  const $ = cheerio.load(html);
  let title = null, image = null, price = null, outOfStock = false;

  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    const type = [].concat(n['@type'] || []);
    if (type.includes('Product')) {
      title ||= n.name;
      image ||= Array.isArray(n.image) ? (typeof n.image[0] === 'string' ? n.image[0] : n.image[0]?.url) : (typeof n.image === 'string' ? n.image : n.image?.url);
      for (const o of [].concat(n.offers || [])) {
        const p = parsePrice(o.price ?? o.lowPrice);
        if (p != null && (price == null || p < price)) price = p;
        if (/OutOfStock|SoldOut/i.test(o.availability || '')) outOfStock = true;
      }
    }
    if (n['@graph']) walk(n['@graph']);
  };
  $('script[type="application/ld+json"]').each((_, s) => { try { walk(JSON.parse($(s).text())); } catch {} });

  price ??= parsePrice($('meta[property="product:price:amount"]').attr('content'))
    ?? parsePrice($('meta[property="og:price:amount"]').attr('content'))
    ?? parsePrice($('[itemprop="price"]').attr('content'));
  title ||= $('meta[property="og:title"]').attr('content') || $('h1').first().text().trim() || $('title').text().trim();
  image ||= $('meta[property="og:image"]').attr('content') || null;

  if (price == null) {
    // Letzter Versuch: sichtbares Element mit "price" in der Klasse
    const texts = await page.evaluate(() =>
      [...document.querySelectorAll('[class*="price" i]')]
        .filter((e) => e.offsetParent && /\d[.,]\d{2}/.test(e.textContent) && e.textContent.length < 40)
        .slice(0, 5).map((e) => e.textContent));
    for (const t of texts) { price = parseEuro(t) ?? parsePrice(t); if (price != null) break; }
  }
  if (price == null) return { status: outOfStock ? 'unavailable' : 'error', title, image, error: 'Kein Preis gefunden' };
  if (outOfStock) return { status: 'unavailable', title, image };
  return { status: 'ok', title, image, offers: [{ price, shipping: null, total: price, seller: null }] };
}

// Kurzlinks wie amzn.eu/d/xyz auflösen
async function resolveUrl(url) {
  const real = await resolveShort(url, { ua: UA }); // nur den Weiterleitungen folgen
  if (real) return real;
  try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }); return page.url(); } catch { return url; }
}

// ---------- Ablauf ----------
let changedDrinks = false;
let blockedCount = 0;
let okCount = 0;

// Getränke ohne Link: passenden Amazon-Artikel suchen und automatisch übernehmen.
// Gesucht wird zuerst mit dem genauen Artikelnamen (ref), dann mit dem kurzen Suchbegriff.
// Übernommen wird das Ergebnis, das dem Artikelnamen am ähnlichsten ist; günstigere
// Angebote aus derselben Suche werden gleich mitverfolgt.
// Liefern automatisch gefundene Links seit Tagen keinen Preis mehr, wird ein Ersatz gesucht.
for (const d of drinks) {
  if (!targets.has(d.id) || ((d.extra || d.linkOnly) && !d.ref)) continue; // Sonstiges nur suchen, wenn ein Artikelname hinterlegt ist
  const stale = staleAuto(d, data.offers);
  if ((d.offers || []).length && !stale) continue;
  if (data.searchTried[d.id] === day && (stale || newOnly)) continue;
  data.searchTried[d.id] = day;
  if (stale) log(`\n♻ ${d.name}: gespeicherter Artikel seit Tagen ohne Preis – suche Ersatz`);
  const queries = [...new Set([d.ref, searchQuery(d)].filter(Boolean))];
  let ranked = [];
  for (const q of queries) {
    log(`\n🔎 ${stale ? 'Ersatz' : 'Kein Link'} für ${d.name} – suche: ${q}`);
    let results = null;
    try { results = await searchAmazon(q); } catch (e) { log('  Suche fehlgeschlagen:', e.message.split('\n')[0]); }
    await sleep(3000 + Math.random() * 3000);
    if (!results) { log('  Suche blockiert'); blockedCount++; continue; }
    ranked = rankMatches(d, results);
    if (ranked.length) break;
    results.slice(0, 4).forEach((r) => log(`    · ${r.title.slice(0, 90)} – ${r.price ?? 'kein Preis'} €`));
    log('  nichts Passendes gefunden');
  }
  if (!ranked.length) continue;
  const m = ranked[0];
  if (stale && d.offers.some((o) => offerInfo(o.url)?.asin === m.asin)) { log('  derselbe Artikel – bleibt'); continue; }
  d.offers = [{ url: `https://www.amazon.de/dp/${m.asin}`, auto: true }];
  changedDrinks = true;
  log(`  ➜ übernommen: ${m.title.slice(0, 80)} (${m.asin}, ${m.price ?? 'kein Preis'} €, Ähnlichkeit ${Math.round(m.score * 100)} %)`);
  const alts = ranked.slice(1)
    .filter((r) => r.price != null && (m.price == null || r.price < m.price - 0.01))
    .sort((a, b) => a.price - b.price).slice(0, 2);
  for (const a of alts) {
    d.offers.push({ url: `https://www.amazon.de/dp/${a.asin}`, auto: true, alt: true });
    log(`    + günstigeres Angebot mitverfolgt: ${a.title.slice(0, 70)} – ${a.price} €`);
  }
  data.altSearched[d.id] = day; // die Suche gerade zählt schon als tägliche Suche
}

// Einmal am Tag: nach günstigeren Angeboten desselben Getränks suchen (gleiche Sorte und
// Packungsgröße) und sie automatisch mitverfolgen – ohne dass jemand etwas eintragen muss.
for (const d of drinks) {
  if (!targets.has(d.id) || !altDue(d)) continue;
  data.altSearched[d.id] = day;
  const query = searchQuery(d);
  log(`\n🔎 Günstigere Angebote für ${d.name} – suche: ${query}`);
  let results = null;
  try { results = await searchAmazon(query); } catch (e) { log('  Suche fehlgeschlagen:', e.message.split('\n')[0]); }
  await sleep(3000 + Math.random() * 3000);
  if (!results) { log('  Suche blockiert'); blockedCount++; continue; }
  // Vergleichspreis: der beste Preis eines gut bewerteten Händlers – oder ein neuer Link, dessen
  // Preis noch nicht abgerufen ist, mit seinem Suchpreis. Gibt es nur schlecht bewertete Händler,
  // zählt jedes passende Angebot (vielleicht verkauft es ein besserer Händler).
  const own = new Set((d.offers || []).map((o) => offerInfo(o.url)?.key).filter(Boolean));
  const cur = data.drinks[d.id]?.best;
  const best = Math.min(cur && !cur.untrusted ? cur.total : Infinity,
    ...results.filter((r) => r.price != null && own.has(`amazon:${r.asin}`) && !data.offers[`amazon:${r.asin}`]).map((r) => r.price));
  const trackedNow = new Set(drinks.flatMap((x) => (x.offers || []).map((o) => offerInfo(o.url)?.key).filter(Boolean)));
  for (const [asin, when] of Object.entries(data.dropped)) if (Date.parse(day) - Date.parse(when) < 14 * 864e5) trackedNow.add(`amazon:${asin}`);
  const found = findMatches(d, results.filter((r) => r.price != null), { exclude: trackedNow, cheaperThan: Number.isFinite(best) ? best : null })
    .sort((a, b) => a.price - b.price).slice(0, 2);
  for (const m of found) {
    d.offers.push({ url: `https://www.amazon.de/dp/${m.asin}`, auto: true, alt: true });
    changedDrinks = true;
    log(`  + mitverfolgt: ${m.title.slice(0, 70)} – ${m.price} €`);
  }
  if (!found.length) log(`  nichts Günstigeres als ${Number.isFinite(best) ? best.toFixed(2) + ' €' : 'bisher'}`);
}

for (const d of drinks) {
  if (!targets.has(d.id)) continue;
  log(`\n▶ ${d.name}`);

  for (const o of d.offers || []) {
    let info = offerInfo(o.url);
    if (info?.needsResolve) {
      const real = await resolveUrl(o.url);
      info = offerInfo(real);
      if (info?.key) { o.url = info.url; changedDrinks = true; }
    }
    if (!info?.key) { log('  ✗ Link nicht erkannt:', o.url); continue; }
    if (quick && data.offers[info.key] && !data.offers[info.key].refresh) continue; // schon bekannt

    let res;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        res = info.shop === 'amazon' ? await scrapeAmazon(info.asin) : await scrapeGeneric(info.url);
      } catch (e) {
        res = { status: 'error', error: e.message.split('\n')[0] };
      }
      if (res.status !== 'blocked' && res.status !== 'error') break;
      await sleep(8000 + Math.random() * 5000);
    }
    if (res.status === 'blocked') blockedCount++;

    const rec = (data.offers[info.key] ||= { history: [] });
    rec.since ||= new Date().toISOString(); // seit wann der Link beobachtet wird
    Object.assign(rec, { shop: info.shop, url: info.url, checked: new Date().toISOString(), status: res.status });
    delete rec.refresh;
    if (res.title) rec.title = res.title;
    if (res.image) rec.image = res.image;
    if (res.status === 'ok') { if (res.deal) rec.deal = res.deal; else delete rec.deal; }
    if (res.deal) log(`  ⏰ ${res.deal.label}${res.deal.ends ? ' bis ' + new Date(res.deal.ends).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' }) : ''} (${res.deal.price} €)`);
    if (d.autoName && res.title) { // Name noch offen (z. B. nur ein Link eingetragen): kurz aus dem Artikeltitel
      d.name = shortTitle(res.title);
      delete d.autoName;
      changedDrinks = true;
      log(`  Name übernommen: ${d.name}`);
    }
    if (res.status === 'ok') {
      const top = res.offers[0];
      // die 10 günstigsten Angebote merken – und das günstigste gut bewertete, falls es weiter hinten steht
      const keep = res.offers.slice(0, 10);
      const firstGood = res.offers.find((o) => trustedSeller(o.seller, minRating));
      if (firstGood && !keep.includes(firstGood)) keep.push(firstGood);
      Object.assign(rec, {
        price: top.price, shipping: top.shipping, total: top.total, seller: top.seller,
        sellers: keep, lastOk: rec.checked,
      });
      applyTrust(rec, minRating);
      upsertHistory(rec.history, day, rec.total);
      okCount++;
      log(`  ✓ ${info.shop}: ${rec.total.toFixed(2)} €${rec.shipping == null ? ' + Versand' : ''} ${rec.seller ? '(' + rec.seller + ')' : ''}${rec.untrusted ? ' ⚠ nur schlecht bewertete Händler' : ''}` +
        `${rec.cheapest ? ` · günstiger: ${rec.cheapest.total.toFixed(2)} € (${rec.cheapest.seller})` : ''} – ${res.offers.length} Angebot(e)${res.via ? ' [' + res.via + ']' : ''}`);
    } else {
      log(`  ✗ ${info.shop}: ${res.status}${res.error ? ' – ' + res.error : ''}`);
    }
    await sleep(2500 + Math.random() * 3500);
  }
}

// Mitverfolgte Alternativen begrenzen (nicht mehr lieferbar / zu viele)
for (const d of drinks) {
  if (!targets.has(d.id)) continue;
  const keep = pruneAlts(d, data.offers);
  if (keep.length !== (d.offers || []).length) {
    for (const o of d.offers) if (!keep.includes(o)) { const a = offerInfo(o.url)?.asin; if (a) data.dropped[a] = day; }
    log(`  ${d.name}: ${d.offers.length - keep.length} Angebot(e) nicht mehr mitverfolgt`);
    d.offers = keep;
    changedDrinks = true;
  }
}

// Bestpreis pro Getränk
function computeDrink(d) {
  const size = d.extra || d.group ? null : parseSize(d.size || d.name); // kein Preis pro Liter für sonstige Artikel
  const cands = [];
  for (const o of d.offers || []) {
    const info = offerInfo(o.url);
    const rec = info?.key && data.offers[info.key];
    if (!rec) continue;
    applyTrust(rec, minRating);
    const last = rec.history?.at(-1);
    if (rec.status === 'ok' && last?.d === day) last.p = rec.total; // heutiger Punkt = aktueller Preis
    if (rec.total == null) continue;
    if (rec.status === 'unavailable' || rec.status === 'notfound') continue;
    cands.push({ key: info.key, rec });
  }
  // gut bewertete Händler zuerst, dann nach Preis
  cands.sort((a, b) => (a.rec.untrusted ? 1 : 0) - (b.rec.untrusted ? 1 : 0) || a.rec.total - b.rec.total);
  const entry = (data.drinks[d.id] ||= { history: [] });
  const best = cands[0];
  entry.best = best ? {
    key: best.key, total: best.rec.total, shop: best.rec.shop, seller: best.rec.seller,
    fresh: best.rec.status === 'ok', lastOk: best.rec.lastOk, ...(best.rec.untrusted ? { untrusted: true } : {}),
    ...(best.rec.shipping == null ? { shipUnknown: true } : {}), // Händler verschickt selbst, Versand kommt dazu
    // Gilt der beste Preis nur befristet? (nur wenn er genau der Angebotspreis ist)
    ...(best.rec.deal && Math.abs(best.rec.deal.price - best.rec.price) < 0.02 && (!best.rec.deal.ends || Date.parse(best.rec.deal.ends) > Date.now())
      ? { deal: { label: best.rec.deal.label, ...(best.rec.deal.ends ? { ends: best.rec.deal.ends } : {}) } } : {}),
  } : null;
  // Günstiger, aber nur bei schlecht bewerteten Händlern? Dann als Hinweis merken
  let low = null;
  for (const c of cands) {
    const t = c.rec.cheapest?.total ?? c.rec.total, s = c.rec.cheapest?.seller ?? c.rec.seller;
    const unknown = c.rec.cheapest ? !!c.rec.cheapest.shipUnknown : c.rec.shipping == null;
    if (!low || t < low.total) low = { key: c.key, total: t, seller: s, ...(unknown ? { shipUnknown: true } : {}) };
  }
  if (best && !best.rec.untrusted && low && low.total < best.rec.total - 0.01) entry.cheaper = low;
  else delete entry.cheaper;
  entry.liters = size?.liters ?? null;
  if (best && best.rec.status === 'ok') {
    upsertHistory(entry.history, day, best.rec.total);
    // Preise nur von schlecht bewerteten Händlern markieren: Sie zählen nicht als "üblicher Preis"
    const pt = entry.history.at(-1);
    if (best.rec.untrusted) pt.u = 1; else delete pt.u;
  }
  entry.image = d.image || cands.map((c) => c.rec.image).find(Boolean)
    || (d.offers || []).map((o) => data.offers[offerInfo(o.url)?.key]?.image).find(Boolean) || entry.image || null;
}
for (const d of drinks) if (targets.has(d.id)) computeDrink(d);

// Aufräumen: entfernte Getränke/Links
const ids = new Set(drinks.map((d) => d.id));
const usedKeys = new Set(drinks.flatMap((d) => (d.offers || []).map((o) => offerInfo(o.url)?.key).filter(Boolean)));
for (const id of Object.keys(data.drinks)) if (!ids.has(id)) delete data.drinks[id];
for (const k of Object.keys(data.offers)) if (!usedKeys.has(k)) delete data.offers[k];

for (const [asin, when] of Object.entries(data.dropped)) if (Date.parse(day) - Date.parse(when) >= 14 * 864e5) delete data.dropped[asin];
if (!only) data.rules = RULES;
if ((!only && !newOnly) || okCount) data.updated = new Date().toISOString();
if (!only && !quick) data.lastRefresh = startedAt; // alle Preise abgerufen (morgens oder tagsüber)
if (!only && !quick && okCount && !blockedCount) data.parser = PARSER;
if (blockedCount) {
  data.pauseUntil = new Date(Date.now() + PAUSE_HOURS * 3600e3).toISOString();
  log(`⏸ Abfrage blockiert – stündliche Aktualisierung pausiert bis ${new Date(data.pauseUntil).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })} Uhr`);
} else if (okCount) delete data.pauseUntil;
data.lastRun = { at: new Date().toISOString(), blocked: blockedCount, version: VERSION }; // Version zeigt die Admin-Ansicht
await fs.mkdir(path.dirname(dataFile), { recursive: true });
await fs.writeFile(dataFile, JSON.stringify(data, null, 1) + '\n');
if (changedDrinks) await fs.writeFile(drinksFile, JSON.stringify(drinks, null, 2) + '\n');
await browser.close();
log(`\nFertig. ${blockedCount ? blockedCount + ' Abfrage(n) blockiert.' : ''}`);
