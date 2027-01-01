import { offerInfo, SHOP_NAMES, sellerRating, sellerName, buyAdvice, buyWhy, parsePrice } from './scripts/lib.mjs';
import { VERSION, BUILT } from './scripts/version.mjs';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (n) => n == null ? '–' : n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const signed = (n) => (n > 0 ? '+' : '−') + Math.abs(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const dmy = (d) => d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) : '';
const shopName = (s) => SHOP_NAMES[s] || (s ? s[0].toUpperCase() + s.slice(1) : 'Shop');
// Wann ein Preis zuletzt abgerufen wurde: heute nur die Uhrzeit (die Preise kommen tagsüber stündlich), sonst das Datum
const isToday = (ts) => !!ts && new Date(ts).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }) === todayBerlin;
const hm = (ts) => new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
const stand = (ts) => isToday(ts) ? hm(ts) : dmy(ts);

// Daten laden. strict: bei einem Fehler nichts ersetzen (beim Aktualisieren im Hintergrund)
let cfg, allDrinks, data, drinks, models = [];
async function loadData(strict = false) {
  const bust = '?t=' + Date.now();
  const get = (file, fallback) => fetch(file + bust).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }).catch((e) => { if (strict || fallback === undefined) throw e; return fallback; });
  const [c, ad, dt] = await Promise.all([get('config.json'), get('drinks.json', []), get('data/prices.json', {})]);
  dt.offers ||= {}; dt.drinks ||= {}; dt.searchTried ||= {};
  cfg = c; allDrinks = ad; data = dt;
  // Getränke mit "hideUntilFound" erst zeigen, wenn die tägliche Suche sie gefunden hat
  drinks = allDrinks.filter((d) => !d.hideUntilFound || (d.offers || []).length);
}
await loadData();

const repo = `https://github.com/${cfg.owner}/${cfg.repo}`;
const issueUrl = (tpl, params = {}) => {
  const u = new URL(`${repo}/issues/new`);
  u.searchParams.set('template', tpl);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
};
$('#add').href = $('#add2').href = issueUrl('getraenk.yml');
$('#removeLink').href = issueUrl('entfernen.yml');
$('#repoLink').href = repo;

function showStand() {
  if (data.updated) {
    const d = new Date(data.updated);
    $('#stand').textContent = `Stand: ${d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Berlin' })}, ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })} Uhr`;
  } else {
    $('#stand').textContent = 'Noch keine Preise abgerufen – das passiert automatisch, tagsüber etwa jede Stunde.';
  }
}
showStand();

// Wunschpreise stehen in drinks.json (gespeichert über ein GitHub-Formular, damit auch der Pi sie
// für Benachrichtigungen kennt). Bis der Bot sie eingetragen hat, merkt sich das Handy sie hier.
let pending = {};
try { pending = JSON.parse(localStorage.getItem('wunsch') || '{}') || {}; } catch { /* kaputt: neu anfangen */ }
for (const [id, p] of Object.entries(pending)) if (typeof p === 'number') pending[id] = { v: p, t: 0 }; // alte Version
const savePending = () => localStorage.setItem('wunsch', JSON.stringify(pending));
function wishOf(d) {
  const p = pending[d.id];
  if (p && p.v === (d.wunschpreis ?? null)) { delete pending[d.id]; savePending(); } // ist gespeichert
  return pending[d.id] ? pending[d.id].v : d.wunschpreis ?? null;
}
const wishIssue = (d, v) => issueUrl('wunschpreis.yml', {
  title: '[Wunschpreis] ' + d.name, getraenk: d.id, preis: v == null ? '' : v.toFixed(2).replace('.', ','),
});
let editing = null; // Getränk, dessen Wunschpreis gerade bearbeitet wird

// Kaufempfehlung in Worten (kurz, für den Bereich oben)
function shortWhy(a) {
  const r = (t) => a.reasons.find((x) => x.type === t);
  const deal = r('deal'), low = r('low'), wish = r('wish');
  if (deal) return `−${deal.pct} % · üblich ${eur(deal.usual)}`;
  if (low) return `Tiefstpreis seit ${low.days} Tagen`;
  return `Wunschpreis ${eur(wish.wish)} erreicht`;
}
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

// Änderung zwischen den letzten beiden Tagen im Verlauf
// Letzte echte Preisänderung (nicht nur seit gestern): z. B. ▼ −0,85 € seit dem 16.12.
function change(hist) {
  if (!hist || hist.length < 2) return null;
  const b = hist[hist.length - 1];
  for (let i = hist.length - 2; i >= 0; i--) {
    if (Math.abs(hist[i].p - b.p) >= 0.005) return { delta: Math.round((b.p - hist[i].p) * 100) / 100, since: hist[i + 1].d };
  }
  return { delta: 0, since: hist[0].d };
}
function chgHtml(c, small = false) {
  if (!c) return '';
  if (c.delta === 0) return small ? '' : `<span class="chg same">= unverändert</span>`;
  const cls = c.delta > 0 ? 'up' : 'down';
  const when = c.since === todayBerlin ? 'heute' : `seit ${dmy(c.since)}`;
  return `<span class="chg ${cls}" title="${when}">${c.delta > 0 ? '▲' : '▼'} ${signed(c.delta)}${small ? `<small>${when}</small>` : ''}</span>`;
}

