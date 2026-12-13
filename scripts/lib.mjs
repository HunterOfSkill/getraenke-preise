import * as cheerio from 'cheerio';
// Hilfsfunktionen: Preise lesen, Packungsgrößen verstehen, Links einordnen.

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const round2 = (n) => Math.round(n * 100) / 100;

// Datum in deutscher Zeitzone als YYYY-MM-DD
export function today(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(date);
}

// "12,99 €", "1.234,56", "12.99" (JSON-LD) -> Zahl
export function parsePrice(t) {
  if (t == null) return null;
  const s = String(t).replace(/[^\d.,]/g, '');
  if (!s) return null;
  let n;
  if (/^\d+(\.\d{1,2})?$/.test(s)) n = Number(s);
  else n = Number(s.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? round2(n) : null;
}

// Findet einen Euro-Betrag in längerem Text ("Lieferung Di., 17. Dez. 3,99 €")
export function parseEuro(text) {
  if (!text) return null;
  const m = String(text).match(/(\d{1,3}(?:\.\d{3})*,\d{2})\s*€|€\s*(\d+[.,]\d{2})/);
  if (!m) return null;
  return parsePrice(m[1] || m[2]);
}

// Preis aus einem Amazon-".a-price"-Element
export function priceFrom($, el) {
  if (!el || !el.length) return null;
  const off = el.find('.a-offscreen').first().text().trim();
  if (off) return parsePrice(off);
  const whole = el.find('.a-price-whole').first().text().replace(/[^\d]/g, '');
  const frac = el.find('.a-price-fraction').first().text().replace(/[^\d]/g, '');
  return whole ? parsePrice(`${whole},${frac || '00'}`) : null;
}

const UNIT = { ml: 0.001, cl: 0.01, l: 1, liter: 1, ltr: 1 };

// "24 x 0,33 l" / "Cola Zero 1,5L 6er Pack" -> { count, each, liters }
export function parseSize(text) {
  if (!text) return null;
  const t = String(text).toLowerCase().replace(/(\d),(\d)/g, '$1.$2');
  let m = t.match(/(\d+)\s*(?:x|×)\s*(\d+(?:\.\d+)?)\s*(ml|cl|liter|ltr|l)\b/);
  if (m) {
    const count = +m[1];
    const each = +m[2] * UNIT[m[3]];
    return { count, each, liters: round3(count * each) };
  }
  m = t.match(/(\d+(?:\.\d+)?)\s*(ml|cl|liter|ltr|l)\s*(?:x|×)\s*(\d+)\b/);
  if (m) {
    const count = +m[3];
    const each = +m[1] * UNIT[m[2]];
    return { count, each, liters: round3(count * each) };
  }
  const vol = t.match(/(\d+(?:\.\d+)?)\s*(ml|cl|liter|ltr|l)\b/);
  if (!vol) return null;
  const each = +vol[1] * UNIT[vol[2]];
  const pack = t.match(/(\d+)\s*(?:er|-er)?[\s-]*(?:pack|packung|stück|stk|dosen|flaschen|kiste)/);
  const count = pack ? +pack[1] : 1;
  return { count, each, liters: round3(count * each) };
}
const round3 = (n) => Math.round(n * 1000) / 1000;

export function sameSize(a, b) {
  if (!a || !b) return false;
  return Math.abs(a.liters - b.liters) / a.liters < 0.02;
}

// Wörter eines Getränkenamens für den Vergleich mit Suchergebnissen
export function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
export function nameTokens(name) {
  return normalize(name).split(' ').filter((w) => w.length >= 2);
}

export function slugify(s) {
  return normalize(s).replace(/\s+/g, '-').slice(0, 60) || 'getraenk';
}

const AMAZON_HOSTS = /(^|\.)amazon\.(de|com|co\.uk|fr|it|es|nl|at)$/i;

export function asinFrom(url) {
  const m = String(url).match(/\/(?:dp|gp\/product|gp\/aw\/d|product)\/([A-Z0-9]{10})(?:[/?#]|$)/i);
  return m ? m[1].toUpperCase() : null;
}

// Ordnet einen Link einem Shop zu und gibt einen stabilen Schlüssel zurück
export function offerInfo(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.replace(/^www\./, '');
  if (AMAZON_HOSTS.test(host)) {
    const asin = asinFrom(u.pathname + '/');
    if (!asin) return { shop: 'amazon', key: null, url, needsResolve: true };
    return { shop: 'amazon', asin, key: `amazon:${asin}`, url: `https://www.amazon.de/dp/${asin}` };
  }
  if (/^(amzn\.(eu|to)|a\.co)$/i.test(host)) return { shop: 'amazon', key: null, url, needsResolve: true };
  const shop = host.includes('joybuy') ? 'joybuy' : host.split('.').slice(-2, -1)[0] || host;
  const clean = u.origin + u.pathname;
  return { shop, key: `${shop}:${hash(clean)}`, url: clean };
}

function hash(s) {
  let h = 5381;
  for (const c of s) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
}

// Tagesgenauer Eintrag im Preisverlauf (gleicher Tag wird überschrieben)
export function upsertHistory(hist, day, price, max = 400) {
  if (price == null) return hist;
  const last = hist[hist.length - 1];
  if (last && last.d === day) last.p = price;
  else hist.push({ d: day, p: price });
  while (hist.length > max) hist.shift();
  return hist;
}

export const SHOP_NAMES = { amazon: 'Amazon', joybuy: 'Joybuy' };

// Passt ein Suchergebnis zum Getränk? (alle Pflichtwörter, keine Ausschlusswörter, gleiche Packungsgröße)
// Werbe-Vorsätze aus Amazon-Titeln entfernen ("Gesponserte Anzeige – …")
export function cleanTitle(s) {
  return String(s || '')
    .replace(/^\s*(?:gesponsert\w*|anzeige)(?:[\s:–—-]+(?:gesponsert\w*|anzeige))*[\s:–—-]*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// "LieferfruchtLieferfrucht" -> "Lieferfrucht" (Amazon hat manche Felder doppelt im HTML)
export function dedupeName(s) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  const h = t.length / 2;
  return Number.isInteger(h) && h > 0 && t.slice(0, h) === t.slice(h) ? t.slice(h).trim() : t;
}

// Passt ein Suchergebnis zum Getränk? (Pflichtwörter, Ausschlusswörter, Packungsgröße, Marke vorne)
export function findMatches(d, results, { exclude = new Set(), cheaperThan = null } = {}) {
  // Suchwörter; "a|b" heißt: a oder b muss vorkommen
  const must = (d.match && d.match.length ? d.match : nameTokens(d.name)).map((w) => String(w).split('|').map(normalize));
  const not = (d.exclude || []).map(normalize);
  const size = parseSize(d.size || d.name);
  const squash = (s) => s.replace(/ /g, '');
  return results.filter((r) => {
    if (exclude.has(`amazon:${r.asin}`)) return false;
    const t = ' ' + normalize(r.title) + ' ';
    const has = (alts, txt = t) => alts.some((w) => txt.includes(w) || squash(txt).includes(squash(w))); // "7 UP" = "7up"
    if (!must.every((w) => has(w))) return false;
    // Die Marke muss vorne stehen – sonst rutschen Pakete wie "Pepsi Zero … & Schwip Schwap" durch
    if (must[0] && !has(must[0], t.slice(0, 32))) return false;
    if (not.some((w) => t.includes(' ' + w + ' '))) return false;
    if (size && !sameSize(size, parseSize(r.title))) return false;
    if (cheaperThan != null) return r.price != null && r.price < cheaperThan - 0.01;
    return true;
  });
}

// Wie ähnlich sind zwei Titel? (Anteil gemeinsamer Wörter, 0..1)
export function similarity(a, b) {
  const A = new Set(nameTokens(a));
  const B = new Set(nameTokens(b));
  if (!A.size || !B.size) return 0;
  let same = 0;
  for (const w of A) if (B.has(w)) same++;
  return same / (A.size + B.size - same);
}

// Passende Ergebnisse, das ähnlichste zum gespeicherten Artikelnamen (ref) zuerst
export function rankMatches(d, results, opts) {
  const ref = d.ref || `${d.name} ${d.size || ''}`;
  return findMatches(d, results, opts)
    .map((r, i) => ({ r, i, score: similarity(ref, r.title) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map(({ r, score }) => ({ ...r, score }));
}

// Liste "Alle Angebote" von Amazon lesen: Neuware als Einmalkauf, Preis + Versand, Verkäufer
export function parseAod(html) {
  const $ = cheerio.load(html);
  const out = [];
  $('#aod-pinned-offer, #aod-offer').each((_, el) => {
    const e = $(el);
    // Überschrift ist z. B. "Einmaliger Kauf", "Neu", "Spar-Abo" oder "Gebraucht – Sehr gut"
    const heading = e.find('#aod-offer-heading').first().text().replace(/\s+/g, ' ').trim();
    if (/gebraucht|used|überholt|refurb|b-ware|spar-abo|\babo\b|subscribe/i.test(heading)) return;
    const price = priceFrom($, e.find('.a-price.apex-pricetopay-value').first())
      ?? priceFrom($, e.find('.a-price:not(.a-text-price)').first());
    if (price == null) return;
    const sold = e.find('#aod-offer-soldBy').first();
    // Händlername: Link zur Händlerseite; bei Amazon selbst steht der Name ohne Link
    // (der Link daneben ist dann "Rücknahmerichtlinien")
    const noName = /rücknahme|rückgabe|return|bewertung|positiv|sterne|verkäufer/i;
    const link = sold.find('a').toArray().find((a) => /seller=|\/gp\/aag\/|merch_name/i.test($(a).attr('href') || ''));
    let seller = dedupeName(link ? $(link).text() : sold.find('.a-col-right span, .a-col-right a').toArray()
      .map((x) => $(x).text().replace(/\s+/g, ' ').trim()).find((t) => t && !noName.test(t)) || '');
    const positive = (sold.text().match(/(\d+)\s*%\s*positiv/i) || [])[1];
    if (seller && positive && +positive < 90) seller += ` (${positive} % positiv)`;
    const dp = e.find('[data-csa-c-delivery-price]').first().attr('data-csa-c-delivery-price') || '';
    const shipping = !dp || /gratis|kostenlos|free/i.test(dp) ? 0 : (parseEuro(dp) ?? parsePrice(dp) ?? 0);
    out.push({ price, shipping, total: round2(price + shipping), seller: seller || 'Amazon' });
  });
  const seen = new Set();
  return out
    .filter((o) => { const k = o.seller + o.total; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.total - b.total);
}
