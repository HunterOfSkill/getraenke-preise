// Benachrichtigung aufs Handy, wenn ein Getränk günstig genug ist ("🛒 Jetzt kaufen").
// Läuft im Home-Assistant-Add-on nach jedem Preisabruf und schickt die Nachricht über die
// Home-Assistant-App (notify.mobile_app_…). Ohne Home Assistant passiert nichts.
//
// Exit-Code 3: nichts gesendet und nichts Neues zu protokollieren.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buyAdvice, buyWhy, euro, today, sellerName, SHOP_NAMES } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = process.env.HA_API || 'http://supervisor/core/api';
const TOKEN = process.env.SUPERVISOR_TOKEN || '';
const OPTIONS = process.env.ADDON_OPTIONS || '/data/options.json';
const STATE = process.env.NOTIFY_STATE || '/data/benachrichtigungen.json';
const now = process.env.NOW ? new Date(process.env.NOW) : new Date();
const day = today(now);
const hour = Number(new Intl.DateTimeFormat('de-DE', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Berlin' })
  .formatToParts(now).find((x) => x.type === 'hour').value);
const QUIET = hour < 8 || hour >= 22; // nachts nichts schicken, sondern beim ersten Lauf ab 8 Uhr
const AGAIN = 0.5; // erneut melden, wenn es seitdem um mindestens so viel günstiger geworden ist
const dayNum = (d) => Math.round(Date.parse(d + 'T12:00:00Z') / 864e5);
const readJson = (f, fallback) => fs.readFile(f, 'utf8').then(JSON.parse, () => fallback);
const log = (...a) => console.log('🔔', ...a);

if (!TOKEN) process.exit(3); // nicht in Home Assistant

const options = await readJson(OPTIONS, {});
const wanted = String(options.benachrichtigung ?? 'alle').trim();
if (/^(aus|nein|keine|off|false|0)$/i.test(wanted)) process.exit(3);

const [config, drinks, data] = await Promise.all([
  readJson(path.join(ROOT, 'config.json'), {}),
  readJson(path.join(ROOT, 'drinks.json'), []),
  readJson(path.join(ROOT, 'data', 'prices.json'), { drinks: {} }),
]);
const state = await readJson(STATE, {});
state.drinks ||= {};
const before = JSON.stringify(state);
const saveState = () => JSON.stringify(state) === before ? null : fs.writeFile(STATE, JSON.stringify(state, null, 2));
const site = `https://${String(config.owner || '').toLowerCase()}.github.io/${config.repo}/`;

// Fehler nur einmal am Tag ins Protokoll schreiben (sonst käme alle 30 Minuten ein Upload)
async function problem(msg) {
  if (state.error?.day === day && state.error.msg === msg) { await saveState(); process.exit(3); }
  state.error = { day, msg };
  log(msg);
  await saveState();
  process.exit(0);
}

try {
  await main();
} catch (e) {
  await problem(`Benachrichtigungen: Fehler (${e.message})`);
}

async function main() {
  // Welche Getränke sind günstig genug – und noch nicht gemeldet?
  const due = [];
  for (const d of drinks) {
    const entry = data.drinks?.[d.id];
    const adv = buyAdvice(entry, { wish: d.wunschpreis ?? null, now: now.getTime() });
    const st = state.drinks[d.id];
    if (adv?.buy) {
      if (!st || adv.price <= st.p - AGAIN) due.push({ d, entry, adv, again: !!st });
      else st.seen = day;
    } else if (st && dayNum(day) - dayNum(st.seen) > 2) {
      delete state.drinks[d.id]; // länger nicht mehr günstig: beim nächsten Mal wieder melden
    }
  }
  for (const id of Object.keys(state.drinks)) if (!drinks.some((d) => d.id === id)) delete state.drinks[id];
  const welcome = !state.welcome;
  if ((!due.length && !welcome) || QUIET) { await saveState(); process.exit(3); }

  // Home-Assistant-Apps finden
  async function ha(p, body) {
    const r = await fetch(API + p, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json().catch(() => null);
  }
  let services;
  try {
    services = await ha('/services');
  } catch (e) {
    await problem(`Benachrichtigungen: Home Assistant nicht erreichbar (${e.message}). ` +
      (/HTTP 40[13]/.test(e.message) ? 'Das Add-on bitte auf die neueste Version aktualisieren.' : ''));
  }
  const available = Object.keys(services?.find?.((s) => s.domain === 'notify')?.services || {}).filter((s) => s.startsWith('mobile_app_'));
  const targets = /^alle?$/i.test(wanted) || !wanted
    ? available
    : wanted.split(/[,;\s]+/).map((s) => s.replace(/^notify\./, '')).filter((s) => available.includes(s));
  if (!targets.length) {
    await problem(/^alle?$/i.test(wanted) || !wanted
      ? 'Benachrichtigungen: Kein Handy mit der Home-Assistant-App gefunden. In der App unter Einstellungen → Companion App anmelden und Mitteilungen erlauben.'
      : 'Benachrichtigungen: Das eingestellte Gerät gibt es nicht. In der Add-on-Konfiguration „alle“ eintragen oder den Namen prüfen.');
  }

  // Nachrichten zusammenstellen
  const absolute = (src) => !src ? undefined : /^https?:/.test(src) ? src : site + src.replace(/^\.?\//, '');
  const where = (best) => `${best.shipUnknown ? '+ Versand ' : ''}bei ${SHOP_NAMES[best.shop] || best.shop || 'Amazon'}${best.seller && !/^amazon/i.test(best.seller) ? ' (' + sellerName(best.seller) + ')' : ''}`;
  const messages = [];
  if (welcome) {
    messages.push({
      title: '✅ Getränke-Preise',
      message: 'Benachrichtigungen sind an. Du bekommst eine Nachricht, sobald ein Getränk günstig ist.',
      data: { url: site, clickAction: site, group: 'getraenke-preise' },
    });
  }
  if (due.length > 3) {
    messages.push({
      title: `🛒 ${due.length} Getränke sind günstig`,
      message: due.map(({ d, adv }) => `${d.name} ${euro(adv.price)}`).join(' · '),
      data: { url: site, clickAction: site, group: 'getraenke-preise' },
    });
  } else {
    for (const { d, entry, adv, again } of due) {
      const url = `${site}#d-${d.id}`;
      messages.push({
        title: `🛒 ${d.name} ${again ? 'ist noch günstiger' : 'ist günstig'}`,
        message: `${euro(adv.price)} ${where(entry.best)} – ${buyWhy(adv)}.`,
        data: { url, clickAction: url, image: absolute(d.image || entry.image), group: 'getraenke-preise' },
      });
    }
  }

  // Senden
  let sent = 0, failed = '';
  for (const m of messages) {
    let ok = 0;
    for (const t of targets) {
      try { await ha(`/services/notify/${t}`, m); ok++; } catch (e) { failed = e.message; }
    }
    if (ok) sent++;
  }
  if (!sent) await problem(`Benachrichtigungen: Senden fehlgeschlagen (${failed}).`);

  if (welcome) state.welcome = now.toISOString();
  for (const { d, adv } of due) state.drinks[d.id] = { p: adv.price, d: day, seen: day };
  delete state.error;
  const n = targets.length === 1 ? '1 Gerät' : `${targets.length} Geräte`;
  if (welcome) log(`Benachrichtigungen sind an (${n}).`);
  for (const { d, adv, again } of due) log(`Gemeldet: ${d.name} ${euro(adv.price)}${again ? ' (noch günstiger)' : ''} – ${buyWhy(adv)} (an ${n})`);
  if (failed) log(`Nicht alles kam an: ${failed}`);
  await saveState();
}