// ---------- Preisverlauf ----------
// Stufenlinie: ein Preis gilt, bis eine neue Messung kommt (ein Punkt pro Tag).
const DAY = 864e5;
const tOf = (d) => Date.parse(d + 'T12:00:00Z');
const berlinDay = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }); // JJJJ-MM-TT
let todayBerlin = berlinDay();
const dayLabel = (d) => d === todayBerlin ? 'heute'
  : new Date(tOf(d)).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' });
const charts = new Map(); // Getränk-ID -> Punkte mit Lage im Diagramm (für Fadenkreuz und Tooltip)

function keepaLink(m) {
  const keys = [m.best?.key, ...m.offers.map((o) => o.info?.key)];
  const asin = keys.find((k) => k?.startsWith('amazon:'))?.slice(7);
  return asin ? `https://keepa.com/#!product/3-${asin}` : null;
}

function chart(m) {
  const h = (m.info.history || []).filter((x) => x?.d && x.p != null).slice(-120);
  if (!h.length) return '';
  const ps = h.map((x) => x.p);
  const min = Math.min(...ps), max = Math.max(...ps);
  // Kleine Schwankungen nicht aufblasen: Höhe mindestens 8 % des Preises bzw. 1 €
  const span = Math.max(max - min, max * 0.08, 1);
  const mid = (max + min) / 2, hi = mid + span / 2;
  const single = h.length === 1;
  const y = (p) => single ? 70 : 20 + ((hi - p) / span) * 60; // in % der Diagrammhöhe
  const tLast = tOf(h.at(-1).d);
  const t0 = Math.min(tOf(h[0].d), tLast - 6 * DAY); // mindestens eine Woche breit
  const x = (d) => ((tOf(d) - t0) / (tLast - t0)) * 100;
  const pts = h.map((v) => ({ ...v, x: x(v.d), y: y(v.p) }));
  charts.set(m.d.id, pts);

  const f = (n) => n.toFixed(2);
  const line = pts.map((q, i) => (i ? `H${f(q.x)}V${f(q.y)}` : `M${f(q.x)},${f(q.y)}`)).join('');
  const grid = [...new Set([max, min])].map((p) =>
    `<line x1="0" x2="100" y1="${f(y(p))}" y2="${f(y(p))}" vector-effect="non-scaling-stroke"/>`).join('');
  const ylab = single || max === min
    ? `<span style="top:${f(y(max))}%;transform:translateY(-50%)">${eur(max)}</span>`
    : `<span style="top:${f(y(max))}%;transform:translateY(-100%)">${eur(max)}</span>` +
      `<span style="top:${f(y(min))}%">${eur(min)}</span>`;
  const last = pts.at(-1);
  const keepa = keepaLink(m);
  const aria = `Preisverlauf seit ${dmy(h[0].d)}: aktuell ${eur(last.p)}` +
    (max !== min ? `, niedrigster Preis ${eur(min)}, höchster ${eur(max)}` : ', bisher unverändert');
  return `<figure class="chart${single ? ' single' : ''}">
      <figcaption><span>Preisverlauf</span>${keepa ? `<a href="${esc(keepa)}" target="_blank" rel="noopener">Älterer Verlauf: Keepa ↗</a>` : ''}</figcaption>
      <div class="chart-body">
        <div class="plot" data-id="${esc(m.d.id)}" tabindex="0" role="img" aria-label="${esc(aria)}">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <g class="grid">${grid}</g>
            ${pts.length > 1 ? `<path class="line" d="${line}" vector-effect="non-scaling-stroke"/>` : ''}
          </svg>
          ${single ? `<span class="note">${last.d === todayBerlin ? 'Ab morgen siehst du hier die Kurve.' : 'Mit dem nächsten Preis siehst du hier die Kurve.'}</span>` : ''}
          <span class="dot" style="left:${f(last.x)}%;top:${f(last.y)}%"></span>
          <span class="cross" hidden></span><span class="hdot" hidden></span><span class="tip" hidden></span>
        </div>
        <div class="yaxis" aria-hidden="true">${ylab}</div>
      </div>
      <div class="xaxis" aria-hidden="true"><span>${pts.length > 1 ? 'seit ' + dmy(h[0].d) : ''}</span><span>${last.d === todayBerlin ? 'heute' : dmy(last.d)}</span></div>
    </figure>`;
}

// Mini-Verlauf für die zugeklappte Karte (gleiche Stufenlinie wie das große Diagramm)
function spark(m) {
  const h = (m.info.history || []).filter((x) => x?.d && x.p != null).slice(-60);
  if (!h.length) return '';
  const ps = h.map((x) => x.p);
  const min = Math.min(...ps), max = Math.max(...ps);
  const span = Math.max(max - min, max * 0.08, 1);
  const hi = (max + min) / 2 + span / 2;
  const W = 54, H = 18, pad = 2.5;
  const tLast = tOf(h.at(-1).d), t0 = Math.min(tOf(h[0].d), tLast - 6 * DAY);
  const x = (d) => pad + ((tOf(d) - t0) / (tLast - t0)) * (W - 2 * pad);
  const y = (p) => (h.length === 1 ? H / 2 : pad + ((hi - p) / span) * (H - 2 * pad));
  const f = (n) => n.toFixed(1);
  const pts = h.map((v) => [x(v.d), y(v.p)]);
  const [lx, ly] = pts.at(-1);
  const line = pts.length > 1
    ? `<path d="${pts.map(([px, py], i) => (i ? `H${f(px)}V${f(py)}` : `M${f(px)},${f(py)}`)).join('')}"/>`
    : `<line class="base" x1="${pad}" x2="${f(lx)}" y1="${f(ly)}" y2="${f(ly)}"/>`;
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true">${line}<circle cx="${f(lx)}" cy="${f(ly)}" r="2.6"/></svg>`;
}

