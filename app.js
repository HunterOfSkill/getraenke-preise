import { offerInfo, SHOP_NAMES } from './scripts/lib.mjs';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (n) => n == null ? '–' : n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const signed = (n) => (n > 0 ? '+' : '−') + Math.abs(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const dmy = (d) => d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) : '';
const shopName = (s) => SHOP_NAMES[s] || (s ? s[0].toUpperCase() + s.slice(1) : 'Shop');

const bust = '?t=' + Date.now();
const [cfg, allDrinks, data] = await Promise.all([
  fetch('config.json' + bust).then((r) => r.json()),
  fetch('drinks.json' + bust).then((r) => r.json()).catch(() => []),
  fetch('data/prices.json' + bust).then((r) => r.json()).catch(() => ({})),
]);
data.offers ||= {}; data.drinks ||= {}; data.suggestions ||= []; data.searchTried ||= {};
// Getränke mit "hideUntilFound" erst zeigen, wenn die tägliche Suche sie gefunden hat
const drinks = allDrinks.filter((d) => !d.hideUntilFound || (d.offers || []).length);
const trackedAsins = new Set(allDrinks.flatMap((d) => (d.offers || []).map((o) => offerInfo(o.url)?.asin).filter(Boolean)));
data.suggestions = data.suggestions.filter((s) => {
  const cur = data.drinks[s.drink]?.best?.total;
  return s.price != null && (cur == null || s.price < cur - 0.01) && !trackedAsins.has(s.asin);
});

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

if (data.updated) {
  const d = new Date(data.updated);
  $('#stand').textContent = `Stand: ${d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Berlin' })}, ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })} Uhr`;
} else {
  $('#stand').textContent = 'Noch keine Preise abgerufen – das passiert automatisch jeden Morgen.';
}

// Änderung zwischen den letzten beiden Tagen im Verlauf
function change(hist) {
  if (!hist || hist.length < 2) return null;
  const a = hist[hist.length - 2], b = hist[hist.length - 1];
  return { delta: Math.round((b.p - a.p) * 100) / 100, since: a.d };
}
function chgHtml(c, small = false) {
  if (!c) return '';
  if (c.delta === 0) return small ? '' : `<span class="chg same">= unverändert</span>`;
  const cls = c.delta > 0 ? 'up' : 'down';
  return `<span class="chg ${cls}" title="seit ${dmy(c.since)}">${c.delta > 0 ? '▲' : '▼'} ${signed(c.delta)}</span>`;
}

function sparkline(hist) {
  const h = (hist || []).slice(-60);
  if (h.length < 2) return '';
  const W = 300, H = 34, pad = 3;
  const ps = h.map((x) => x.p);
  const min = Math.min(...ps), max = Math.max(...ps);
  const span = max - min || 1;
  const pts = h.map((x, i) => [pad + (i / (h.length - 1)) * (W - 2 * pad), H - pad - ((x.p - min) / span) * (H - 2 * pad)]);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('');
  const area = `${line}L${pts.at(-1)[0].toFixed(1)},${H}L${pts[0][0].toFixed(1)},${H}Z`;
  const last = pts.at(-1);
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <path class="area" d="${area}"/><path class="line" d="${line}" vector-effect="non-scaling-stroke"/>
      <circle cx="${last[0]}" cy="${last[1]}" r="2.5"/></svg>
    <div class="spark-legend"><span>${dmy(h[0].d)}</span><span>min ${eur(min)} · max ${eur(max)}</span></div>`;
}

function model(d) {
  const info = data.drinks[d.id] || {};
  const offers = (d.offers || []).map((o) => {
    const oi = offerInfo(o.url);
    return { ...o, info: oi, rec: (oi?.key && data.offers[oi.key]) || null };
  }).sort((a, b) => (a.rec?.total ?? 1e9) - (b.rec?.total ?? 1e9));
  const best = info.best || null;
  const c = change(info.history);
  return {
    d, info, offers, best, c,
    price: best?.total ?? null,
    perLiter: best?.total && info.liters ? best.total / info.liters : null,
  };
}

function card(m) {
  const { d, info, best, c, offers } = m;
  const imgSrc = d.image || info.image;
  const img = imgSrc
    ? `<img class="thumb" src="${esc(imgSrc)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : `<div class="thumb placeholder">🥤</div>`;
  const hist = info.history || [];
  const isLow = best && hist.length >= 5 && best.total <= Math.min(...hist.map((h) => h.p));

  let where = '';
  if (best) {
    where = `bei <b>${esc(shopName(best.shop))}</b>`;
    if (best.seller && !/^amazon/i.test(best.seller)) where += ` · ${esc(best.seller)}`;
    if (m.perLiter) where += ` · ${eur(m.perLiter)}/l`;
  }
  let warn = '';
  if (best && !best.fresh) warn = `⚠ Heute nicht abrufbar – Preis vom ${dmy(best.lastOk)}`;
  else if (!best && offers.length) warn = '⚠ Noch kein Preis – wird beim nächsten Update geholt';
  else if (offers.some((o) => !o.rec)) warn = '⏳ Neuer Link – der Preis wird in spätestens 30 Minuten abgerufen.';
  else if (!offers.length) warn = data.searchTried[d.id]
    ? 'Bei Amazon gerade nicht zu finden – die App sucht jeden Tag weiter. Oder füg unten selbst einen Link hinzu.'
    : 'Noch kein Link – ich suche automatisch nach Angeboten';

  const rows = offers.map((o) => {
    const r = o.rec;
    const isBest = o.info?.key === best?.key;
    let status = '';
    if (!r) status = 'noch nicht abgerufen';
    else if (r.status === 'unavailable') status = 'derzeit nicht verfügbar';
    else if (r.status === 'notfound') status = 'Seite nicht gefunden';
    else if (r.status !== 'ok') status = `heute nicht abrufbar${r.lastOk ? ' · Stand ' + dmy(r.lastOk) : ''}`;
    const ship = r?.shipping > 0 ? `inkl. ${eur(r.shipping)} Versand` : r?.shipping === 0 ? 'Versand gratis' : '';
    const others = (r?.sellers || []).slice(1, 4).map((s) => `${esc(s.seller)} ${eur(s.total)}`).join(' · ');
    return `<li class="${isBest ? 'best' : ''}">
      <a href="${esc(o.url)}" target="_blank" rel="noopener">${esc(shopName(o.info?.shop))}${r?.seller && o.info?.shop === 'amazon' && !/^amazon/i.test(r.seller) ? ' – ' + esc(r.seller) : ''}</a>
      <span class="p">${eur(r?.total)} ${chgHtml(change(r?.history), true)}</span>
      <span class="sub">${esc(status || ship)}</span><span></span>
      ${others ? `<span class="sellers">Weitere Verkäufer: ${others}${(r.sellers.length > 4) ? ' …' : ''}</span>` : ''}
    </li>`;
  }).join('');

  return `<article class="card">
    ${img}
    <div>
      <div class="name">${esc(d.name)}</div>
      ${d.size ? `<div class="size">${esc(d.size)}</div>` : ''}
      <div class="price-row">
        <span class="price">${eur(best?.total)}</span>
        ${chgHtml(c)}
        ${isLow ? '<span class="badge">Tiefstpreis</span>' : ''}
      </div>
      ${where ? `<div class="where">${where}</div>` : ''}
      ${warn ? `<div class="warn">${warn}</div>` : ''}
      ${sparkline(hist)}
    </div>
    <details>
      <summary>Alle Angebote (${offers.reduce((n, o) => n + (o.rec?.sellers?.length || (o.rec?.total != null ? 1 : 0)), 0)})</summary>
      <ul class="offers">${rows}</ul>
      <p class="sub" style="margin:8px 0 0;font-size:.82rem">
        <a href="${esc(issueUrl('link.yml', { title: '[Link] ' + d.name, getraenk: d.id }))}" target="_blank" rel="noopener">+ Link hinzufügen</a>
      </p>
    </details>
  </article>`;
}

