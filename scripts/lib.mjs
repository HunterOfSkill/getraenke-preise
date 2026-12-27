// Hilfsfunktionen: Preise lesen, Packungsgrößen verstehen, Links einordnen.

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const round2 = (n) => Math.round(n * 100) / 100;

// Datum in deutscher Zeitzone als YYYY-MM-DD
export function today(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(date);
}

// Stunde (0–23) in Berlin
export function berlinHour(date = new Date()) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: 'numeric', hourCycle: 'h23' }).format(date)) % 24;
}

// Tagsüber alle bekannten Preise neu abrufen? Zwischen `from` und `to` Uhr, frühestens `every`
// Minuten nach dem letzten Abruf (5 Minuten Spielraum, weil der Pi alle 30 Minuten nachschaut),
// und nicht während einer Pause, nachdem Amazon blockiert hat.
export function refreshDue({ now = Date.now(), lastRefresh, pauseUntil, every = 60, from = 7, to = 23 } = {}) {
  if (!(every > 0)) return false;
  const h = berlinHour(new Date(now));
  if (h < from || h >= to) return false;
  if (pauseUntil && now < Date.parse(pauseUntil)) return false;
  const last = lastRefresh ? Date.parse(lastRefresh) : 0;
  return now - last >= (every - 5) * 60000;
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
  const pack = t.match(/(\d+)\s*(?:er|-er)?[\s-]*(?:pack|packung|stück|stk|dosen|flaschen|kiste|tray)/);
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
  // Getränke in Dosen: Angebote in Flaschen (Glas, PET, Mehrweg) zählen nicht
  const cansOnly = /\bdosen?\b/.test(normalize(`${d.ref || ''} ${d.search || ''}`));
  return results.filter((r) => {
    if (exclude.has(`amazon:${r.asin}`)) return false;
    const t = ' ' + normalize(r.title) + ' ';
    const has = (alts, txt = t) => alts.some((w) => txt.includes(w) || squash(txt).includes(squash(w))); // "7 UP" = "7up"
    if (!must.every((w) => has(w))) return false;
    // Die Marke muss vorne stehen – sonst rutschen Pakete wie "Pepsi Zero … & Schwip Schwap" durch
    if (must[0] && !has(must[0], t.slice(0, 32))) return false;
    if (not.some((w) => t.includes(' ' + w + ' '))) return false;
    if (cansOnly && /\b(glas|pet|mehrweg)\b|flaschen?\b/.test(t)) return false;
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

// Alle Links eines Getränks wurden automatisch gefunden und liefern seit Tagen keinen Preis
// mehr (z. B. Sonderedition ausverkauft)? Dann darf die App einen Ersatz suchen.
export function staleAuto(d, offers, now = Date.now(), days = 3) {
  const list = d.offers || [];
  if (!list.length || !list.every((o) => o.auto)) return false;
  const limit = now - days * 864e5;
  return list.every((o) => {
    const rec = offers[offerInfo(o.url)?.key];
    if (!rec || !rec.since) return false;
    const lastOk = rec.lastOk ? Date.parse(rec.lastOk) : 0;
    return lastOk < limit && Date.parse(rec.since) < limit;
  });
}

// Automatisch mitverfolgte günstigere Angebote (alt) begrenzen: Angebote, die seit Tagen
// keinen Preis liefern, fliegen raus; von den übrigen bleiben die günstigsten maxAlts.
export function pruneAlts(d, offers, now = Date.now(), { maxAlts = 3, days = 3 } = {}) {
  const limit = now - days * 864e5;
  const rec = (o) => offers[offerInfo(o.url)?.key];
  const gone = (o) => {
    const r = rec(o);
    return !!r && !!r.since && r.status !== 'ok' && (r.lastOk ? Date.parse(r.lastOk) : 0) < limit && Date.parse(r.since) < limit;
  };
  // Reihenfolge: gut bewertete Händler zuerst, dann nach Preis
  const rank = (o) => { const r = rec(o); return r?.total == null ? Infinity : r.total + (r.untrusted ? 1e6 : 0); };
  const alts = (d.offers || []).filter((o) => o.alt && !gone(o)).sort((a, b) => rank(a) - rank(b));
  const keep = new Set(alts.slice(0, maxAlts));
  return (d.offers || []).filter((o) => !o.alt || keep.has(o));
}

// ---------- Händler-Bewertungen ----------
// "Lieferfrucht (61 % positiv)" → 61. Ohne Angabe (Amazon selbst, ab 90 % oder neu): null
export function sellerRating(name) {
  const m = /\((\d+)\s*%\s*positiv\)/i.exec(name || '');
  return m ? Number(m[1]) : null;
}
export const sellerName = (name) => String(name || '').replace(/\s*\(\d+\s*%\s*positiv\)/i, '').trim();
export function trustedSeller(name, min = 80) {
  const r = sellerRating(name);
  return r == null || r >= min;
}
// Preis eines Artikels: das günstigste Angebot eines gut bewerteten Händlers. Gibt es keins,
// das günstigste überhaupt (untrusted). Ist ein schlecht bewerteter Händler günstiger, steht
// er zusätzlich in "cheapest".
export function applyTrust(rec, min = 80) {
  const list = (rec.sellers || []).filter((s) => s && s.total != null).sort((a, b) => a.total - b.total);
  if (!list.length) return rec; // andere Shops: keine Händlerliste
  const good = list.find((s) => trustedSeller(s.seller, min));
  const pick = good || list[0];
  Object.assign(rec, { price: pick.price, shipping: pick.shipping, total: pick.total, seller: pick.seller });
  if (good) delete rec.untrusted; else rec.untrusted = true;
  if (good && list[0].total < good.total - 0.01) {
    rec.cheapest = { total: list[0].total, seller: list[0].seller, ...(list[0].shipping == null ? { shipUnknown: true } : {}) };
  }
  else delete rec.cheapest;
  return rec;
}


// ---------- Kaufempfehlung ----------
// Günstig genug ist ein Preis, wenn er unter dem eigenen Wunschpreis liegt – oder, sobald die App
// die üblichen Preise kennt (eine Woche Preisverlauf), deutlich darunter bzw. so tief wie lange nicht.
// Es zählen nur Preise von gut bewerteten Händlern.
export const BUY_RULES = { minDays: 7, windowDays: 90, pct: 10, minSave: 1, lowPct: 5, maxAgeH: 48 };

const dayNum = (d) => Math.round(Date.parse(d + 'T12:00:00Z') / 864e5);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function buyAdvice(entry, { wish = null, now = Date.now(), rules = BUY_RULES } = {}) {
  const best = entry?.best;
  if (!best || best.total == null || !best.fresh || best.untrusted) return null;
  if (best.lastOk && now - Date.parse(best.lastOk) > rules.maxAgeH * 36e5) return null; // Preis zu alt
  const price = best.total;
  const hist = (entry.history || []).filter((h) => h?.d && h.p > 0);
  const last = hist.at(-1);
  // Der letzte Punkt ist der aktuelle Preis; verglichen wird mit den Tagen davor
  const prev = last ? hist.slice(0, -1).filter((h) => !h.u && dayNum(last.d) - dayNum(h.d) <= rules.windowDays) : [];
  const needDays = Math.max(0, rules.minDays - 1 - prev.length);
  const usual = needDays ? null : round2(median(prev.map((h) => h.p)));
  const reasons = [];
  if (wish > 0 && price <= wish + 0.001) reasons.push({ type: 'wish', wish });
  if (usual != null) {
    const save = round2(usual - price);
    const pct = Math.round((save / usual) * 100);
    const low = Math.min(...prev.map((h) => h.p));
    if (pct >= rules.pct && save >= rules.minSave) reasons.push({ type: 'deal', usual, save, pct });
    if (price < low - 0.005 && pct >= rules.lowPct && save >= rules.minSave / 2) {
      reasons.push({ type: 'low', days: dayNum(last.d) - dayNum(prev[0].d), pct });
    }
  }
  return { buy: reasons.length > 0, reasons, usual, needDays, since: last?.d ?? null, price };
}

export const euro = (n) => n == null ? '–' : Number(n).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });

// Grund der Kaufempfehlung in Worten (App und Benachrichtigung)
export function buyWhy(adv) {
  const t = (adv?.reasons || []).map((r) =>
    r.type === 'wish' ? `unter deinem Wunschpreis von ${euro(r.wish)}`
    : r.type === 'deal' ? `${r.pct} % unter dem üblichen Preis (${euro(r.usual)})`
    : `günstigster Preis seit ${r.days} Tagen`).join(' · ');
  return t ? t[0].toUpperCase() + t.slice(1) : t;
}

// Kurzer Name aus einem langen Amazon-Titel: bis zum ersten Komma, Gedankenstrich oder zur ersten Klammer
export function shortTitle(t, max = 48) {
  const full = String(t || '').replace(/\s+/g, ' ').trim();
  let s = full.split(/\s[-–—|]\s|,|\(|\[/)[0].trim() || full;
  if (s.length > max) s = s.slice(0, max).replace(/\s+\S*$/, '') + '…';
  return s;
}

// Kurzlinks (amzn.eu/d/…, a.co/…) auflösen, ohne die Amazon-Seite selbst zu laden:
// den Weiterleitungen folgen, bis ein Link mit Artikelnummer auftaucht
export async function resolveShort(url, { ua, max = 6, fetchImpl = globalThis.fetch } = {}) {
  let cur = url;
  for (let i = 0; i < max; i++) {
    let r;
    try { r = await fetchImpl(cur, { redirect: 'manual', headers: ua ? { 'user-agent': ua } : {} }); } catch { return null; }
    try { await r.body?.cancel?.(); } catch {}
    const loc = r.headers.get('location');
    if (!loc) return offerInfo(cur)?.key ? cur : null;
    cur = new URL(loc, cur).href;
    if (offerInfo(cur)?.key) return cur;
  }
  return null;
}

// Wie lange gilt ein Angebot? Liest Amazons Hinweise wie "Endet in 12:34:56", "Endet in 2 Tagen",
// "Angebot gültig bis 31.12." oder "Zeitlich begrenztes Angebot". Ergebnis: { ends?: ISO, label } oder null
const MONTHS = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];
export function parseDeal(text, now = Date.now()) {
  const t = String(text || '').replace(/\s+/g, ' ');
  const label = /blitzangebot/i.test(t) ? 'Blitzangebot' : /prime[- ]?(?:day[- ])?(?:deal|angebot)/i.test(t) ? 'Prime-Angebot' : 'Angebot';
  let m = /endet in:?\s*(?:(\d+)\s*(?:tagen|tage|tag|t)\b\s*,?\s*)?(\d{1,2}):(\d{2})(?::(\d{2}))?/i.exec(t);
  if (m) {
    const s = (+(m[1] || 0)) * 86400 + (+m[2]) * 3600 + (+m[3]) * 60 + (+(m[4] || 0));
    if (s > 0 && s < 40 * 86400) return { ends: new Date(now + s * 1000).toISOString(), label };
  }
  m = /endet in:?\s*(\d+)\s*(tagen|tage|tag|stunden|stunde|std|minuten|min)\b/i.exec(t);
  if (m) {
    const unit = /^t/i.test(m[2]) ? 86400 : /^(std|stu)/i.test(m[2]) ? 3600 : 60;
    return { ends: new Date(now + (+m[1]) * unit * 1000).toISOString(), label };
  }
  // Datum: "Angebot gültig bis 31.12." / "Angebot endet am 3. Januar"
  m = /(?:angebot|deal|aktion)[^.]{0,40}?(?:bis(?: zum)?|endet am)\s+(?:[a-zäöü]+,?\s+)?(\d{1,2})\.\s*(?:(\d{1,2})\.|([a-zäöü]+))\s*(\d{4})?/i.exec(t);
  if (m) {
    const month = m[2] ? +m[2] : MONTHS.indexOf((m[3] || '').toLowerCase()) + 1;
    if (month >= 1 && month <= 12) {
      const nowD = new Date(now);
      let year = m[4] ? +m[4] : nowD.getUTCFullYear();
      const end = (y) => Date.UTC(y, month - 1, +m[1], 22, 59); // 23:59 Uhr deutscher Zeit (Winter)
      if (!m[4] && end(year) < now - 864e5) year++;
      return { ends: new Date(end(year)).toISOString(), label };
    }
  }
  if (/zeitlich begrenztes angebot|blitzangebot/i.test(t)) return { label: /blitzangebot/i.test(t) ? 'Blitzangebot' : 'Zeitlich begrenztes Angebot' };
  return null;
}