// Fadenkreuz + Tooltip: Maus, Finger (wischen/tippen) und Tastatur (Pfeiltasten)
function showPoint(plot, i) {
  const pts = charts.get(plot.dataset.id);
  if (!pts?.length) return;
  i = Math.max(0, Math.min(pts.length - 1, i));
  plot.dataset.i = i;
  const q = pts[i];
  const cross = plot.querySelector('.cross'), hdot = plot.querySelector('.hdot'), tip = plot.querySelector('.tip');
  cross.style.left = hdot.style.left = q.x + '%';
  hdot.style.top = q.y + '%';
  const b = document.createElement('b');
  b.textContent = eur(q.p);
  tip.replaceChildren(b, document.createTextNode(' · ' + dayLabel(q.d)));
  cross.hidden = hdot.hidden = tip.hidden = false;
  const w = plot.clientWidth, tw = tip.offsetWidth;
  tip.style.left = Math.max(0, Math.min(w - tw, (q.x / 100) * w - tw / 2)) + 'px';
}
function hidePoint(plot) {
  for (const el of plot.querySelectorAll('.cross, .hdot, .tip')) el.hidden = true;
}
function nearestIndex(plot, clientX) {
  const pts = charts.get(plot.dataset.id) || [];
  const r = plot.getBoundingClientRect();
  const px = ((clientX - r.left) / r.width) * 100;
  let best = 0;
  pts.forEach((q, i) => { if (Math.abs(q.x - px) < Math.abs(pts[best].x - px)) best = i; });
  return best;
}
let hideTimer;
const grid = $('#grid');
for (const type of ['pointerdown', 'pointermove']) {
  grid.addEventListener(type, (e) => {
    const plot = e.target.closest?.('.plot');
    if (!plot) return;
    clearTimeout(hideTimer);
    showPoint(plot, nearestIndex(plot, e.clientX));
  });
}
grid.addEventListener('pointerleave', (e) => {
  if (e.pointerType === 'mouse' && e.target.classList?.contains('plot')) hidePoint(e.target);
}, true);
for (const type of ['pointerup', 'pointercancel']) {
  grid.addEventListener(type, (e) => {
    const plot = e.target.closest?.('.plot');
    if (plot && e.pointerType !== 'mouse') { clearTimeout(hideTimer); hideTimer = setTimeout(() => hidePoint(plot), 2500); }
  });
}
grid.addEventListener('focusin', (e) => {
  const plot = e.target.classList?.contains('plot') ? e.target : null;
  if (plot && plot.querySelector('.tip').hidden) showPoint(plot, (charts.get(plot.dataset.id) || []).length - 1);
});
grid.addEventListener('focusout', (e) => { if (e.target.classList?.contains('plot')) hidePoint(e.target); });
grid.addEventListener('keydown', (e) => {
  const plot = e.target.classList?.contains('plot') ? e.target : null;
  if (!plot || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  const n = (charts.get(plot.dataset.id) || []).length, i = Number(plot.dataset.i ?? n - 1);
  showPoint(plot, e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : i + (e.key === 'ArrowLeft' ? -1 : 1));
});

function model(d) {
  const info = data.drinks[d.id] || {};
  const offers = (d.offers || []).map((o) => {
    const oi = offerInfo(o.url);
    return { ...o, info: oi, rec: (oi?.key && data.offers[oi.key]) || null };
  }).sort((a, b) => (a.rec?.untrusted ? 1 : 0) - (b.rec?.untrusted ? 1 : 0) || (a.rec?.total ?? 1e9) - (b.rec?.total ?? 1e9)); // gut bewertet zuerst
  const best = info.best || null;
  const c = change(info.history);
  return {
    d, info, offers, best, c,
    price: best?.total ?? null,
    perLiter: best?.total && info.liters ? best.total / info.liters : null,
  };
}

// Befristetes Angebot, z. B. "⏰ Angebot bis morgen 18:00 Uhr" (abgelaufene nicht mehr zeigen)
function dealText(best) {
  const dl = best?.deal;
  if (!dl) return '';
  if (!dl.ends) return `⏰ ${dl.label}`;
  const end = new Date(dl.ends), left = end - Date.now();
  if (left <= 0) return '';
  const day = (d) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const time = hm(dl.ends), lateNight = time === '23:59';
  const tomorrow = day(new Date(Date.now() + 864e5));
  let when;
  if (left < 3 * 3600e3) when = `noch ${Math.floor(left / 3600e3) ? Math.floor(left / 3600e3) + ' Std. ' : ''}${Math.round((left % 3600e3) / 60e3)} Min.`;
  else if (day(end) === todayBerlin) when = `bis heute ${time} Uhr`;
  else if (day(end) === tomorrow) when = lateNight ? 'bis morgen' : `bis morgen ${time} Uhr`;
  else when = `bis ${dmy(dl.ends)}${lateNight ? '' : ` ${time} Uhr`}`;
  return `⏰ ${dl.label} ${when}`;
}

function card(m) {
  const { d, info, best, c, offers } = m;
  const imgSrc = d.image || info.image;
  const img = imgSrc
    ? `<img class="thumb" src="${esc(imgSrc)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : `<span class="thumb placeholder">🥤</span>`;
  const adv = m.advice;

  let where = '';
  if (best) {
    where = `bei <b>${esc(shopName(best.shop))}</b>`;
    if (best.seller && !/^amazon/i.test(best.seller)) where += ` · ${esc(best.seller)}`;
    if (m.perLiter) where += ` · ${eur(m.perLiter)}/l`;
    if (best.shipUnknown) where += ' · zzgl. Versand';
  }
  const newLink = offers.some((o) => !o.rec); // Link eingetragen, aber noch nie abgerufen
  let warn = '';
  if (best && !best.fresh) warn = isToday(best.lastOk)
    ? `⚠ Gerade nicht abrufbar – Preis von ${hm(best.lastOk)} Uhr`
    : `⚠ Heute nicht abrufbar – Preis vom ${dmy(best.lastOk)}`;
  else if (best?.untrusted) warn = '⚠ Gibt es gerade nur bei Händlern mit schlechten Bewertungen.';
  else if (!best && offers.length && !newLink) warn = '⚠ Noch kein Preis – wird beim nächsten Update geholt';
  else if (newLink) warn = '⏳ Neuer Link – der Preis wird in spätestens 30 Minuten abgerufen.';
  else if (!offers.length) warn = data.searchTried[d.id]
    ? 'Bei Amazon gerade nicht zu finden – die App sucht jeden Tag weiter. Oder füg unten selbst einen Link hinzu.'
    : 'Noch kein Link – ich suche automatisch nach Angeboten';

  // Günstiger, aber nur bei einem schlecht bewerteten Händler
  const ch = info.cheaper;
  const rating = ch && sellerRating(ch.seller);
  const cheaper = ch ? `<div class="cheaper">⚠ ${eur(ch.total)}${ch.shipUnknown ? ' + Versand' : ''} bei ${esc(sellerName(ch.seller))} – ${rating != null ? `nur ${rating} % positive Bewertungen` : 'schlechte Bewertungen'}</div>` : '';

  const rows = offers.map((o) => {
    const r = o.rec;
    const isBest = o.info?.key === best?.key;
    let status = '';
    if (!r) status = 'noch nicht abgerufen';
    else if (r.status === 'unavailable') status = 'derzeit nicht verfügbar';
    else if (r.status === 'notfound') status = 'Seite nicht gefunden';
    else if (r.status !== 'ok') status = `${isToday(r.lastOk) ? 'gerade' : 'heute'} nicht abrufbar${r.lastOk ? ' · Stand ' + stand(r.lastOk) + (isToday(r.lastOk) ? ' Uhr' : '') : ''}`;
    else if (r.untrusted) status = '⚠ nur Händler mit schlechten Bewertungen';
    // Versand: der Händler verschickt selbst (shipping null) -> kommt noch dazu, Betrag zeigt Amazon
    const ship = r?.shipping > 0 ? `inkl. ${eur(r.shipping)} Versand` : r?.shipping === 0 ? 'Versand gratis'
      : r?.status === 'ok' && r.shop === 'amazon' ? 'zzgl. Versand' : '';
    const rest = (r?.sellers || []).filter((s) => !(s.seller === r.seller && s.total === r.total));
    const others = rest.slice(0, 3).map((s) => `${esc(s.seller)} ${eur(s.total)}${s.shipping == null ? ' + Versand' : ''}`).join(' · ');
    return `<li class="${isBest ? 'best' : ''}">
      <a href="${esc(o.url)}" target="_blank" rel="noopener">${esc(shopName(o.info?.shop))}${r?.seller && o.info?.shop === 'amazon' && !/^amazon/i.test(r.seller) ? ' – ' + esc(r.seller) : ''}</a>
      <span class="p">${eur(r?.total)} ${chgHtml(change(r?.history), true)}</span>
      <span class="sub">${esc(status || ship)}</span><span></span>
      ${others ? `<span class="sellers">Weitere Verkäufer: ${others}${rest.length > 3 ? ' …' : ''}</span>` : ''}
    </li>`;
  }).join('');

  // Wunschpreis: Knopf oder Eingabe
  const wish = wishOf(d);
  const pend = pending[d.id];
  let wishHtml;
  if (editing === d.id) {
    const ex = best?.total ? Math.max(1, Math.floor(best.total * 0.9)) - 0.01 : 15.99;
    wishHtml = `<form class="wish-form" data-id="${esc(d.id)}">
        <label for="w-${esc(d.id)}">🎯 Wunschpreis</label>
        <input id="w-${esc(d.id)}" name="w" inputmode="decimal" enterkeyhint="done" autocomplete="off"
          placeholder="z. B. ${ex.toFixed(2).replace('.', ',')}" value="${wish ? esc(wish.toFixed(2).replace('.', ',')) : ''}">
        <button class="btn small" type="submit">OK</button>
        <button class="btn small" type="button" data-act="cancel" aria-label="Abbrechen">✕</button>
      </form>`;
  } else {
    const gap = wish && best?.total != null && best.total > wish ? ` · noch ${eur(best.total - wish)} darüber` : '';
    const label = pend && pend.v == null ? 'Wunschpreis wird gelöscht' : wish ? `Wunschpreis ${eur(wish)}${pend ? '' : gap}` : 'Wunschpreis festlegen';
    // Nach einer Viertelstunde immer noch nicht gespeichert? Dann wurde das Formular wohl nicht abgeschickt
    const stuck = pend && Date.now() - pend.t > 15 * 60e3;
    wishHtml = `<button class="wish-btn" type="button" data-id="${esc(d.id)}">🎯 ${label}${pend && !stuck ? ' · ⏳ wird gespeichert' : ''}</button>`;
    if (stuck) {
      wishHtml += `<a class="wish-retry" href="${esc(wishIssue(d, pend.v))}" target="_blank" rel="noopener">⚠ Noch nicht gespeichert – bei GitHub speichern ↗</a>`;
    }
  }

  // Zugeklappt: das Wichtigste auf einen Blick. Aufgeklappt: Diagramm, alle Angebote, Wunschpreis
  const open = openIds.has(d.id) || editing === d.id;
  let seller = '';
  if (best) {
    seller = best.seller && !/^amazon/i.test(best.seller) ? sellerName(best.seller) : shopName(best.shop);
    if (best.untrusted) { const r = sellerRating(best.seller); seller = `⚠ ${seller}${r != null ? ` (${r} %)` : ''}`; }
    else if (!best.fresh) seller = `⚠ Stand ${stand(best.lastOk)} · ${seller}`;
    if (best.shipUnknown) seller = `+ Versand · ${seller}`; // vorne, damit es bei langen Namen nicht abgeschnitten wird
  }
  let short = '';
  if (!best && offers.length && !newLink) short = '⚠ Noch kein Preis';
  else if (newLink) short = '⏳ Neuer Link, Preis kommt';
  else if (!offers.length) short = data.searchTried[d.id] ? 'Gerade nicht zu finden' : '⏳ Wird gesucht …';
  const meta = [d.size, m.perLiter ? `${eur(m.perLiter)}/l` : ''].filter(Boolean).join(' · ');
  const line3 = short || seller;

  return `<article class="card${adv?.buy ? ' buy' : ''}${open ? ' open' : ''}" id="d-${esc(d.id)}">
    <button class="head" type="button" aria-expanded="${open}" aria-controls="m-${esc(d.id)}">
      ${img}
      <span class="main">
        <span class="name">${esc(d.name)}</span>
        ${meta ? `<span class="meta">${esc(meta)}</span>` : ''}
        ${line3 ? `<span class="meta${/^[⚠⏳]/.test(line3) ? ' warn-s' : ''}">${esc(line3)}</span>` : ''}
        ${dealText(best) ? `<span class="meta deal">${esc(dealText(best))}</span>` : ''}
      </span>
      <span class="side">
        <span class="price">${eur(best?.total)}</span>
        ${chgHtml(c, true)}
        <span class="trend">${spark(m)}<span class="chev" aria-hidden="true"></span></span>
      </span>
    </button>
    ${adv?.buy ? `<div class="buyline">🛒 Jetzt kaufen · ${esc(shortWhy(adv))}</div>` : ''}
    <div class="more" id="m-${esc(d.id)}"${open ? '' : ' hidden'}>
      ${where ? `<div class="where">${where}</div>` : ''}
      ${adv?.buy ? `<div class="why">✓ ${esc(buyWhy(adv))}</div>` : ''}
      ${warn ? `<div class="warn">${warn}</div>` : ''}
      ${cheaper}
      ${wishHtml}
      ${chart(m)}
      <details>
      <summary>Alle Angebote (${offers.reduce((n, o) => n + (o.rec?.sellers?.length || (o.rec?.total != null ? 1 : 0)), 0)})</summary>
      <ul class="offers">${rows}</ul>
      <p class="sub" style="margin:8px 0 0;font-size:.82rem">
        <a href="${esc(issueUrl('link.yml', { title: '[Link] ' + d.name, getraenk: d.id }))}" target="_blank" rel="noopener">+ Link hinzufügen</a>
      </p>
    </details>
    </div>
  </article>`;
}

models = drinks.map(model);

// Zusammenfassung
function showSummary() {
  const ups = models.filter((m) => m.c?.delta > 0).length;
  const downs = models.filter((m) => m.c?.delta < 0).length;
  const n = models.filter((m) => !m.d.extra && !m.d.group).length, extra = models.filter((m) => m.d.extra).length; // Sonstiges zählt nicht als Getränk
  $('#summary').innerHTML = models.length
    ? `<span class="pill">${n} Getränke${extra ? ` · ${extra} Sonstiges` : ''}</span>` +
      (ups ? `<span class="pill up">▲ ${ups} teurer</span>` : '') +
      (downs ? `<span class="pill down">▼ ${downs} günstiger</span>` : '')
    : '';
}
showSummary();

// Bereich "Jetzt kaufen" über den Karten
function renderBuy() {
  const box = $('#buy');
  const recs = models.filter((m) => m.advice?.buy);
  const pctOf = (m) => Math.max(0, ...m.advice.reasons.map((r) => r.pct || 0));
  recs.sort((a, b) => pctOf(b) - pctOf(a) || a.d.name.localeCompare(b.d.name, 'de'));
  if (recs.length) {
    box.innerHTML = `<h2>🛒 Jetzt kaufen</h2><div class="buy-list">${recs.map((m) => {
      const src = m.d.image || m.info.image;
      return `<button class="buy-item" type="button" data-go="${esc(m.d.id)}">
        ${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="ph">🥤</span>'}
        <span class="bi-name">${esc(m.d.name)}</span>
        <span class="bi-price">${eur(m.best.total)}</span>
        <span class="bi-why">${esc(shortWhy(m.advice))}</span>
      </button>`;
    }).join('')}</div>`;
    box.hidden = false;
    return;
  }
  // Noch zu wenig Preisverlauf? Dann sagen, ab wann es Empfehlungen gibt
  const waiting = models.filter((m) => m.advice);
  if (waiting.length && waiting.every((m) => m.advice.needDays > 0)) {
    const from = waiting.map((m) => addDays(m.advice.since, m.advice.needDays)).sort()[0];
    box.innerHTML = `<p class="buy-hint">🛒 Kaufempfehlungen gibt es ab ca. ${dmy(from)} – dann kennt die App die üblichen Preise. Mit einem 🎯 Wunschpreis auf einer Karte geht es sofort.</p>`;
    box.hidden = false;
  } else box.hidden = true;
}

// Aufgeklappte Karten (bleiben auch nach dem Neuzeichnen offen)
const openIds = new Set();
function setOpen(el, open, reveal = false) {
  const id = el.id.slice(2);
  if (open) openIds.add(id); else openIds.delete(id);
  el.classList.toggle('open', open);
  el.querySelector('.head')?.setAttribute('aria-expanded', String(open));
  const more = el.querySelector('.more');
  if (more) more.hidden = !open;
  // Aufgeklappt, aber unten abgeschnitten? Dann so weit scrollen, dass man die Details sieht
  if (open && reveal && el.getBoundingClientRect().bottom > innerHeight) {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'nearest' });
  }
}

// ---------- Admin-Ansicht: nur auf dem eigenen Handy ----------
// Ein- und ausschalten: 5× schnell auf die Überschrift tippen (im Browser geht auch #admin am Ende der Adresse).
// Gemerkt wird das nur auf diesem Gerät – andere sehen die Ansicht nicht.
const isAdmin = () => localStorage.getItem('admin') === '1';
const adminFromHash = () => {
  if (location.hash !== '#admin') return false;
  localStorage.setItem('admin', '1');
  history.replaceState(null, '', location.pathname + location.search);
  return true;
};
adminFromHash();
addEventListener('hashchange', () => { if (adminFromHash()) renderAdmin(); });
const when = (ts) => (isToday(ts) ? 'heute ' : dmy(ts) + ' ') + hm(ts);
function renderAdmin() {
  const box = $('#admin'), ver = $('#ver');
  ver.textContent = `v${VERSION}`;
  ver.title = `App-Version ${VERSION}, hochgeladen ${when(BUILT)}`;
  ver.hidden = false; // die Versionsnummer steht immer da
  box.hidden = !isAdmin();
  if (box.hidden) return;
  const run = data.lastRun || {};
  let hint = '';
  if (run.version == null || run.version < VERSION) hint = '⏳ Der Pi meldet die neue Version mit seinem nächsten Upload (tagsüber etwa jede Stunde).';
  else if (run.version > VERSION) hint = `↻ Es gibt schon Version ${run.version} – oben herunterziehen, dann lädt die App sie.`;
  box.innerHTML = `<h2>🔧 Admin</h2>
    <div class="admin-row"><span>Pi</span><b>${run.version != null ? `Version ${run.version}` : 'ältere Version'}</b><small>${run.at ? `Upload ${esc(when(run.at))}` : ''}</small></div>
    ${hint ? `<p class="admin-hint">${esc(hint)}</p>` : ''}
    <button type="button" class="btn admin-off">Admin-Ansicht ausblenden</button>`;
}
let titleTaps = [];
$('header h1').addEventListener('click', () => {
  const now = Date.now();
  titleTaps = titleTaps.filter((t) => now - t < 3000).concat(now);
  if (titleTaps.length < 5) return;
  titleTaps = [];
  localStorage.setItem('admin', isAdmin() ? '0' : '1');
  renderAdmin();
  syncMsg(isAdmin() ? '🔧 Admin-Ansicht an' : 'Admin-Ansicht aus', 1600);
});
$('#admin').addEventListener('click', (e) => {
  if (!e.target.closest('.admin-off')) return;
  localStorage.setItem('admin', '0');
  renderAdmin();
  syncMsg('Admin-Ansicht aus – 5× auf die Überschrift tippen holt sie zurück', 2600);
});

let schatziView = localStorage.getItem('ansicht') === 'schatzi';
$('#schatzi').addEventListener('click', () => {
  schatziView = !schatziView;
  localStorage.setItem('ansicht', schatziView ? 'schatzi' : '');
  render();
  scrollTo({ top: 0 });
});

function render() {
  renderAdmin();
  $('#schatzi').setAttribute('aria-pressed', String(schatziView));
  $('#schatzi').hidden = !models.some((m) => m.d.group === 'schatzi');
  for (const m of models) m.advice = buyAdvice(m.info, { wish: wishOf(m.d) });
  renderBuy();
  const q = $('#q').value.trim().toLowerCase();
  const sort = $('#sort').value;
  // Reiter "Schatzi ❤️": zeigt nur die Artikel der Gruppe "schatzi", sonst Getränke und Sonstiges
  const list = models.filter((m) => (m.d.group === 'schatzi') === schatziView && (!q || m.d.name.toLowerCase().includes(q)));
  const num = (v) => v ?? Infinity;
  list.sort((a, b) => {
    const byName = a.d.name.localeCompare(b.d.name, 'de');
    if (sort === 'price') return num(a.price) - num(b.price) || byName; // ohne Preis ans Ende
    if (sort === 'liter') return num(a.perLiter) - num(b.perLiter) || byName;
    if (sort === 'change') return Math.abs(b.c?.delta || 0) - Math.abs(a.c?.delta || 0) || byName;
    return byName;
  });
  charts.clear();
  // Sonstige Artikel (keine Getränke) stehen immer ganz unten in einem eigenen Bereich
  const extras = list.filter((m) => m.d.extra);
  grid.innerHTML = list.filter((m) => !m.d.extra).map(card).join('')
    + (extras.length ? `<h2 class="group-title">Sonstiges</h2>${extras.map(card).join('')}` : '');
  $('#empty').hidden = drinks.length > 0;
  localStorage.setItem('sortierung', sort);
}
grid.addEventListener('click', (e) => {
  const head = e.target.closest?.('.head');
  if (head) { const el = head.closest('.card'); setOpen(el, !el.classList.contains('open'), true); return; }
  const btn = e.target.closest?.('.wish-btn');
  if (btn) {
    editing = btn.dataset.id;
    render();
    const input = document.getElementById('w-' + editing);
    input?.focus(); input?.select();
  } else if (e.target.closest?.('[data-act="cancel"]')) {
    editing = null; render();
  }
});
grid.addEventListener('submit', (e) => {
  const form = e.target.closest?.('.wish-form');
  if (!form) return;
  e.preventDefault();
  const raw = form.w.value.trim();
  const v = raw ? parsePrice(raw) : null;
  if (raw && v == null) {
    form.w.setCustomValidity('Bitte einen Preis eingeben, z. B. 15,99');
    form.w.reportValidity();
    return;
  }
  const d = drinks.find((x) => x.id === form.dataset.id);
  editing = null;
  if (!d || v === wishOf(d)) { render(); return; } // nichts geändert
  if (v === (d.wunschpreis ?? null)) delete pending[d.id]; else pending[d.id] = { v, t: Date.now() };
  savePending();
  render();
  // Für den Pi (Benachrichtigung) und alle Handys speichern: GitHub-Formular ist schon ausgefüllt
  if (v !== (d.wunschpreis ?? null)) window.open(wishIssue(d, v), '_blank', 'noopener');
});
grid.addEventListener('input', (e) => { if (e.target.name === 'w') e.target.setCustomValidity(''); });
grid.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && e.target.closest?.('.wish-form')) { editing = null; render(); }
});
$('#buy').addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-go]');
  if (!b) return;
  let el = document.getElementById('d-' + b.dataset.go);
  if (!el) { $('#q').value = ''; render(); el = document.getElementById('d-' + b.dataset.go); }
  if (!el) return;
  setOpen(el, true);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
});
// Standard: das günstigste Getränk oben. (Die alte Einstellung "sort" stand automatisch auf "Name".)
localStorage.removeItem('sort');
$('#sort').value = localStorage.getItem('sortierung') || 'price';
$('#q').addEventListener('input', render);
$('#sort').addEventListener('change', render);
render();

// Aus einer Benachrichtigung geöffnet (…/#d-getraenk): zur Karte springen
function jumpToHash() {
  const el = location.hash.startsWith('#d-') && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (!el) return;
  setOpen(el, true);
  el.scrollIntoView({ block: 'center' });
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}
jumpToHash();
addEventListener('hashchange', jumpToHash);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------- Bei jedem Öffnen kurz aktualisieren ----------
// Vom Home-Bildschirm aus setzt das iPhone die App oft nur fort, statt sie neu zu laden. Deshalb prüft
// sie bei jedem Öffnen: Gibt es eine neue App-Version, lädt sie sich einmal neu. Neue Preise und
// Wunschpreise übernimmt sie ohne Neuladen – so bleibt auch das Kippen eingeschaltet.
const CODE_FILES = ['./', 'app.js', 'style.css', 'cola.js', 'scripts/lib.mjs', 'scripts/version.mjs'];
const codeOf = (cache) => Promise.all(CODE_FILES.map((f) => fetch(f, { cache }).then((r) => {
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}))).then((parts) => parts.join('\u0000'));
const codeAtLoad = codeOf('force-cache').catch(() => null); // der Stand, mit dem die App gerade läuft

const syncEl = $('#sync');
let syncTimer;
function syncMsg(text, ms = 0) {
  clearTimeout(syncTimer);
  syncEl.textContent = text;
  syncEl.hidden = false;
  syncEl.classList.remove('out');
  if (ms) syncTimer = setTimeout(() => { syncEl.classList.add('out'); syncTimer = setTimeout(() => { syncEl.hidden = true; }, 350); }, ms);
}

// Wann der Pi die Preise zuletzt geholt hat, z. B. " · Preise von 12:04 Uhr"
const pricesAt = () => !data.updated ? '' : isToday(data.updated) ? ` · Preise von ${hm(data.updated)} Uhr` : ` · Preise vom ${dmy(data.updated)}, ${hm(data.updated)} Uhr`;

let syncing = false, lastSync = Date.now();
async function syncOnOpen(force) {
  const forced = force === true; // als Event-Handler kommt hier ein Event an
  if (syncing || (!forced && (document.hidden || Date.now() - lastSync < 3000))) return;
  syncing = true;
  syncMsg('↻ Aktualisiere …');
  try {
    if (navigator.onLine === false) throw new Error('offline'); // sonst käme der gespeicherte Stand
    // 1) Neue App-Version? Dann einmal neu laden (nur, wenn sich wirklich etwas geändert hat)
    const [was, now] = await Promise.all([codeAtLoad, codeOf('no-cache')]);
    if (was && now !== was) { syncMsg('↻ Neue Version …'); location.reload(); return; }
    // 2) Neue Preise oder Wunschpreise? Ohne Neuladen übernehmen
    const before = JSON.stringify([allDrinks, data]);
    await loadData(true);
    const day = berlinDay();
    const fresh = JSON.stringify([allDrinks, data]) !== before;
    if (fresh || day !== todayBerlin) {
      todayBerlin = day;
      models = drinks.map(model);
      showStand(); showSummary(); render();
    }
    syncMsg((fresh ? '✓ Neue Preise geladen' : '✓ Alles aktuell') + pricesAt(), fresh ? 2400 : 1800);
  } catch {
    syncMsg('⚠ Offline – du siehst den letzten Stand', 2200); // alles bleibt, wie es ist
  } finally {
    syncing = false;
    lastSync = Date.now();
  }
}
document.addEventListener('visibilitychange', syncOnOpen);
addEventListener('pageshow', (e) => { if (e.persisted) syncOnOpen(); });
addEventListener('focus', syncOnOpen);

// Ganz oben nach unten ziehen: wie beim Öffnen neue Preise (und eine neue App-Version) laden
const ptr = $('#ptr'), ptrIcon = ptr.firstElementChild;
const PULL_GO = 64, PULL_MAX = 96, PULL_HIDE = -54, PULL_BUSY = 58;
let pull = null, pullTimer; // pull: { x, y, d, decided }
const atTop = () => (document.scrollingElement || document.documentElement).scrollTop <= 0;
// d = wie weit gezogen: Die Seite rutscht so weit nach unten, darüber erscheint der Kreis
function setPull(d, animate = false) {
  const b = document.body;
  clearTimeout(pullTimer);
  b.classList.add('pulling');
  b.classList.toggle('pull-back', animate);
  b.style.setProperty('--pull', `${Math.round(d)}px`);
  if (d === 0) pullTimer = setTimeout(() => b.classList.remove('pulling', 'pull-back'), animate ? 320 : 0);
  ptr.classList.toggle('back', animate);
  ptr.classList.toggle('ready', d >= PULL_GO);
  ptr.style.opacity = String(Math.min(1, d / (PULL_GO * 0.6)));
  ptr.style.transform = `translateY(${Math.round(PULL_HIDE + d)}px)`;
  if (!ptr.classList.contains('spin')) ptrIcon.style.transform = `rotate(${Math.round(d * 4)}deg)`;
}
function onPullMove(e) {
  if (!pull) return;
  const t = e.touches[0], dx = t.clientX - pull.x, dy = t.clientY - pull.y;
  if (!pull.decided) {
    if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
    pull.decided = true;
    if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || !atTop()) { endPull(false); return; } // normales Scrollen oder Wischen
  }
  e.preventDefault(); // statt des Gummiband-Effekts erscheint oben der Kreis
  pull.d = Math.min(PULL_MAX, Math.max(0, dy) * 0.5);
  setPull(pull.d);
}
function endPull(go) {
  removeEventListener('touchmove', onPullMove);
  const d = pull?.d || 0;
  pull = null;
  if (go && d >= PULL_GO) refreshNow();
  else if (d > 0) setPull(0, true);
}
addEventListener('touchstart', (e) => {
  if (pull || syncing || e.touches.length !== 1 || !atTop() || e.target.closest?.('input, select, textarea, .plot, .buy-list')) return;
  pull = { x: e.touches[0].clientX, y: e.touches[0].clientY, d: 0, decided: false };
  addEventListener('touchmove', onPullMove, { passive: false });
}, { passive: true });
addEventListener('touchend', () => { if (pull) endPull(true); });
addEventListener('touchcancel', () => { if (pull) endPull(false); });

async function refreshNow() {
  ptr.classList.add('spin');
  ptrIcon.style.transform = '';
  setPull(PULL_BUSY, true);
  dispatchEvent(new CustomEvent('cola-kick', { detail: 0.6 })); // die Cola schwappt kurz mit
  const t0 = Date.now();
  await syncOnOpen(true);
  await new Promise((r) => setTimeout(r, Math.max(0, 700 - (Date.now() - t0)))); // Kreis kurz sichtbar lassen
  ptr.classList.remove('spin');
  setPull(0, true);
}
