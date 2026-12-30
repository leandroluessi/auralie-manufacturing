'use strict';
/* Huelle fuer das private Repository. Diese Dateien sind oeffentlich und enthalten keine Kundendaten.
   Angezeigt werden die Seiten, die github_lauf.py im Zweig "daten" ablegt. Jeder Klick wird ein Auftrag
   im Zweig "auftraege" und startet einen Lauf. */
const REPO = 'leandroluessi/auralie-iris';
const LOKAL = location.hostname === '127.0.0.1';
const WURZEL = (LOKAL ? location.origin + '/api' : 'https://api.github.com') + '/repos/';
const API = WURZEL + REPO, OEFFENTLICH = WURZEL + 'leandroluessi/auralie-manufacturing';
const HIER = location.origin + location.pathname;
const $ = (s, w = document) => w.querySelector(s), $$ = (s, w = document) => [...w.querySelectorAll(s)];
const main = $('#main');
let baum = {}, stand = {}, gezeigt = '', geaendert = false, wartetAuf = null, bilder = new Map(), rennen = 0;

const schluessel = () => localStorage.getItem('iris') || '';
class Abgemeldet extends Error {}

async function api(pfad, opt = {}, roh = false, wurzel = API) {
  const r = await fetch(wurzel + pfad, {
    cache: 'no-store', ...opt,
    headers: {Authorization: 'Bearer ' + schluessel(), 'X-GitHub-Api-Version': '2022-11-28',
              Accept: roh ? 'application/vnd.github.raw+json' : 'application/vnd.github+json'}});
  if (r.status === 401) throw new Abgemeldet();
  if (!r.ok) { const e = new Error('GitHub antwortet mit ' + r.status); e.code = r.status; throw e; }
  return roh ? r.blob() : r.status === 204 ? null : r.json();
}

function melden(text, fehler = false) {
  const m = $('#meldung');
  if (fehler || (!wartetAuf && !/\.\.\.$/.test(text))) $$('.dreht').forEach(x => x.classList.remove('dreht'));
  m.hidden = !text; m.textContent = text || ''; m.className = fehler ? 'fehler' : wartetAuf || /\.\.\.$|…$/.test(text) ? 'laden' : '';
}

// ------------------------------------------------------------------ Daten
async function laden() {
  const t = await api('/git/trees/daten?recursive=1');
  baum = Object.fromEntries(t.tree.filter(x => x.type === 'blob').map(x => [x.path, x.sha]));
  if (baum['stand.json'] !== stand._sha) {
    const sha = baum['stand.json'];
    stand = sha ? JSON.parse(await (await api('/git/blobs/' + sha, {}, true)).text()) : {};
    stand._sha = sha;
  }
}

async function bild(pfad, typ) {   // Inhalt haengt am sha, darum nie veraltet
  const sha = baum[pfad];
  if (!sha) throw new Error('Datei fehlt');
  if (!bilder.has(sha)) bilder.set(sha, api('/git/blobs/' + sha, {}, true).then(b => URL.createObjectURL(new Blob([b], {type: typ}))));
  try { return await bilder.get(sha); } catch (e) { bilder.delete(sha); throw e; }
}

function dateipfad(adresse) {      // /vorschau/NR/rel?v=.. oder /datei/NR/rel?v=..
  const [, art, nr, ...rest] = adresse.split('?')[0].split('/');
  const rel = decodeURIComponent(rest.join('/')), ordner = 'faelle/' + (stand.faelle || {})[nr] + '/';
  if (art === 'vorschau') return [ordner + '_vorschau/' + rel.replaceAll('/', '_') + '.jpg', 'image/jpeg'];
  return [ordner + rel, /\.png$/i.test(rel) ? 'image/png' : 'image/jpeg'];
}

// ------------------------------------------------------------------ Anzeigen
function seitenpfad() {
  const [weg, frage] = (location.hash.slice(1) || '/').split('?');
  const [, art, nr] = weg.split('/');
  const ordner = nr && (stand.faelle || {})[nr];
  if (ordner && (art === 'fall' || art === 'suche')) return `seiten/${art}/${ordner}.html`;
  const b = art === 'bestellung' && (stand.bestellungen || {})[nr];
  if (b) return `seiten/${b}.html`;
  const f = new URLSearchParams(frage).get('filter');
  return `seiten/liste-${['offen', 'abgeschlossen', 'alle'].includes(f) ? f : 'offen'}.html`;
}

async function zeigen(immer = false) {
  $$('#nav a').forEach((a, i) => a.classList.toggle('an', !!i === istCreator()));
  if (istCreator()) return creatorZeigen(immer);
  const pfad = seitenpfad(), sha = baum[pfad], lauf = ++rennen;
  if (!sha) { main.innerHTML = '<div class="card">Noch keine Daten. Der erste Lauf fehlt noch.</div>'; gezeigt = ''; return; }
  if (!immer && gezeigt === pfad + sha) return;
  if (!gezeigt.startsWith(pfad)) document.body.classList.add('laedt-seite');
  let text;
  try { text = await (await api('/git/blobs/' + sha, {}, true)).text(); }
  finally { if (lauf === rennen) document.body.classList.remove('laedt-seite'); }
  if (lauf !== rennen) return;
  const dok = new DOMParser().parseFromString(text, 'text/html');
  const neu = dok.querySelector('main');
  verdrahten(neu);
  const oben = gezeigt.startsWith(pfad) ? scrollY : 0;
  main.classList.toggle('neu', !gezeigt.startsWith(pfad));   // nur eine andere Seite blendet ein, nicht jede Aktualisierung
  main.replaceChildren(...document.importNode(neu, true).childNodes);
  document.title = dok.title;
  gezeigt = pfad + sha; geaendert = false;
  scrollTo(0, oben);
  $$('img[data-src]').forEach(async i => { try { i.src = await bild(...dateipfad(i.dataset.src)); } catch { i.alt = 'Bild fehlt'; } });
  endbildRegler();
  teilen();
  const vor = new URLSearchParams(location.hash.split('?')[1]), feld = $('#bestellnummer');
  if (vor.get('creator') && feld) {   // von der Creator-Seite: neuer Fall mit der Nummer des Creators
    feld.value = vor.get('creator'); $('#name').value = vor.get('name') || '';
    geaendert = true; feld.closest('.card').scrollIntoView({block: 'center'});
  }
}

