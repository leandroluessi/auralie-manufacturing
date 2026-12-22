'use strict';
/* Huelle fuer das private Repository. Diese Dateien sind oeffentlich und enthalten keine Kundendaten.
   Angezeigt werden die Seiten, die github_lauf.py im Zweig "daten" ablegt. Jeder Klick wird ein Auftrag
   im Zweig "auftraege" und startet einen Lauf. */
const REPO = 'leandroluessi/auralie-iris';
const LOKAL = location.hostname === '127.0.0.1';
const API = (LOKAL ? location.origin + '/api' : 'https://api.github.com') + '/repos/' + REPO;
const HIER = location.origin + location.pathname;
const $ = (s, w = document) => w.querySelector(s), $$ = (s, w = document) => [...w.querySelectorAll(s)];
const main = $('#main');
let baum = {}, stand = {}, gezeigt = '', geaendert = false, wartetAuf = null, bilder = new Map(), rennen = 0;

const schluessel = () => localStorage.getItem('iris') || '';
class Abgemeldet extends Error {}

async function api(pfad, opt = {}, roh = false) {
  const r = await fetch(API + pfad, {
    cache: 'no-store', ...opt,
    headers: {Authorization: 'Bearer ' + schluessel(), 'X-GitHub-Api-Version': '2022-11-28',
              Accept: roh ? 'application/vnd.github.raw+json' : 'application/vnd.github+json'}});
  if (r.status === 401) throw new Abgemeldet();
  if (!r.ok) { const e = new Error('GitHub antwortet mit ' + r.status); e.code = r.status; throw e; }
  return roh ? r.blob() : r.status === 204 ? null : r.json();
}

function melden(text, fehler = false) {
  const m = $('#meldung');
  m.hidden = !text; m.textContent = text || ''; m.className = fehler ? 'fehler' : '';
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
  const f = new URLSearchParams(frage).get('filter');
  return `seiten/liste-${['offen', 'abgeschlossen', 'alle'].includes(f) ? f : 'offen'}.html`;
}

