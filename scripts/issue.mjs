// Verarbeitet ein GitHub-Issue aus den Formularen "Getränk hinzufügen",
// "Link hinzufügen" und "Getränk entfernen" und ändert drinks.json.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { slugify, normalize, offerInfo } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(ROOT, 'drinks.json');
const drinks = JSON.parse(await fs.readFile(file, 'utf8'));
const body = (process.env.ISSUE_BODY || '').replace(/\r/g, '');
const title = process.env.ISSUE_TITLE || '';

function field(label) {
  const re = new RegExp(`###\\s*${label}\\s*\\n+([\\s\\S]*?)(?=\\n###\\s|$)`, 'i');
  const v = (body.match(re)?.[1] || '').trim();
  return v === '_No response_' ? '' : v;
}
const links = (s) => (s.match(/https?:\/\/\S+/g) || []).map((u) => u.replace(/[)>\].,]+$/, ''));
const findDrink = (q) => {
  const n = normalize(q);
  return drinks.find((d) => d.id === q.trim() || normalize(d.name) === n);
};

async function out(values) {
  const lines = Object.entries(values).map(([k, v]) => `${k}<<EOF\n${v}\nEOF`).join('\n') + '\n';
  if (process.env.GITHUB_OUTPUT) await fs.appendFile(process.env.GITHUB_OUTPUT, lines);
  console.log(values);
}
const save = () => fs.writeFile(file, JSON.stringify(drinks, null, 2) + '\n');

function addLinks(d, urls) {
  const have = new Set((d.offers ||= []).map((o) => offerInfo(o.url)?.key || o.url));
  let added = 0;
  for (const url of urls) {
    const info = offerInfo(url);
    if (!info) continue;
    const key = info.key || url;
    if (have.has(key)) continue;
    d.offers.push({ url: info.key ? info.url : url });
    have.add(key);
    added++;
  }
  return added;
}

if (title.startsWith('[Getränk]')) {
  const name = field('Name') || title.replace('[Getränk]', '').trim();
  if (!name) { await out({ ok: 'false', msg: 'Kein Name angegeben.' }); process.exit(0); }
  if (findDrink(name)) { await out({ ok: 'false', msg: `„${name}“ gibt es schon. Nutze „Link hinzufügen“, um weitere Links zu ergänzen.` }); process.exit(0); }
  let id = slugify(name);
  while (drinks.some((d) => d.id === id)) id += '-2';
  const d = { id, name, size: field('Packungsgröße'), image: links(field('Bild'))[0] || '', search: field('Suchbegriff'), offers: [] };
  const n = addLinks(d, links(field('Links')));
  drinks.push(d);
  drinks.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  await save();
  await out({ ok: 'true', id, msg: `✅ „${name}“ wurde hinzugefügt (${n} Link${n === 1 ? '' : 's'}).${n ? '' : ' Ohne Link suche ich automatisch passende Angebote und zeige sie als Vorschlag in der App.'}` });
} else if (title.startsWith('[Link]')) {
  const d = findDrink(field('Getränk'));
  if (!d) { await out({ ok: 'false', msg: `Getränk „${field('Getränk')}“ nicht gefunden.` }); process.exit(0); }
  const n = addLinks(d, links(field('Link')));
  await save();
  await out({ ok: n ? 'true' : 'false', id: d.id, msg: n ? `✅ ${n} Link(s) zu „${d.name}“ hinzugefügt.` : 'Kein neuer gültiger Link gefunden (schon vorhanden?).' });
} else if (title.startsWith('[Entfernen]')) {
  const d = findDrink(field('Getränk'));
  if (!d) { await out({ ok: 'false', msg: `Getränk „${field('Getränk')}“ nicht gefunden.` }); process.exit(0); }
  const url = links(field('Nur diesen Link entfernen'))[0];
  if (url) {
    const key = offerInfo(url)?.key;
    const before = d.offers.length;
    d.offers = d.offers.filter((o) => (offerInfo(o.url)?.key || o.url) !== (key || url));
    await save();
    await out({ ok: before !== d.offers.length ? 'true' : 'false', id: d.id, msg: before !== d.offers.length ? `🗑️ Link bei „${d.name}“ entfernt.` : 'Link nicht gefunden.' });
  } else {
    drinks.splice(drinks.indexOf(d), 1);
    await save();
    await out({ ok: 'true', id: '', msg: `🗑️ „${d.name}“ wurde entfernt.` });
  }
} else {
  await out({ ok: 'false', msg: 'Unbekannter Issue-Typ.' });
}