function verdrahten(w) {   // Seite kommt fertig vom Lauf, hier nur Adressen umbiegen
  $$('script', w).forEach(x => x.remove());
  $$('*', w).forEach(x => {
    const ziel = /location\.href='([^']+)'/.exec(x.getAttribute('onclick') || '');
    if (ziel) x.dataset.ziel = ziel[1];
    [...x.attributes].filter(a => /^on/i.test(a.name)).forEach(a => x.removeAttribute(a.name));
  });
  $$('img', w).forEach(i => {
    const s = i.getAttribute('src') || '';
    if (s.startsWith('/')) { i.dataset.src = s; i.removeAttribute('src'); }
  });
  $$('a[href]', w).forEach(a => {
    const h = a.getAttribute('href');
    if (h.startsWith('/datei/')) { a.dataset.datei = h; a.setAttribute('href', '#'); a.removeAttribute('target'); }
    else if (h.startsWith('/')) a.setAttribute('href', '#' + h);
    else if (!/^(https?:|#)/i.test(h)) a.removeAttribute('href');
  });
}

// Diesen Teil bis zur Endmarke liest auch das Programm auf dem PC (fall_tool.py)
// >>> Regler
const ARTEN = ['hell', 'temp', 'ton'], NULL = [100, 0, 0], zahlen = t => t.split(',').map(Number);
function farbe([h, t, n]) {   // gleiche Rechnung wie farbe() in endformat.py
  t /= 100; n /= 100;
  const r = (1 + .35 * t) * (1 + .12 * n), g = 1 - .24 * n, b = (1 - .35 * t) * (1 + .12 * n), grau = .299 * r + .587 * g + .114 * b;
  return [r, g, b].map(x => h / 100 * x / grau);
}
function faerben(img, werte, schaerf = null) {   // zeigt im Bild, was die Regler spaeter auch im Druckbild machen
  const f = farbe(werte), da = farbe(zahlen(img.dataset.basis)), m = f.map((x, i) => x / da[i]);
  // Schaerfe: nur mehr als gespeichert laesst sich zeigen (weniger ginge nur aus dem ungeschaerften Bild)
  const a = schaerf === null ? 0 : Math.max(0, schaerf - +(img.dataset.schaerf || 0)) * .02;
  if (m.every(x => Math.abs(x - 1) < .001) && !a) { img.style.filter = ''; return; }
  let s = $('#farbfilter');
  if (!s) {
    s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.id = 'farbfilter'; s.setAttribute('width', 0); s.setAttribute('height', 0); s.style.position = 'absolute'; document.body.append(s);
  }
  const id = 'f' + m.map(x => Math.round(x * 1000)).join('_') + '_' + Math.round(a * 1000);   // neue Farbe = neuer Filter, sonst zeichnet Safari nicht neu
  if (!document.getElementById(id)) {
    if (s.childNodes.length > 40) s.firstChild.remove();
    s.insertAdjacentHTML('beforeend', `<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feColorMatrix values="${m[0]} 0 0 0 0 0 ${m[1]} 0 0 0 0 0 ${m[2]} 0 0 0 0 0 1 0"/>${a ? `<feConvolveMatrix order="3" preserveAlpha="true" kernelMatrix="0 ${-a} 0 ${-a} ${1 + 4 * a} ${-a} 0 ${-a} 0"/>` : ''}</filter>`);
  }
  img.style.filter = `url(#${id})`;
}
function stellen(felder, werte) {
  felder.forEach((x, i) => { x.value = werte[i]; x.nextElementSibling.textContent = x.value + (i ? '' : '%'); });
}

function endbildRegler() {
  const felder = ARTEN.map(a => $('#e' + a)), bild = $('#endbild'), sf = $('#eschaerf'), sw = $('#eweiss');
  if (!felder[0] || !bild) return;
  const start = felder.map(x => +x.value), s0 = sf ? +sf.value : 0, w0 = sw ? +sw.value : 0;
  const malen = (werte, s = sf ? +sf.value : 0, w = sw ? +sw.value : 0) => {
    const neu = werte.join() !== start.join() || s !== s0 || w !== w0;
    stellen(felder, werte); faerben(bild, werte, s);
    if (sf) { sf.value = s; sf.nextElementSibling.textContent = s; }
    if (sw) { sw.value = w; sw.nextElementSibling.textContent = w; $('#weissinfo').hidden = w === w0; }
    bild.parentElement.classList.toggle('an', neu);
    $('#hellspeichern').disabled = !neu;
    if ($('#bilddrive')) $('#bilddrive').disabled = neu;   // erst speichern, dann nach Google Drive
    $('#hellinfo').textContent = neu ? 'noch nicht gespeichert' : '';
    geaendert = neu;
  };
  [...felder, sf, sw].filter(Boolean).forEach(x => x.addEventListener('input', e => { e.stopPropagation(); malen(felder.map(y => +y.value)); }));
  $('#hellnull').addEventListener('click', () => malen(NULL, 0, 0));
}

function halbieren(w, werte) {   // beide Haelften in ein einziges Bild zeichnen: zwei Bilder uebereinander zeigen an der Naht je nach Bildschirm einen Strich
  const l = $('.l', w), r = $('.r', w);
  if (!l || !r || !l.naturalWidth || !r.naturalWidth) return;
  let c = $('canvas', w);
  if (!c) { c = document.createElement('canvas'); w.append(c); }
  const b = c.width = l.naturalWidth, h = c.height = l.naturalHeight, naht = Math.round(b * 127 / 295), x = c.getContext('2d', {willReadFrequently: true});
  x.drawImage(l, 0, 0);
  x.drawImage(r, naht * r.naturalWidth / b, 0, (b - naht) * r.naturalWidth / b, r.naturalHeight, naht, 0, b - naht, h);
  const [tl, tr] = [l, r].map(i => {   // je Farbe: alter Wert -> neuer Wert
    const f = farbe(werte[i.dataset.nr]), da = farbe(zahlen(i.dataset.basis));
    return f.every((y, k) => Math.abs(y / da[k] - 1) < .001) ? null : f.map((y, k) => Uint8ClampedArray.from({length: 256}, (_, v) => v * y / da[k]));
  });
  if (!tl && !tr) return;
  const bild = x.getImageData(0, 0, b, h), d = bild.data, my = h * 113.5 / 236, radius = b * 69.7 / 295;
  for (let y = Math.max(0, Math.ceil(my - radius)); y < Math.min(h, my + radius); y++) {
    const breite = Math.sqrt(radius * radius - (y - my) ** 2);
    for (let s = Math.ceil(naht - breite); s < naht + breite; s++) {
      const m = s < naht ? tl : tr, i = 4 * (y * b + s);
      if (m) { d[i] = m[0][d[i]]; d[i + 1] = m[1][d[i + 1]]; d[i + 2] = m[2][d[i + 2]]; }
    }
  }
  x.putImageData(bild, 0, 0);
}

function teilen() {   // Geteilte Iris: links die eine, rechts die andere Haelfte
  const l = $('#tlinks'), r = $('#trechts'), k = $('#tspeichern'), ki = $('#tki');
  const fl = ARTEN.map(a => $('#tl' + a)), fr = ARTEN.map(a => $('#tr' + a));
  if (!l || !fl[0]) return;
  const wahl = $$('.halb.wahl img'), werte = Object.fromEntries(wahl.map(i => [i.dataset.nr, zahlen(i.dataset.werte)]));   // Regler gehoeren zum Bild
  let vorher = [l.value, r.value];
  const malen = start => {
    stellen(fl, werte[l.value]); stellen(fr, werte[r.value]);
    wahl.forEach(i => { i.className = i.dataset.nr === l.value ? 'l' : i.dataset.nr === r.value ? 'r' : ''; });
    $$('.halb').forEach(w => halbieren(w, werte));
    vorher = [l.value, r.value];
    k.disabled = [l.value, r.value, werte[l.value], werte[r.value]].join('|') === k.dataset.da;
    if ($('#tdrive')) $('#tdrive').disabled = !k.disabled;   // erst speichern, dann nach Google Drive
    ki.disabled = 'laeuft' in ki.dataset && k.disabled;
    if (start !== true) geaendert = !k.disabled;
  };
  l.addEventListener('change', () => { if (l.value === r.value) r.value = vorher[0]; malen(); });
  r.addEventListener('change', () => { if (l.value === r.value) l.value = vorher[1]; malen(); });
  for (const [felder, seite] of [[fl, l], [fr, r]])
    felder.forEach(x => x.addEventListener('input', e => { e.stopPropagation(); werte[seite.value] = felder.map(y => +y.value); malen(); }));
  $('#ttauschen').addEventListener('click', () => { [l.value, r.value] = [r.value, l.value]; malen(); });
  $('#tnull').addEventListener('click', () => { werte[l.value] = NULL; werte[r.value] = NULL; malen(); });
  $$('.halb img').forEach(i => i.addEventListener('load', () => $$('.halb').forEach(w => halbieren(w, werte))));
  malen(true);
}
// <<< Regler

// ------------------------------------------------------------------ Creator
/* Zweig "creator": creator.json kommt vom Laptop (tools/creator_uebersicht.py), pflege.json schreibt nur diese Seite,
   versand.json der Laptop (tools/creator_versand.py), wenn die Versandbestaetigung draussen ist. */
const BEREIT = 'bereit für Versand';
const GRUPPEN = {zusage: 'Zusagen', versand: 'Bereit für Versand', gespraech: 'Im Gespräch', angeschrieben: 'Angeschrieben', geplant: 'Geplant', absage: 'Abgesagt', rueck: 'Nicht zustellbar'};
const SCHRITTE = {'zugesagt': 'bereit', 'Foto da': 'bereit', 'in Arbeit': 'in_bearbeitung', [BEREIT]: 'bereit', 'verschickt': 'in_bearbeitung', 'Reel online': 'abgeschlossen', 'abgebrochen': ''};
const SPRACHEN = {de: 'Deutsch', en: 'Englisch', fr: 'Französisch'}, MOTIVE = {tier: 'Tier-Iris', mensch: 'Eigene Iris'};
const PFLEGE = ['status', 'stueck', 'verschickt', 'erhalten', 'reel', 'roh', 'rohlink', 'notiz'];
const rang = s => Object.keys(SCHRITTE).indexOf(s), fallVon = c => (stand.creator || {})[c.nummer];
const inGruppe = (c, g) => g === 'versand' ? c.gruppe === 'zusage' && c.status === BEREIT : c.gruppe === g;
const esc = t => String(t ?? '').replace(/[&<>"']/g, z => `&#${z.charCodeAt(0)};`);
const istCreator = () => /^#\/creator(\?|$)/.test(location.hash);
const tag = t => /^\d{4}-\d\d-\d\d/.test(t || '') ? t.slice(8, 10) + '.' + t.slice(5, 7) + '.' + t.slice(0, 4) : '';
const heute = () => new Date().toLocaleDateString('sv');
const reelBis = c => { if (!/^\d{4}-\d\d-\d\d$/.test(c.erhalten || '')) return ''; const d = new Date(c.erhalten + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 14); return d.toISOString().slice(0, 10); };

const https = t => /^https:\/\//i.test(t || '') ? t : '';
const reelDa = c => c.status === 'Reel online' || !!https(c.reel), rohDa = c => c.roh === 'da' || !!https(c.rohlink);
const extern = (url, text, klasse = '') => `<a class="${klasse}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`;
const marke = (da, ja, nein, url) => `<span class="badge b-${da ? 'abgeschlossen' : ''}">${da ? ja : nein}${da && url ? ' · ' + extern(url, 'ansehen') : ''}</span>`;
function webLink(c) {   // Link aus dem Profil, oft Linktree mit weiteren Kanaelen
  try { const u = new URL(/^https?:/i.test(c.web) ? c.web : 'https://' + c.web); return c.web && /^https?:$/.test(u.protocol) ? extern(u.href, u.hostname.replace(/^www\./, ''), 'btn hell klein') : ''; } catch { return ''; }
}

async function creatorDatei(sha) { return sha ? JSON.parse(await (await api('/git/blobs/' + sha, {}, true)).text()) : null; }

async function creatorBaum() {
  try { return Object.fromEntries((await api('/git/trees/creator?' + Date.now())).tree.map(x => [x.path, x.sha])); }
  catch (e) { if (e.code === 404) return {}; throw e; }   // Zweig fehlt noch: kein Grund zum Abmelden
}

function versandTeil(c) {   // Knopf, solange nichts verschickt ist, danach der Stand der Mail
  const v = c.mail && c.versand && c.versand.auftrag === c.mail ? c.versand : null, fehler = v && v.status !== 'gesendet';
  let t = '';
  if (v && !fehler) t = `<p class="mut k">Versandbestätigung per Mail gesendet am ${tag(v.am)}${c.sendung ? ', Sendungsnummer ' + esc(c.sendung) : ''}.</p>`;
  else if (fehler) t = `<p class="achtung">Die Versandbestätigung ging nicht raus: ${esc(v.status)}</p>`;
  else if (c.mail) t = `<div class="reihe links"><span class="mut k">Die Versandbestätigung geht in wenigen Minuten raus, sobald Leandros Laptop an ist.</span>
<button class="btn still" type="button" data-zurueck="${esc(c.handle)}">Rückgängig</button></div>`;
  if (c.status === BEREIT || fehler) t += `<form class="versand" data-versand="${esc(c.handle)}"><label>Sendungsnummer (freiwillig)<input type="text" name="sendung" value="${esc(c.sendung)}" maxlength="40" pattern="[A-Za-z0-9. \\-]{6,40}" title="Nur Buchstaben, Zahlen, Punkte und Striche"></label>
<button type="submit">Versand</button><p class="mut k">Setzt den Status auf verschickt und schickt ${esc((c.name || '@' + c.handle).split(' ')[0])} die Versandbestätigung per Mail.</p></form>`;
  return t;
}

function creatorZeile(c) {
  const seit = c.angeschrieben ? 'angeschrieben am ' + tag(c.angeschrieben) : 'noch nicht angeschrieben';
  const fakten = [c.nummer, c.follower ? c.follower.toLocaleString('de-CH') + ' Follower' : '', MOTIVE[c.motiv], SPRACHEN[c.sprache] && 'Mail ' + SPRACHEN[c.sprache], seit].filter(Boolean).join(' · ');
  const bis = reelBis(c), spaet = bis && bis < heute() && !reelDa(c) && c.status !== 'abgebrochen';
  const zusage = c.gruppe === 'zusage';
  const feld = (n, text, typ) => `<div class="feld"><label>${text}<input type="${typ}" name="${n}" value="${esc(c[n])}" maxlength="300"></label></div>`;
  return `<div class="creator"><div class="reihe"><div><a class="name" href="https://www.instagram.com/${encodeURIComponent(c.handle)}/" target="_blank" rel="noopener noreferrer">@${esc(c.handle)}</a>
<p class="mut k">${esc([c.name, fakten].filter(Boolean).join(' · '))}</p></div>
<span class="badge b-${zusage ? SCHRITTE[c.status] : ''}">${esc(zusage ? c.status : GRUPPEN[c.gruppe] || c.gruppe)}</span></div>
${zusage && (c.stueck || bis) ? `<p>${[c.stueck && esc(c.stueck), bis && `<span class="${spaet ? 'achtung' : ''}">Reel bis ${tag(bis)}${spaet ? ', überfällig' : ''}</span>`].filter(Boolean).join(' · ')}</p>` : ''}
<div class="reihe links">${extern(`https://www.instagram.com/${encodeURIComponent(c.handle)}/`, 'Instagram', 'btn hell klein')}${webLink(c)}${zusage ? marke(reelDa(c), 'Reel gepostet', 'Reel noch nicht gepostet', https(c.reel)) + marke(rohDa(c), 'Rohmaterial da', 'Rohmaterial fehlt', https(c.rohlink)) : ''}${zusage && c.nummer ? `<a class="btn hell klein" href="${fallVon(c) ? '#/fall/' + esc(fallVon(c).fall) + '">Iris-Fall öffnen' : '#/?' + esc(new URLSearchParams({creator: c.nummer, name: c.name || c.handle})) + '">Iris-Fall anlegen'}</a>` : ''}</div>
${zusage ? versandTeil(c) : ''}
${c.notiz ? `<p class="notiz">${esc(c.notiz)}</p>` : ''}
${zusage ? `<details class="mehr"><summary class="btn hell klein">Bearbeiten</summary><form data-creator="${esc(c.handle)}" data-status="${esc(c.status)}"><div class="felder">
<div class="feld"><label>Status<select name="status">${Object.keys(SCHRITTE).map(s => `<option${s === c.status ? ' selected' : ''}>${s}</option>`).join('')}</select></label></div>
${feld('stueck', 'Schmuckstück', 'text')}${feld('verschickt', 'Verschickt am', 'date')}${feld('erhalten', 'Erhalten am (ab dann 14 Tage fürs Reel)', 'date')}${feld('reel', 'Link zum Reel (heisst: gepostet)', 'url')}
<div class="feld"><label>Rohmaterial<select name="roh"><option value="">fehlt noch</option><option value="da"${rohDa(c) ? ' selected' : ''}>ist da</option></select></label></div>
${feld('rohlink', 'Link zum Rohmaterial, z. B. Drive (freiwillig)', 'url')}</div>
<div class="feld"><label>Notiz (keine Postadressen)<textarea name="notiz" rows="2" maxlength="1000">${esc(c.notiz)}</textarea></label></div>
<button type="submit">Speichern</button></form></details>` : ''}</div>`;
}

async function creatorZeigen(immer) {
  const lauf = ++rennen;
  if (!gezeigt.startsWith('creator')) document.body.classList.add('laedt-seite');
  let b, d, p, vs;
  const art = () => 'creator' + location.hash + b['creator.json'] + b['pflege.json'] + b['versand.json'] + JSON.stringify(stand.creator || {});
  try {
    b = await creatorBaum();
    if (!immer && gezeigt === art()) return;
    [d, p, vs] = await Promise.all([creatorDatei(b['creator.json']), creatorDatei(b['pflege.json']), creatorDatei(b['versand.json'])]);
  } finally { if (lauf === rennen) document.body.classList.remove('laedt-seite'); }
  if (lauf !== rennen) return;
  document.title = 'Creator · Auralie';
  if (!d) { main.innerHTML = '<div class="card">Noch keine Creator-Daten.</div>'; gezeigt = 'creator'; return; }
  const alle = d.creator.map(c => {
    if (c.gruppe !== 'zusage') return c;
    const x = {...c, ...((p || {})[c.handle] || {})};
    if (!(x.status in SCHRITTE)) x.status = 'zugesagt';   // "bei Noemi" heisst: zugesagt, noch nichts weiter eingetragen
    if (fallVon(x) && rang(fallVon(x).stand) > rang(x.status)) x.status = fallVon(x).stand;   // Iris-Fall ist weiter als der Eintrag
    x.versand = (vs || {})[c.handle];
    return x;
  });
  const zahl = g => alle.filter(c => inGruppe(c, g)).length;
  const wunsch = new URLSearchParams(location.hash.split('?')[1]).get('filter'), filter = GRUPPEN[wunsch] ? wunsch : 'zusage';
  const reihe = alle.filter(c => inGruppe(c, filter));
  const zahlen = [['Gefunden', d.gefunden], ['Angeschrieben', alle.filter(c => c.angeschrieben).length],
    ['Geantwortet', zahl('zusage') + zahl('gespraech') + zahl('absage')], ['Zugesagt', zahl('zusage')], ['Reels gepostet', alle.filter(c => c.gruppe === 'zusage' && reelDa(c)).length], ['Rohmaterial da', alle.filter(c => c.gruppe === 'zusage' && rohDa(c)).length]];
  const gleich = gezeigt.startsWith('creator' + location.hash), oben = gleich ? scrollY : 0;
  main.classList.toggle('neu', !gleich);
  main.innerHTML = `<div class="oben"><h1>Creator</h1><p class="mut k">Stand ${tag(d.stand)}, ${esc(d.stand.slice(11, 16))} Uhr</p></div>
<dl class="zahlen">${zahlen.map(([t, n]) => `<div><dt>${t}</dt><dd>${Number(n).toLocaleString('de-CH')}</dd></div>`).join('')}</dl>
<nav class="tabs wischen" aria-label="Creator filtern">${Object.entries(GRUPPEN).filter(([g]) => g !== 'rueck' || zahl(g)).map(([g, t]) => `<a href="#/creator?filter=${g}"${g === filter ? ' class="an" aria-current="page"' : ''}>${t}<i>${zahl(g)}</i></a>`).join('')}</nav>
<div class="card creatorliste">${reihe.map(creatorZeile).join('') || '<div class="leerliste"><b>Niemand hier</b>In dieser Gruppe ist gerade kein Creator.</div>'}</div>`;
  gezeigt = art(); geaendert = false;
  scrollTo(0, oben);
}

async function creatorSpeichern(f, knopf = $('button', f)) {
  const w = new FormData(f), neu = Object.fromEntries(PFLEGE.map(k => [k, String(w.get(k) || '').trim()]));
  if ([neu.reel, neu.rohlink].some(x => x && !https(x))) return melden('Die Links müssen mit https:// beginnen.', true);
  return pflegeAendern(f.dataset.creator, knopf, alt => ({...alt, ...neu,   // Status nicht angefasst: weiter dem Iris-Fall folgen
    status: neu.status === f.dataset.status ? alt.status || '' : neu.status}));
}

const versenden = f => pflegeAendern(f.dataset.versand, $('button', f), alt => ({...alt, status: 'verschickt', verschickt: heute(),
  sendung: $('input', f).value.trim(), mail: new Date().toISOString()}), 'Verschickt. Die Versandbestätigung geht automatisch raus.');
const versandZurueck = k => pflegeAendern(k.dataset.zurueck, k, ({mail, verschickt, ...alt}) => ({...alt, status: BEREIT}));

async function pflegeAendern(handle, knopf, fn, fertig = 'Gespeichert.') {
  knopf.disabled = true; melden('Wird gespeichert ...');
  try {
    for (let v = 0; ; v++) {   // frisch lesen, nur diesen Creator aendern: Eintraege anderer bleiben
      const sha = (await creatorBaum())['pflege.json'], p = await creatorDatei(sha) || {};
      p[handle] = fn(p[handle] || {});
      try {
        await api('/contents/pflege.json', {method: 'PUT', body: JSON.stringify({message: 'Creator', branch: 'creator', ...(sha ? {sha} : {}),
          content: await base64(new Blob([JSON.stringify(p, null, 1)]))})});
        break;
      } catch (e) { if (v >= 4 || ![409, 422].includes(e.code)) throw e; await new Promise(r => setTimeout(r, 700 * (v + 1))); }
    }
    geaendert = false;
    if (istCreator()) await creatorZeigen(true);
    melden(fertig); setTimeout(() => { if ($('#meldung').textContent === fertig) melden(''); }, 5000);
  } catch (e) {
    knopf.disabled = false;
    if (e instanceof Abgemeldet) return stoerung(e);
    melden('Hat nicht geklappt (' + e.message + '). Bitte nochmal versuchen.', true);
  }
}

// ------------------------------------------------------------------ Auftraege
const base64 = blob => new Promise((ok, nein) => {
  const l = new FileReader(); l.onload = () => ok(l.result.split(',')[1]); l.onerror = nein; l.readAsDataURL(blob);
});

async function ablegen(name, blob) {
  const koerper = JSON.stringify({message: 'Auftrag', branch: 'auftraege', content: await base64(blob)});
  for (let v = 0; ; v++) {
    try { return await api('/contents/auftraege/' + name, {method: 'PUT', body: koerper}); }
    catch (e) {
      if (e instanceof Abgemeldet || v >= 4 || (e.code && e.code !== 409 && e.code < 500)) throw e;
      await new Promise(r => setTimeout(r, 800 * (v + 1)));
    }
  }
}

async function auftrag(pfad, felder = {}, foto = null, fotos = []) {
  if (wartetAuf) return;
  const gross = [foto, ...fotos].find(x => x && x.size > 25e6);
  if (gross) return melden(`Das Bild ${gross.name} ist zu gross (maximal 25 MB).`, true);
  if (fotos.length > 20) return melden('Bitte höchstens 20 Bilder auf einmal.', true);
  const zufall = [...crypto.getRandomValues(new Uint8Array(8))].map(b => (b % 36).toString(36)).join('');
  const id = Date.now() + '-' + zufall;
  wartetAuf = {id, seit: Date.now()};
  main.classList.add('wartet');
  melden('Wird übermittelt ...');
  try {
    if (foto) await ablegen(id + '.foto', foto);
    for (const [i, x] of fotos.entries()) {   // nacheinander, sonst kommen sich die Ablagen in die Quere
      if (fotos.length > 1) melden(`Bild ${i + 1} von ${fotos.length} wird übermittelt ...`);
      await ablegen(`${id}.${i + 1}.foto`, x);
    }
    await ablegen(id + '.json', new Blob([JSON.stringify({pfad, felder, ...(foto ? {foto_name: foto.name} : {}), ...(fotos.length ? {foto_namen: fotos.map(x => x.name)} : {})})]));
    await api('/actions/workflows/lauf.yml/dispatches', {method: 'POST', body: '{"ref":"main"}'});
    geaendert = false;
    melden('Gespeichert. Die Verarbeitung dauert etwa eine Minute ...');
  } catch (e) {
    wartetAuf = null; main.classList.remove('wartet');
    if (e instanceof Abgemeldet) return stoerung(e);
    melden('Hat nicht geklappt (' + e.message + '). Bitte nochmal versuchen.', true);
  }
}

/* Noemis bisheriges Programm: ein Ordner je Fall mit fall.json. Hochgeladen wird nur, was in fall.json steht. */
async function importieren(liste) {
  if (wartetAuf) return;
  const dateien = new Map([...liste].map(d => [d.webkitRelativePath.normalize('NFC'), d]));
  const faelle = [], schon = new Set(stand.importiert || []), probleme = [];
  let uebersprungen = 0;
  for (const [weg, d] of dateien) {
    if (!weg.endsWith('/fall.json')) continue;
    const ordner = weg.slice(0, -9);
    try {
      const f = JSON.parse((await d.text()).replace(/^\uFEFF/, ''));
      if (schon.has(String(f.bestellnummer).trim().replace(/^#+/, '').trim())) { uebersprungen++; continue; }
      const kette = k => Object.values((k || {}).schritte || {}).map(s => s.datei);
      const wege = [f.original, ...kette(f), 'schritte/final_gross.png', f.final, f.final_4x, (f.ersatz || {}).original, ...kette(f.ersatz),
        (f.endbild_quelle || {}).datei, ...(f.eigene_schritte || []).map(s => s.datei)];
      const teile = [...new Set(wege.filter(Boolean).map(w => w.replaceAll('\\', '/')))].filter(w => dateien.has(ordner + w.normalize('NFC')))
        .map(w => [w, dateien.get(ordner + w.normalize('NFC'))]);
      const gross = teile.find(([, x]) => x.size > 25e6);
      if (gross || teile.length > 39) { probleme.push(`${f.bestellnummer} ${f.name} (Bilder zu gross oder zu viele)`); continue; }
      faelle.push({name: `${f.bestellnummer} ${f.name}`, teile: [['fall.json', d], ...teile]});
    } catch { probleme.push(ordner.split('/').at(-2) + ' (nicht lesbar)'); }
  }
  if (!faelle.length) return melden(probleme.length ? 'Nicht übernommen: ' + probleme.join(', ') : uebersprungen ? 'Diese Fälle sind schon alle hier.'
    : 'In diesem Ordner sind keine Fälle. Bitte den Ordner «Faelle» wählen.', !uebersprungen || !!probleme.length);
  const ids = [], starten = () => api('/actions/workflows/lauf.yml/dispatches', {method: 'POST', body: '{"ref":"main"}'});
  const warnen = e => { e.preventDefault(); };
  wartetAuf = {id: '', seit: Infinity};
  main.classList.add('wartet'); addEventListener('beforeunload', warnen);
  try {
    for (const [n, f] of faelle.entries()) {
      const id = Date.now() + '-' + [...crypto.getRandomValues(new Uint8Array(8))].map(b => (b % 36).toString(36)).join('');
      for (const [i, [, x]] of f.teile.entries()) {
        melden(`Fall ${n + 1} von ${faelle.length} (${f.name}): Datei ${i + 1} von ${f.teile.length}. Bitte Fenster offen lassen ...`);
        await ablegen(`${id}.${i + 1}.foto`, x);
      }
      await ablegen(id + '.json', new Blob([JSON.stringify({pfad: '/import', felder: {}, foto_namen: f.teile.map(t => t[0])})]));
      ids.push(id);
      if (n % 8 === 7) await starten();
    }
    await starten();
    geaendert = false;
    wartetAuf = {id: ids.at(-1), ids, probleme, seit: Date.now()};
    melden('Hochgeladen. Die Fälle werden jetzt eingerichtet, das dauert ein paar Minuten ...');
  } catch (e) {
    wartetAuf = null; main.classList.remove('wartet');
    if (ids.length) starten().catch(() => {});
    if (e instanceof Abgemeldet) return stoerung(e);
    melden(`Unterbrochen nach ${ids.length} von ${faelle.length} Fällen (${e.message}). In ein paar Minuten nochmal starten, es geht dort weiter.`, true);
  } finally { removeEventListener('beforeunload', warnen); }
}

function antwortPruefen() {
  if (wartetAuf && wartetAuf.ids) {
    const alle = stand.antworten || {}, a = wartetAuf.ids.map(i => alle[i]);
    if (a.every(Boolean)) {
      const fehler = [...wartetAuf.probleme, ...a.filter(x => x.fehler).map(x => x.fehler)], neu = a.filter(x => x.neu).length;
      wartetAuf = null; main.classList.remove('wartet');
      melden(`${neu} ${neu === 1 ? 'Fall' : 'Fälle'} übernommen.` + (fehler.length ? ' Nicht übernommen: ' + fehler.join(', ') : ''), !!fehler.length);
      history.replaceState(null, '', '#/?filter=alle');   // ohne hashchange, sonst verschwindet die Meldung
      return false;
    }
    if (Date.now() - wartetAuf.seit < 30 * 60000) return false;
  }
  const a = wartetAuf && (stand.antworten || {})[wartetAuf.id];
  if (a) {
    wartetAuf = null; main.classList.remove('wartet');
    melden(a.fehler || '', !!a.fehler);
    if (a.ziel && '#' + a.ziel !== location.hash) { location.hash = a.ziel; return true; }
  } else if (wartetAuf && Date.now() - wartetAuf.seit > 6 * 60000) {
    wartetAuf = null; main.classList.remove('wartet');
    melden('Dauert ungewöhnlich lange. Der Klick ist gespeichert und wird beim nächsten Lauf erledigt.', true);
  }
  return false;
}

// ------------------------------------------------------------------ Anmeldungen
const b64url = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function verbinden(dienst) {
  const state = b64url(crypto.getRandomValues(new Uint8Array(24)));
  const pruef = b64url(crypto.getRandomValues(new Uint8Array(48)));
  sessionStorage.setItem('verbinden', JSON.stringify({dienst, state, pruef}));
  if (dienst === 'higgsfield') {
    if (!stand.higgsfield_client) return melden('Higgsfield ist gerade nicht erreichbar. Bitte später nochmal.', true);
    location.href = 'https://mcp.higgsfield.ai/oauth2/authorize?' + new URLSearchParams({
      response_type: 'code', client_id: stand.higgsfield_client, redirect_uri: HIER, state,
      scope: 'openid email offline_access', code_challenge: b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pruef))),
      code_challenge_method: 'S256', resource: 'https://mcp.higgsfield.ai/mcp'});
  } else {
    location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
      client_id: stand.google_client, redirect_uri: HIER, response_type: 'code',
      scope: 'https://www.googleapis.com/auth/drive.file', access_type: 'offline', prompt: 'consent', state});
  }
}

async function rueckkehr() {   // zurueck von Higgsfield oder Google
  const p = new URLSearchParams(location.search);
  if (!p.has('state')) return;
  history.replaceState(null, '', HIER);
  const v = JSON.parse(sessionStorage.getItem('verbinden') || '{}');
  sessionStorage.removeItem('verbinden');
  if (!v.state || v.state !== p.get('state') || !p.get('code')) return melden('Anmeldung abgebrochen. Bitte nochmal versuchen.', true);
  await auftrag(`/${v.dienst}/code`, {code: p.get('code'), pruef: v.pruef});
}

// ------------------------------------------------------------------ Passwort
/* zugang.json liegt oeffentlich und enthaelt den GitHub-Schluessel, verschluesselt mit dem Team-Passwort
   (PBKDF2, AES-GCM). Darum muss das Passwort lang sein. */
const RUNDEN = 1000000, MINDESTENS = 14;
const vonB64 = t => Uint8Array.from(atob(t), z => z.charCodeAt(0)), zuB64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));

async function geheimschluessel(passwort, salz, runden) {
  const roh = await crypto.subtle.importKey('raw', new TextEncoder().encode(passwort.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt: salz, iterations: runden}, roh,
    {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
}

async function einpacken(key, passwort) {
  const salz = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const daten = await crypto.subtle.encrypt({name: 'AES-GCM', iv}, await geheimschluessel(passwort, salz, RUNDEN), new TextEncoder().encode(key));
  return {zeit: Date.now(), runden: RUNDEN, salz: zuB64(salz), iv: zuB64(iv), daten: zuB64(daten)};
}

async function auspacken(z, passwort) {
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: vonB64(z.iv)},
      await geheimschluessel(passwort, vonB64(z.salz), z.runden), vonB64(z.daten)));
  } catch { throw new Error('Das Passwort stimmt nicht.'); }
}

async function zugangLesen() {   // null = noch kein Passwort gesetzt
  const r = await fetch('zugang.json?' + Date.now(), {cache: 'no-store'});
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('Die Seite ist gerade nicht erreichbar. Bitte neu laden.');
  return r.json();
}

function merken(key, zeit) { localStorage.setItem('iris', key); localStorage.setItem('iriszeit', zeit); }
function vergessen() { localStorage.removeItem('iris'); localStorage.removeItem('iriszeit'); }

const karte = innen => { gezeigt = ''; rennen++; main.classList.remove('wartet'); main.innerHTML = `<div class="card tor">${innen}</div>`; };
const passwortfeld = (name, text, art) => `<div class="feld"><label for="${name}">${text}</label><input type="password" id="${name}" name="${name}" autocomplete="${art}" required></div>`;

async function login(fehler = '') {
  $('#ab').hidden = $('#pw').hidden = $('#nav').hidden = true; melden(fehler, !!fehler);
  let z;
  try { z = await zugangLesen(); } catch (e) { karte('<h2>Anmelden</h2>'); return melden(e.message, true); }
  if (!z) return einrichten(true);
  karte(`<h2>Willkommen</h2><p class="mut">Melde dich mit dem Team-Passwort an.</p><form id="login">${passwortfeld('passwort', 'Passwort', 'current-password')}
<button class="voll" type="submit">Anmelden</button></form>
<p class="mut">Nur einmal nötig, dieser Browser merkt es sich. <a href="#" id="neu">Zugang neu einrichten</a></p>`);
}

function einrichten(neu) {   // neu = mit GitHub-Schluessel, sonst nur Passwort wechseln
  karte(`<h2>${neu ? 'Zugang einrichten' : 'Passwort ändern'}</h2><form id="zugang" data-neu="${neu ? 1 : ''}">
${neu ? passwortfeld('key', 'GitHub-Schlüssel (nur für die Einrichtung)', 'off') : passwortfeld('alt', 'Bisheriges Passwort', 'current-password')}
${passwortfeld('p1', `Neues Passwort (mindestens ${MINDESTENS} Zeichen, am besten vier zufällige Wörter)`, 'new-password')}
${passwortfeld('p2', 'Neues Passwort wiederholen', 'new-password')}
<button class="voll" type="submit">Speichern</button></form><p class="mut">Das Passwort gilt für alle, die mit dem Programm arbeiten.</p>`);
}

async function zugangSpeichern(f) {
  const w = Object.fromEntries(new FormData(f)), knopf = $('button', f);
  if (w.p1.length < MINDESTENS) return melden(`Das Passwort braucht mindestens ${MINDESTENS} Zeichen.`, true);
  if (new Set(w.p1).size < 6) return melden('Das Passwort ist zu einfach.', true);
  if (w.p1 !== w.p2) return melden('Die beiden Passwörter sind nicht gleich.', true);
  knopf.disabled = true; melden('Wird gespeichert ...');
  const vorher = [schluessel(), localStorage.getItem('iriszeit') || 0];
  try {
    const key = f.dataset.neu ? w.key.trim() : await auspacken(await zugangLesen(), w.alt);
    const z = await einpacken(key, w.p1), ziel = OEFFENTLICH + '/contents/zugang.json';
    merken(key, z.zeit);
    await api('/actions/workflows/lauf.yml/dispatches', {method: 'POST', body: '{"ref":"main"}'});   // prueft die Rechte gleich mit
    const alt = await api('', {}, false, ziel).catch(e => { if (e.code === 404) return {}; throw e; });
    await api('', {method: 'PUT', body: JSON.stringify({message: 'Zugang', content: btoa(JSON.stringify(z)), ...(alt.sha ? {sha: alt.sha} : {})})}, false, ziel);
    await start();
    melden('Passwort gespeichert. In etwa zwei Minuten können sich alle damit anmelden.');
  } catch (e) {
    vorher[0] ? merken(...vorher) : vergessen();
    knopf.disabled = false;
    melden(e instanceof Abgemeldet ? 'GitHub kennt diesen Schlüssel nicht.'
      : e.code === 403 || e.code === 404 ? 'Dem Schlüssel fehlen Rechte. Er braucht beide Repositories mit Contents und Actions auf "Read and write".' : e.message, true);
  }
}

// ------------------------------------------------------------------ Bedienung
document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  if (e.submitter) e.submitter.classList.add('dreht');
  if (f.id === 'login') {
    const knopf = $('button', f); knopf.disabled = true; melden('Wird geprüft ...');
    try {
      const z = await zugangLesen();
      merken(await auspacken(z, $('input', f).value), z.zeit);
      return await start();
    } catch (x) { knopf.disabled = false; return melden(x.message, true); }
  }
  if (f.id === 'zugang') return zugangSpeichern(f);
  if (f.dataset.creator) return creatorSpeichern(f);
  if (f.dataset.versand) return versenden(f);
  const pfad = f.getAttribute('action') || '';
  if (pfad === '/import') return importieren($('input[type=file]', f).files);
  if (pfad === '/verbinden') return verbinden('higgsfield');
  if (pfad === '/drive/verbinden') return verbinden('drive');
  const felder = {}, fotos = []; let foto = null;
  for (const [k, v] of new FormData(f, e.submitter)) {   // mit dem Knopf, der gedrueckt wurde
    if (!(v instanceof File)) felder[k] = v;
    else if (v.size) { if (k === 'fotos') fotos.push(v); else foto = v; }
  }
  auftrag(pfad, felder, foto, fotos);
});

document.addEventListener('click', async e => {
  if (e.target.id === 'neu') { e.preventDefault(); melden(''); return einrichten(true); }
  const zurueck = e.target.closest('[data-zurueck]');
  if (zurueck) return versandZurueck(zurueck);
  const a = e.target.closest('a[data-datei]');
  if (a) {
    e.preventDefault();
    a.classList.add('laedt-bild');
    const fenster = a.hasAttribute('download') ? null : open('', '_blank');
    try {
      const url = await bild(...dateipfad(a.dataset.datei));
      if (fenster) return void (fenster.location = url);
      const l = document.createElement('a'); l.href = url; l.download = a.getAttribute('download'); l.click();
    } catch { if (fenster) fenster.close(); melden('Das Bild konnte nicht geladen werden.', true); }
    finally { a.classList.remove('laedt-bild'); }
    return;
  }
  const w = e.target.closest('main a[href^="#/"]');
  if (w && w.getAttribute('href') !== location.hash) w.classList.add('klick');
  const z = e.target.closest('[data-ziel]');
  if (z) location.hash = z.dataset.ziel;
});

$('#meldung').addEventListener('click', () => { if (!wartetAuf) melden(''); });
main.addEventListener('input', () => { geaendert = true; });
main.addEventListener('change', e => {
  const f = /^fotos?$/.test(e.target.name) && e.target.files[0];
  if (!f) return;
  if ('sofort' in e.target.dataset) return e.target.form.requestSubmit();   // Foto der Kette: gleich hochladen
  const w = e.target.parentElement, v = $('img', w);
  $('small', w).textContent = e.target.files.length > 1 ? e.target.files.length + ' Bilder gewählt' : f.name;
  v.onload = () => { v.style.display = 'block'; }; v.onerror = () => { v.style.display = 'none'; };   // HEIC zeigt nicht jeder Browser
  v.src = URL.createObjectURL(f);
});
addEventListener('hashchange', () => { if (schluessel()) { if (!wartetAuf) melden(''); zeigen().catch(stoerung); } });
$('#ab').addEventListener('click', () => { vergessen(); location.href = HIER; });
$('#pw').addEventListener('click', () => { melden(''); einrichten(false); geaendert = true; });

function stoerung(e) {
  if (e instanceof Abgemeldet || e.code === 404) { vergessen(); login('Der GitHub-Schlüssel ist abgelaufen. Der Zugang muss neu eingerichtet werden.'); }
  else if (e.code === 403) melden('GitHub nimmt gerade keine Anfragen an. Die Seite versucht es weiter.', true);
}

const skript = t => (/app\.js\?v=\w+/.exec(t) || [''])[0];
async function neueFassung() {   // Ist eine neue Fassung online, laedt sich eine offene Seite selbst neu (je Fassung hoechstens einmal)
  const neu = skript(await (await fetch(HIER, {cache: 'no-cache'})).text());
  if (!neu || neu === skript($('script[src*="app.js"]').src) || sessionStorage.getItem('fassung') === neu || geaendert || wartetAuf) return;
  sessionStorage.setItem('fassung', neu); location.reload();
}

async function takt() {
  if (schluessel() && !document.hidden) {
    await neueFassung().catch(() => {});
    try {
      await laden();
      if (!antwortPruefen() && !geaendert) await zeigen();
    } catch (e) { stoerung(e); }
  }
  setTimeout(takt, wartetAuf ? 4000 : 12000);
}

async function start() {
  if (schluessel()) {   // Passwort inzwischen geaendert: neu anmelden
    const z = await zugangLesen().catch(() => null);
    if (z && z.zeit > Number(localStorage.getItem('iriszeit') || 0)) { vergessen(); return login('Das Passwort wurde geändert. Bitte neu anmelden.'); }
  }
  if (!schluessel()) return login();
  try {
    await laden(); $('#ab').hidden = $('#pw').hidden = $('#nav').hidden = false; melden('');
    await rueckkehr(); await zeigen(true);
  } catch (e) {
    stoerung(e);
    if (schluessel()) melden('GitHub ist nicht erreichbar. Bitte Seite neu laden.', true);
  }
}

if (top === self) start().then(() => setTimeout(takt, 5000));
