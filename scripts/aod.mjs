// Liste "Alle Angebote" von Amazon (nur für Node – lib.mjs wird auch von der App im Browser geladen)
import * as cheerio from 'cheerio';
import { priceFrom, parseEuro, parsePrice, round2, dedupeName } from './lib.mjs';

// Neuware als Einmalkauf, Preis + Versand, Verkäufer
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
