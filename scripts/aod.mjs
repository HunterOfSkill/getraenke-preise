// Liste "Alle Angebote" von Amazon (nur für Node – lib.mjs wird auch von der App im Browser geladen)
import * as cheerio from 'cheerio';
import { priceFrom, parseEuro, parsePrice, round2, dedupeName } from './lib.mjs';

// Neuware als Einmalkauf, Preis + Versand, Verkäufer.
// Der Pi ist bei Amazon nicht angemeldet und bekommt "GRATIS Lieferung für qualifizierte Erstbestellung"
// angezeigt. Für ein normales Konto stimmt das nicht: Mit Prime ist der Versand gratis, wenn Amazon
// verschickt; verschickt der Händler selbst, kostet er etwas (Betrag unbekannt -> shipping: null).
export function parseAod(html, { prime = false } = {}) {
  const $ = cheerio.load(html);
  const out = [];
  $('#aod-pinned-offer, #aod-offer').each((_, el) => {
    const e = $(el);
    // Überschrift ist z. B. "Einmaliger Kauf", "Neu", "Spar-Abo" oder "Gebraucht – Sehr gut"
    const heading = e.find('#aod-offer-heading').first().text().replace(/\s+/g, ' ').trim();
    if (/gebraucht|used|überholt|refurb|b-ware|spar-abo|\babo\b|subscribe/i.test(heading)) return;
    // Ohne Liefertermin kann man das Angebot gerade nicht bestellen: Amazon führt es dann noch in der
    // Liste, verkauft es aber nicht (so bei Amazon selbst für 13,59–15,99 €, wenn ausverkauft).
    if (!e.find('[data-csa-c-delivery-time]').toArray().some((x) => ($(x).attr('data-csa-c-delivery-time') || '').trim())) return;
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
    const del = e.find('[data-csa-c-delivery-price]').first();
    const dp = del.attr('data-csa-c-delivery-price') || '';
    const firstOrderOnly = /erstbestellung/i.test(del.attr('data-csa-c-delivery-condition') || '')
      || del.attr('data-csa-c-delivery-benefit-program-id') === 'ncp';
    const shipsFrom = e.find('#aod-offer-shipsFrom').first().text().replace(/\s+/g, ' ').trim().replace(/^versand\s*/i, '');
    const byAmazon = /^amazon\b/i.test(shipsFrom) || (!shipsFrom && !seller); // von Amazon verschickt
    let shipping;
    if (!dp || /gratis|kostenlos|free/i.test(dp)) shipping = firstOrderOnly && !(prime && byAmazon) ? null : 0;
    else shipping = parseEuro(dp) ?? parsePrice(dp) ?? null;
    out.push({ price, shipping, total: round2(price + (shipping ?? 0)), seller: seller || 'Amazon', ...(byAmazon ? { fba: true } : {}) });
  });
  const seen = new Set();
  return out
    .filter((o) => { const k = o.seller + o.total; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.total - b.total);
}