const models = drinks.map(model);

// Zusammenfassung
const ups = models.filter((m) => m.c?.delta > 0).length;
const downs = models.filter((m) => m.c?.delta < 0).length;
$('#summary').innerHTML = models.length
  ? `<span class="pill">${models.length} Getränke</span>` +
    (ups ? `<span class="pill up">▲ ${ups} teurer</span>` : '') +
    (downs ? `<span class="pill down">▼ ${downs} günstiger</span>` : '') +
    (data.suggestions.length ? `<span class="pill down">${data.suggestions.length === 1 ? '1 neues Angebot' : data.suggestions.length + ' neue Angebote'}</span>` : '')
  : '';

// Vorschläge
if (data.suggestions.length) {
  $('#suggestions').hidden = false;
  const byId = Object.fromEntries(drinks.map((d) => [d.id, d]));
  $('#sugg-list').innerHTML = data.suggestions.map((s) => {
    const d = byId[s.drink];
    const cur = data.drinks[s.drink]?.best?.total;
    return `<div class="sugg">
      ${s.image ? `<img src="${esc(s.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span></span>'}
      <div><a class="t" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>
        <div class="for">für ${esc(d?.name)} · <span class="p">${eur(s.price)}</span>${cur ? ` statt ${eur(cur)}` : ''}</div></div>
      <a class="btn" target="_blank" rel="noopener" href="${esc(issueUrl('link.yml', { title: '[Link] ' + (d?.name || ''), getraenk: s.drink, link: s.url }))}">Übernehmen</a>
    </div>`;
  }).join('');
}

function render() {
  const q = $('#q').value.trim().toLowerCase();
  const sort = $('#sort').value;
  const list = models.filter((m) => !q || m.d.name.toLowerCase().includes(q));
  const num = (v) => v ?? Infinity;
  list.sort((a, b) => {
    if (sort === 'price') return num(a.price) - num(b.price);
    if (sort === 'liter') return num(a.perLiter) - num(b.perLiter);
    if (sort === 'change') return Math.abs(b.c?.delta || 0) - Math.abs(a.c?.delta || 0);
    return a.d.name.localeCompare(b.d.name, 'de');
  });
  $('#grid').innerHTML = list.map(card).join('');
  $('#empty').hidden = drinks.length > 0;
  localStorage.setItem('sort', sort);
}
$('#sort').value = localStorage.getItem('sort') || 'name';
$('#q').addEventListener('input', render);
$('#sort').addEventListener('change', render);
render();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