async function zeigen(immer = false) {
  const pfad = seitenpfad(), sha = baum[pfad], lauf = ++rennen;
  if (!sha) { main.innerHTML = '<div class="card">Noch keine Daten. Der erste Lauf fehlt noch.</div>'; gezeigt = ''; return; }
  if (!immer && gezeigt === pfad + sha) return;
  const text = await (await api('/git/blobs/' + sha, {}, true)).text();
  if (lauf !== rennen) return;
  const dok = new DOMParser().parseFromString(text, 'text/html');
  const neu = dok.querySelector('main');
  verdrahten(neu);
  const oben = gezeigt.startsWith(pfad) ? scrollY : 0;
  main.replaceChildren(...document.importNode(neu, true).childNodes);
  document.title = dok.title;
  gezeigt = pfad + sha; geaendert = false;
  scrollTo(0, oben);
  $$('img[data-src]').forEach(async i => { try { i.src = await bild(...dateipfad(i.dataset.src)); } catch { i.alt = 'Bild fehlt'; } });
  helligkeit();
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

function helligkeit() {
  const r = $('#hell'), i = $('#endbild');
  if (!r || !i) return;
  const start = r.value, c = document.createElement('canvas'), leer = $('.hellzeile .btn.hell');
  const malen = () => {
    if (!i.naturalWidth) return;
    c.width = i.naturalWidth; c.height = i.naturalHeight;
    const x = c.getContext('2d'), f = c.width / 295;
    x.drawImage(i, 0, 0);
    x.beginPath(); x.arc(127 * f, 113.5 * f, 70 * f, 0, 7); x.clip();
    x.filter = `brightness(${r.value / start})`;
    x.drawImage(i, 0, 0);
    if (i.isConnected) i.replaceWith(c);
    $('#hellwert').innerText = r.value + '%';
    $('#hellspeichern').disabled = r.value === start;
    $('#hellinfo').innerText = r.value === start ? '' : 'noch nicht gespeichert';
  };
  r.addEventListener('input', () => { geaendert = r.value !== start; malen(); });
  leer.addEventListener('click', () => { r.value = 100; geaendert = r.value !== start; malen(); });
  $('#hellspeichern').addEventListener('click', () =>
    auftrag(location.hash.slice(1).split('?')[0] + '/helligkeit', {wert: r.value / 100}));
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

async function auftrag(pfad, felder = {}, foto = null) {
  if (wartetAuf) return;
  if (foto && foto.size > 25e6) return melden('Das Foto ist zu gross (maximal 25 MB).', true);
  const zufall = [...crypto.getRandomValues(new Uint8Array(8))].map(b => (b % 36).toString(36)).join('');
  const id = Date.now() + '-' + zufall;
  wartetAuf = {id, seit: Date.now()};
  main.classList.add('wartet');
  melden('Wird uebermittelt ...');
  try {
    if (foto) await ablegen(id + '.foto', foto);
    await ablegen(id + '.json', new Blob([JSON.stringify({pfad, felder, ...(foto ? {foto_name: foto.name} : {})})]));
    await api('/actions/workflows/lauf.yml/dispatches', {method: 'POST', body: '{"ref":"main"}'});
    geaendert = false;
    melden('Gespeichert. Die Verarbeitung dauert etwa eine Minute ...');
  } catch (e) {
    wartetAuf = null; main.classList.remove('wartet');
    if (e instanceof Abgemeldet) return login('Der Zugangsschluessel ist abgelaufen oder ungueltig.');
    melden('Hat nicht geklappt (' + e.message + '). Bitte nochmal versuchen.', true);
  }
}

function antwortPruefen() {
  const a = wartetAuf && (stand.antworten || {})[wartetAuf.id];
  if (a) {
    wartetAuf = null; main.classList.remove('wartet');
    melden(a.fehler || '', !!a.fehler);
    if (a.ziel && '#' + a.ziel !== location.hash) { location.hash = a.ziel; return true; }
  } else if (wartetAuf && Date.now() - wartetAuf.seit > 6 * 60000) {
    wartetAuf = null; main.classList.remove('wartet');
    melden('Dauert ungewoehnlich lange. Der Klick ist gespeichert und wird beim naechsten Lauf erledigt.', true);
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
    if (!stand.higgsfield_client) return melden('Higgsfield ist gerade nicht erreichbar. Bitte spaeter nochmal.', true);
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

function login(fehler = '') {
  gezeigt = ''; rennen++; $('#ab').hidden = true; melden(fehler, !!fehler);
  main.innerHTML = `<div class="card" style="max-width:420px"><h2>Anmelden</h2><form id="login"><label>Zugangsschluessel</label>
<input type="password" autocomplete="current-password" required><p class="mut">Nur einmal noetig, dieser Browser merkt ihn sich.</p>
<button type="submit">Anmelden</button></form></div>`;
}

// ------------------------------------------------------------------ Bedienung
document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'login') {
    localStorage.setItem('iris', $('input', f).value.trim());
    return start();
  }
  const pfad = f.getAttribute('action') || '';
  if (pfad === '/verbinden') return verbinden('higgsfield');
  if (pfad === '/drive/verbinden') return verbinden('drive');
  const felder = {}; let foto = null;
  for (const [k, v] of new FormData(f)) if (v instanceof File) { if (v.size) foto = v; } else felder[k] = v;
  auftrag(pfad, felder, foto);
});

document.addEventListener('click', async e => {
  const a = e.target.closest('a[data-datei]');
  if (a) {
    e.preventDefault();
    const fenster = a.hasAttribute('download') ? null : open('', '_blank');
    try {
      const url = await bild(...dateipfad(a.dataset.datei));
      if (fenster) return void (fenster.location = url);
      const l = document.createElement('a'); l.href = url; l.download = a.getAttribute('download'); l.click();
    } catch { if (fenster) fenster.close(); melden('Das Bild konnte nicht geladen werden.', true); }
    return;
  }
  const z = e.target.closest('[data-ziel]');
  if (z) location.hash = z.dataset.ziel;
});

main.addEventListener('input', () => { geaendert = true; });
main.addEventListener('change', e => {
  const v = $('#vor');
  if (v && e.target.name === 'foto' && e.target.files[0]) { v.src = URL.createObjectURL(e.target.files[0]); v.style.display = 'block'; }
});
addEventListener('hashchange', () => { if (schluessel()) { if (!wartetAuf) melden(''); zeigen().catch(stoerung); } });
$('#ab').addEventListener('click', () => { localStorage.removeItem('iris'); location.href = HIER; });

function stoerung(e) {
  if (e instanceof Abgemeldet || e.code === 404) { localStorage.removeItem('iris'); login('Der Zugangsschluessel stimmt nicht oder ist abgelaufen.'); }
  else if (e.code === 403) melden('GitHub nimmt gerade keine Anfragen an. Die Seite versucht es weiter.', true);
}

async function takt() {
  if (schluessel() && !document.hidden) {
    try {
      await laden();
      if (!antwortPruefen() && !geaendert) await zeigen();
    } catch (e) { stoerung(e); }
  }
  setTimeout(takt, wartetAuf ? 4000 : 12000);
}

async function start() {
  if (!schluessel()) return login();
  try {
    await laden(); $('#ab').hidden = false; melden('');
    await rueckkehr(); await zeigen(true);
  } catch (e) {
    stoerung(e);
    if (schluessel()) melden('GitHub ist nicht erreichbar. Bitte Seite neu laden.', true);
  }
}

if (top === self) start().then(() => setTimeout(takt, 5000));
