import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import * as A from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import * as D from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { ROAD, STOP_AT } from './road.js?v=1';
import { PLACES, cityKm, cityMin, straight } from './city.js?v=1';
import { PER_KM, total, show, vehicles, drawCertificate } from './green.js?v=1';
import { GOOGLE_MAPS_KEY } from './config.js?v=1';

// On this laptop the app only ever talks to Firebase's local test tools, never the real project.
// This config is public by design; firestore.rules is what protects the data.
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const app = initializeApp(LOCAL ? { projectId: 'demo-pool', apiKey: 'demo' } : {
  projectId: 'adibatla-pool',
  appId: '1:690805246073:web:edc2c670e335b9c395aca8',
  apiKey: 'AIzaSyBrgG0bzGD-27wDHIpv3DQ4ejM_BXleGqQ',
  authDomain: 'adibatla-pool.firebaseapp.com',
  messagingSenderId: '690805246073',
});
const auth = A.getAuth(app), db = D.getFirestore(app);
if (LOCAL) {
  A.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  D.connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

/* ---------- small helpers ---------- */
// STOPS and MAX_COST come from ../data.js. MAX_COST is also enforced in firestore.rules.
const LAST = STOPS.length - 1;
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = D.serverTimestamp;
const IST = 'Asia/Kolkata', HOUR = 3600e3;
const dayKey = d => d.toLocaleDateString('en-CA', { timeZone: IST });
const fmtDay = (d, o = { weekday: 'short', day: 'numeric', month: 'short' }) => d.toLocaleDateString('en-IN', { timeZone: IST, ...o });
const clock = d => d.toLocaleTimeString('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit' }); // for a time box
const fmtTime = d => d.toLocaleTimeString('en-IN', { timeZone: IST, hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
const week = () => Array.from({ length: 7 }, (_, i) => new Date(Date.now() + i * 24 * HOUR));
const start = r => r.startsAt.toDate();
// Rides with a from and a to: "Ride now" posts between any two stops, and all city rides. Planned road rides always start or end at Adibatla.
const isNow = r => r.from != null;
const mins = (a, b) => Math.abs(STOPS[a].min - STOPS[b].min);
const at = (r, stop) => new Date(start(r).getTime() + 6e4 * (isNow(r) ? travel(r, r.from, stop) : r.dir === 'out' ? STOPS[stop].min - STOPS[r.home].min : STOPS[LAST].min - STOPS[stop].min));
// When a ride (or a request on it) stops taking riders. firestore.rules has the same times.
// City rides take riders until they arrive: each pickup closes on its own as the driver passes it (see ahead).
const closes = x => { const r = x.rideId ? rideBy(x.rideId) : x; return isCity(r) ? arrives(r) : x.drop != null || isNow(x) ? new Date(Math.min(+start(x) + HOUR / 2, r ? +arrives(r) : Infinity)) : start(x); };
const gone = x => closes(x) <= new Date();
// Planned rides and all city rides can be changed until they close. "Ride now" on the Adibatla road is too short-lived for that.
// Once a rider has joined, nothing can be edited: they agreed to this ride. firestore.rules refuses it too.
const joined = r => r.taken > 0 || incoming.some(q => q.rideId === r.id && q.status === 'accepted');
const canEdit = r => r.status === 'open' && !gone(r) && (!isNow(r) || isCity(r)) && !joined(r);
// Nobody has a seat, asked for one or was offered one. Only then can the time, places and price change.
const isFree = r => !r.taken && !incoming.some(q => q.rideId === r.id && live(q));
// Chat times. firestore.rules enforces the same ones.
const arrives = r => new Date(start(r).getTime() + 6e4 * (isNow(r) ? travel(r, r.from, r.to) : mins(r.home, LAST)));
const chatEnds = r => new Date(arrives(r).getTime() + HOUR);
const chatOn = r => r?.status === 'open' && new Date() < chatEnds(r);
const lostEnds = r => new Date(start(r).getTime() + 48 * HOUR);
const lostOn = r => r?.status === 'open' && new Date() > arrives(r) && new Date() < lostEnds(r);
const ends = r => isNow(r) ? [spot(r, r.from), spot(r, r.to)] : r.dir === 'out' ? ['LB Nagar', 'Adibatla'] : ['Adibatla', 'LB Nagar'];
// A rider's share. On "Ride now" it is their part of the full-road cost, rounded up to ₹5.
const fare = (r, a, b) => isCity(r) ? (b == null ? r.cost : Math.min(r.cost, fives(r.cost * cityKm(a, b) / cityKm(r.from, r.to)))) : isNow(r) && b != null ? Math.ceil(r.cost * mins(a, b) / mins(0, LAST) / 5) * 5 : r.cost;
// The place beyond LB Nagar: after it on the way back, before it on the way out.
const furtherLabel = dir => dir === 'back' ? 'Going further to' : 'Coming from';
const kind = r => r.vehicle === 'car' ? 'Car' : 'Bike';
const col = name => D.collection(db, name), ref = (...p) => D.doc(db, ...p);
const maxCost = (vehicle, seats) => vehicle === 'bike' ? MAX_COST.bike : seats > 4 ? MAX_COST.bigCar : MAX_COST.car;
const icon = name => `<svg class="ic" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const avatar = (name, big) => `<span class="face f${[...name].reduce((n, c) => n + c.codePointAt(0), 0) % 5}${big ? ' big' : ''}" aria-hidden="true">${esc(name.trim().split(/\s+/).slice(0, 2).map(w => [...w].find(c => /[\p{L}\p{N}]/u.test(c)) || '').join('').toUpperCase() || '?')}</span>`;
const live = q => ['pending', 'accepted', 'invited'].includes(q.status);

/* ---------- All Hyderabad ---------- */
// The section being shown: 'road' is LB Nagar to Adibatla, 'city' is anywhere in Hyderabad.
const isCity = x => x?.area === 'city';
let area = localStorage.getItem('area') === 'city' ? 'city' : 'road';
const C = { from: null, to: null }; // the city trip being looked for or offered, shared by Now, Find and Offer
const inArea = x => isCity(x) === (area === 'city');
// Exact spots from the search or the map: { at: [lat, lng], name }. C then holds the closest place in our list, where rides meet.
// A rider's stay on this phone unless they tick "come to my pin" (P.come); then only the driver who accepts sees the pickup one.
// For a driver, members see the name of the place and where it is to about 100 metres, unless the driver unticks it (P.from.hide).
const P = { from: null, to: null, come: false };
let side = 'from'; // what a tap on the map sets
// Drivers type or pick these names, and they end up in HTML, map labels and shared text, so anything that could be markup goes.
const own = (x, i) => isCity(x) ? String((i === x.from ? x.fromName : i === x.to ? x.toName : '') || '').replace(/&/g, 'and').replace(/["']/g, '’').replace(/[<>`]/g, '').trim() : '';
const spot = (x, i) => own(x, i) || (isCity(x) ? PLACES[i]?.[0] ?? 'Unknown place' : STOPS[i].name); // stop name on a ride or post
const PIN = 'Pin on the map';
const nameOf = k => P[k] && !P[k].hide && P[k].name !== PIN && P[k].name !== PLACES[C[k]]?.[0] ? P[k].name.trim().slice(0, 60).trim() : '';
const about = at => at.map(n => +n.toFixed(3));
const placeNames = () => Object.assign({}, ...['from', 'to'].filter(nameOf).map(k => ({ [k + 'Name']: nameOf(k), [k + 'At']: about(P[k].at) })));
const spotAt = (x, i) => isCity(x) ? (own(x, i) && (i === x.from ? x.fromAt : x.toAt)) || PLACES[i].slice(1, 3) : STOP_AT[i];
const travel = (x, a, b) => isCity(x) ? cityMin(a, b) : Math.abs(STOPS[a].min - STOPS[b].min);
// Seats by stretch. Rides with a from and a to list the parts that are taken in legs, like '25-52', so when one rider gets off
// the same seat can carry the next one. taken is then the most seats in use at any one time.
// Planned Adibatla rides, and rides booked before this existed, have only the count.
const far = (r, i) => i === r.from ? 0 : travel(r, r.from, i);
function peak(r, legs, a = -Infinity, b = Infinity) {
  const on = legs.map(l => l.split('-').map(i => far(r, +i))).filter(([x, y]) => x < b && y > a);
  return Math.max(0, ...on.map(([x]) => { const p = Math.max(x, a); return on.filter(([s, e]) => s <= p && p < e).length; }));
}
const seatsLeft = (r, a, b) => r.seats - (r.legs && a != null && b != null ? peak(r, r.legs, far(r, a), far(r, b)) : r.taken);
// The parts of the way that still have a free seat and that the driver hasn't passed: [[from, to], ...]
function freeParts(r) {
  if (!r.legs) return r.taken < r.seats ? [[r.from, r.to]] : [];
  const points = [...new Set([r.from, ...r.legs.flatMap(l => l.split('-').map(Number)), r.to])].sort((x, y) => far(r, x) - far(r, y)), parts = [];
  points.slice(1).forEach((b, n) => { const a = points[n]; if (seatsLeft(r, a, b) < 1 || +at(r, b) < Date.now()) return; parts.at(-1)?.[1] === a ? parts.at(-1)[1] = b : parts.push([a, b]); });
  return parts;
}
const freeText = r => r.legs?.length ? freeParts(r).map(([a, b]) => `${spot(r, a)} to ${spot(r, b)}`).join(', and ') : '';
const fives = n => Math.ceil(n / 5) * 5;
// The most a seat can cost for a city trip. firestore.rules checks the straight-line part.
function cityMax(vehicle, seats, from, to) {
  if (from == null || to == null || from === to) return 0;
  const rate = vehicle === 'bike' ? 2.8 : seats > 4 ? 2.3 : 3.3; // rupees a km
  return Math.max(15, Math.min(140, fives(cityKm(from, to) * rate), Math.floor((15 + straight(from, to) * 1.5 * rate) / 5) * 5));
}
// A rider fits if picking them up and dropping them adds only a little to the driver's trip.
function onCityWay(r, a, b) {
  const whole = cityMin(r.from, r.to), direct = straight(r.from, r.to);
  return a !== b && r.from !== r.to && cityMin(r.from, a) < cityMin(r.from, b) && cityMin(b, r.to) < cityMin(a, r.to)
    && cityMin(r.from, a) + cityMin(a, b) + cityMin(b, r.to) <= whole * 1.2 + 8
    && straight(r.from, a) + straight(a, b) + straight(b, r.to) < direct * 1.6 + 4.9;
}
// The toggle sits outside the page, so it slides instead of being redrawn.
function drawToggle(on) {
  $('#areas').hidden = !on; $('#areas').dataset.on = area;
  for (const k of ['road', 'city']) $(`#c-area-${k}`).setAttribute('aria-pressed', area === k);
}

// A search box for places. It keeps the chosen place in C or, on the ride page, in its own data-val.
const plain = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const KEYS = PLACES.map(p => plain(p[0] + p[3]));
const inBox = k => P[k]?.name ?? (C[k] == null ? '' : PLACES[C[k]][0]);
const picker = (id, label, val, extra = '') => `<div class="stop-pick picker"><label for="${id}">${label}</label><input id="${id}" type="text" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="${id}-list" autocomplete="off" spellcheck="false" placeholder="Building, street or area" value="${esc(val)}">${extra}<ul id="${id}-list" role="listbox" aria-label="Places" hidden></ul></div>`;
const cityPickers = (a, b, rider) => `<div class="fromto">${picker('c-from', a, inBox('from'), `<button type="button" class="linkish near" data-act="nearMe">${icon('pin')}Use my location</button>`)}${picker('c-to', b, inBox('to'))}
    <button type="button" class="swap" data-act="citySwap" aria-label="Swap the two places">${icon('swap')}</button></div><div id="c-pins" data-rider="${rider ? 1 : ''}">${pinBox(rider)}</div>`;
const near = at => PLACES.map((x, i) => [i, gap(at, x.slice(1, 3))]).sort((a, b) => a[1] - b[1]);
const pinKm = (k, i) => gap(P[k].at, PLACES[i].slice(1, 3));
// Straight line stretched to street length, at a normal walking pace.
const walk = km => km < .1 ? 'right there' : `${(km * 1.3).toFixed(1)} km, ${Math.max(1, Math.round(km * 1.3 / 4.8 * 60))} min walk`;
const comeBox = () => `<label class="check"><input type="checkbox" class="come" ${P.come ? 'checked' : ''}> <span>Ask the driver to come to my pin</span></label><p class="soft">They see how far it is before they answer. Only the driver who accepts sees the exact spot.</p>`;
function pinBox(rider) {
  const line = (k, words) => P[k] && C[k] != null ? `<p>${icon('pin')}<span>${words(`<strong>${esc(PLACES[C[k]][0])}</strong>`, pinKm(k, C[k]))}</span></p>` : '';
  if (!rider) return ['from', 'to'].map(k => !P[k] || C[k] == null ? '' : P[k].name === PIN ? line(k, p => `Riders will see ${p} as your ${k === 'from' ? 'start' : 'end'}.`)
    : `<label class="check"><input type="checkbox" class="showname" value="${k}" ${P[k].hide ? '' : 'checked'}> <span>Show riders <strong>${esc(P[k].name)}</strong> as my ${k === 'from' ? 'start' : 'end'}</span></label><p class="soft">Every member can see it and about where it is. For your home, untick it and they see only ${esc(PLACES[C[k]][0])}.</p>`).join('');
  return line('from', (p, km) => `Closest meeting place: ${p}, ${walk(km)}.${km > 1 ? ' That is a long walk.' : ''}`) + (P.from && C.from != null ? comeBox() : '') + line('to', (p, km) => `Closest drop: ${p}, then ${walk(km)}.`);
}
function drawPins() { const box = $('#c-pins'); if (box) box.innerHTML = pinBox(box.dataset.rider); }
// The pickup and drop on this driver's way with the least walking. Without pins it is simply the two chosen places.
function fit(r) {
  if (!isCity(r)) return null;
  const some = k => P[k] ? near(P[k].at).slice(0, 5).filter(([, km], n) => !n || km < 2.5).map(([i]) => [i, gap(P[k].at, spotAt(r, i))]) : C[k] == null ? [] : [[C[k], 0]];
  let best = null;
  for (const [a, x] of some('from')) for (const [b, y] of some('to')) if ((!best || x + y < best.km) && covers(r, a, b) && ahead(r, a)) best = { a, b, km: x + y };
  return best && [best.a, best.b];
}
// How far this rider is from where the driver really stops. Someone who chose a place from the list is measured from there.
const walkKm = (r, k, i) => P[k] ? gap(P[k].at, spotAt(r, i)) : C[k] != null && own(r, i) ? gap(PLACES[C[k]].slice(1, 3), spotAt(r, i)) : null;
const walks = (r, a, b) => [P.from && P.come ? 'You ask them to come to your pin' : walkKm(r, 'from', a) != null && `${walk(walkKm(r, 'from', a))} to ${spot(r, a)}`, walkKm(r, 'to', b) != null && `${walk(walkKm(r, 'to', b))} from ${spot(r, b)}`].filter(Boolean).map(x => `<br><span class="soft">${icon('pin')}${x}</span>`).join('');
// What a request carries when the rider wants to be picked up at their pin: the distance in hundreds of metres.
function comeFor(stop, r = { area: 'city' }) {
  if (!P.come || !P.from) return 0;
  const n = Math.max(1, Math.round(gap(P.from.at, spotAt(r, stop)) * 10));
  if (n > 50) throw new Say('Your pin is more than 5 km from that place, which is too far to ask. Choose a closer pickup or untick it.');
  return n;
}
const pinDoc = p => ({ lat: p.at[0], lng: p.at[1], name: p.name.slice(0, 80) });
const pinRef = id => D.doc(reqRef(id), 'private', 'pin');
const pinOf = q => { const p = feed.get('pin/' + q.id); return q.come && p?.lat != null ? p : null; };
const askedCome = (q, r) => q.come ? `<p>${icon('pin')} Asks you to come to them, about ${(q.come / 10).toFixed(1)} km from ${spot(r, q.stop ?? q.from)}.${pinOf(q) ? ` Pickup: <strong>${esc(pinOf(q).name)}</strong>` : q.status === 'accepted' ? '' : ' You see the exact spot after they have the seat.'}</p>` : '';
const search = text => { const k = plain(text); return PLACES.map((p, i) => [plain(p[0]).startsWith(k) ? 0 : KEYS[i].includes(k) ? 1 : 2, i]).filter(x => x[0] < 2).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[1]); };
// Buildings and streets come from Photon, a free search over OpenStreetMap. Only the typed words are sent, a moment after typing stops.
const GEO = 'https://photon.komoot.io/';
let hits = [], lookup = 0;
const placeName = p => p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || p.locality || p.district || '';
const placeSub = p => [...new Set([p.street, p.locality, p.district, p.city])].filter(x => x && x !== placeName(p)).slice(0, 2).join(', ');
const answers = new Map(); // what the search already answered, so going back a letter asks nothing
async function geo(path) {
  for (let go = 0; !answers.has(path); go++) {
    try {
      const r = await fetch(GEO + path, { signal: AbortSignal.timeout(5000 + go * 3000), referrerPolicy: 'origin' });
      if (!r.ok) throw Error('Search answered ' + r.status);
      answers.set(path, (await r.json()).features);
    } catch (e) { if (go) throw e; await new Promise(ok => setTimeout(ok, 600)); } // phones drop a request now and then: try once more
  }
  return answers.get(path);
}
// Our own list of well-known names. Loaded when a place box is first used; works when the online search does not.
let marks = null, marksAsked = null;
const loadMarks = () => marksAsked ??= import('./landmarks.js?v=1').then(m => marks = m.LANDMARKS.split('\n').map(l => { const [name, lat, lng] = l.split('|'); return { name, key: plain(name), at: [+lat, +lng] }; })).catch(e => { marksAsked = null; console.error(e); });
function known(text) {
  const k = plain(text), word = ' ' + text.trim().toLowerCase(); if (!marks || k.length < 3) return [];
  return marks.map(m => [m.key === k ? 0 : m.key.startsWith(k) ? 1 : (' ' + m.name.toLowerCase()).includes(word) ? 2 : m.key.includes(k) ? 3 : 9, m]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0]).slice(0, 5)
    .map(([, m]) => ({ name: m.name, sub: 'Near ' + PLACES[near(m.at)[0][0]][0], at: m.at }));
}
const merge = lists => lists.flat().filter((h, i, all) => all.findIndex(x => plain(x.name) === plain(h.name) && gap(x.at, h.at) < 1.2) === i).slice(0, 7);
function lookUp(input) {
  const words = input.value.trim(), mine = ++lookup, own = hits = known(words);
  if (plain(words).length < 3) return;
  if (!marks) loadMarks().then(() => { if (mine === lookup && !hits.length && input.isConnected && !input.nextElementSibling.hidden) { hits = known(words); openList(input); } });
  setTimeout(async () => {
    if (mine !== lookup) return;
    let state = 'none';
    try {
      const seen = new Set();
      const list = (await geo(`api/?${new URLSearchParams({ q: words, limit: 8, lang: 'en', lat: 17.42, lon: 78.45, bbox: '78,17.1,78.9,17.75' })}`)).map(f => ({ name: placeName(f.properties), sub: placeSub(f.properties), at: [+f.geometry.coordinates[1].toFixed(5), +f.geometry.coordinates[0].toFixed(5)] }))
        .filter(h => { const k = plain(h.name + h.sub); return h.name && !seen.has(k) && seen.add(k); });
      if (mine !== lookup) return;
      hits = merge([own.length ? own : known(words), list]);
    } catch (e) { console.error(e); state = 'failed'; if (mine === lookup) hits = known(words); }
    if (mine === lookup && input.isConnected && document.activeElement === input || LOCAL && mine === lookup && input.isConnected) openList(input, false, state);
  }, 350);
}
// The last places this member chose. They stay on this phone.
const recentKey = () => 'recent:' + user?.uid;
const recents = () => { try { return JSON.parse(localStorage.getItem(recentKey())) || []; } catch { return []; } };
const recentName = x => x.name ?? PLACES[x.place]?.[0] ?? '';
const remember = x => localStorage.setItem(recentKey(), JSON.stringify([x, ...recents().filter(y => recentName(y) !== recentName(x))].slice(0, 5)));
function openList(input, all, state = 'busy') {
  const list = $(`#${input.id}-list`), found = search(all ? '' : input.value), extra = all ? [] : hits, typing = !all && plain(input.value).length >= 3;
  if (!all && extra.length) found.splice(4); // leave room for buildings
  const last = state === 'failed' ? `${found.length || extra.length ? 'The wider search did not answer.' : `The search did not answer. Check your internet${drawn === 'edit' ? '' : ', or tap the map to drop a pin'}.`} <button type="button" class="linkish" data-act="searchAgain">Search again</button>` : typing && state === 'busy' ? 'Searching buildings and streets…' : !found.length && !extra.length ? typing ? `No such place found.${drawn === 'edit' ? ' Try a nearby area.' : ' Tap the map to drop a pin there.'}` : 'Type 3 letters or more.' : '';
  const taken = inBox(input.id === 'c-from' ? 'to' : 'from'); // no use going from a place to itself
  list.innerHTML = (all ? recents().map((x, n) => recentName(x) && recentName(x) !== taken ? `<li id="${input.id}-r${n}" role="option" data-recent="${n}" aria-selected="false">${esc(recentName(x))}<small>Recent</small></li>` : '').join('') : '') + found.map((i, n) => `<li id="${input.id}-${i}" role="option" data-place="${i}" aria-selected="${!n && !all}">${esc(PLACES[i][0])}</li>`).join('')
    + extra.map((h, n) => `<li id="${input.id}-h${n}" role="option" data-hit="${n}" aria-selected="${!n && !found.length}">${esc(h.name)}${h.sub ? `<small>${esc(h.sub)}</small>` : ''}</li>`).join('') + (last ? `<li class="soft">${last}</li>` : '');
  list.hidden = false; input.setAttribute('aria-expanded', 'true');
  const on = $('[aria-selected=true]', list); on ? input.setAttribute('aria-activedescendant', on.id) : input.removeAttribute('aria-activedescendant');
}
function closeList(input) {
  const list = $(`#${input.id}-list`); if (!list) return;
  list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant');
}
const sideOf = input => input.id.slice(2);
function choose(input, i) {
  lookup++; remember({ place: i }); P[sideOf(input)] = null; C[sideOf(input)] = i; input.value = PLACES[i][0]; closeList(input); cityChanged();
}
function pickItem(input, li) {
  const old = li.dataset.recent != null && recents()[+li.dataset.recent], place = old ? old.place : li.dataset.place;
  if (place != null) return choose(input, +place);
  const pin = old || hits[+li.dataset.hit]; closeList(input);
  if (setPin(sideOf(input), { at: pin.at, name: pin.name })) remember({ name: pin.name, at: pin.at });
}
// Puts an exact pin down, and uses the closest place in our list as the meeting place.
function setPin(k, pin, quiet) {
  lookup++;
  const [i, far] = near(pin.at)[0];
  if (far > 10) { toast('That is outside the area we cover. Choose a place in Hyderabad.'); drawPick(true); return false; }
  P[k] = pin; C[k] = i; const box = $('#c-' + k); if (box) box.value = pin.name;
  if (k === 'from' && C.to == null) side = 'to'; else if (k === 'to' && C.from == null) side = 'from';
  cityChanged(quiet); return true;
}
// A pin from the map or the phone's location: place it at once, then look up what is there.
async function dropPin(k, at) {
  const pin = { at: at.map(n => +n.toFixed(5)), name: PIN };
  if (!setPin(k, pin, true)) return;
  const call = name => { pin.name = name; for (const s of ['from', 'to']) if (P[s] === pin && $('#c-' + s)) $('#c-' + s).value = name; drawPins(); };
  loadMarks().then(() => { const m = marks?.map(m => [gap(m.at, at), m.name]).sort((a, b) => a[0] - b[0])[0]; if (m?.[0] < .6 && pin.name === PIN) call('Near ' + m[1]); });
  try {
    const p = (await geo(`reverse?lat=${pin.at[0]}&lon=${pin.at[1]}&lang=en`))[0]?.properties, name = p && placeName(p);
    if (!name) return;
    call([name, placeSub(p).split(', ')[0]].filter(Boolean).join(', '));
  } catch (e) { console.error(e); }
}
// Shows the result of a new choice without redrawing what is being typed.
function cityChanged(quiet) {
  drawPins(); look.open = false; look.id = null; look.zoom = '';
  if (drawn === 'find') { F.date = null; const box = $('#cityfound'); if (box) keepPlace(() => box.innerHTML = cityResults()); }
  fold();
  drawPick(quiet);
  if (drawn === 'now') { drawLive(); if ($('#n-cost')) $('#n-cost').textContent = nowCost(); }
  const f = $('[data-form=postCity]'); if (f) syncCity(f, true);
}
document.addEventListener('focusin', e => { if (e.target.matches('.picker input')) { loadMarks(); e.target.select(); openList(e.target, true); } });
document.addEventListener('input', e => { if (e.target.matches('.picker input')) { C[sideOf(e.target)] = P[sideOf(e.target)] = null; lookUp(e.target); openList(e.target); } });
document.addEventListener('focusout', e => {
  const input = e.target; if (!input.matches('.picker input')) return;
  closeList(input); if (P[sideOf(input)]) return;
  const typed = plain(input.value), exact = typed ? PLACES.findIndex(p => plain(p[0]) === typed) : -1;
  if (exact >= 0 && C[sideOf(input)] !== exact) choose(input, exact);
  else if (C[sideOf(input)] == null) cityChanged();
});
document.addEventListener('mousedown', e => { if (e.target.closest('.picker [role=listbox]')) e.preventDefault(); }); // keep the box focused, so the list is still there for the click
document.addEventListener('click', e => { const li = e.target.closest('.picker [role=option]'); if (!li) return; const input = $('input', li.closest('.picker')); pickItem(input, li); input.blur(); });
document.addEventListener('keydown', e => {
  const input = e.target; if (!input.matches?.('.picker input')) return;
  const list = $(`#${input.id}-list`), items = [...list.querySelectorAll('[role=option]')], at = items.findIndex(x => x.getAttribute('aria-selected') === 'true');
  if (e.key === 'Escape') closeList(input);
  if (e.key === 'Enter') { e.preventDefault(); if (!list.hidden && items[at]) pickItem(input, items[at]); }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); if (list.hidden) return openList(input, true);
    const to = items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]; if (!to) return;
    items[at]?.setAttribute('aria-selected', 'false'); to.setAttribute('aria-selected', 'true'); to.scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', to.id);
  }
});

// With both places chosen, the boxes fold into one line, so the map and the ride card fit on one screen.
// look: open is true while the boxes are unfolded again, id is the ride on the map, zoom is the walk being looked at.
const look = { open: false, id: null, zoom: '' };
const bothSet = () => C.from != null && C.to != null && C.from !== C.to;
const folded = () => bothSet() && !look.open;
const foldLine = () => look.open ? `<button type="button" class="linkish" data-act="unfold">Back to the map</button>` : `<button type="button" class="tripline" data-act="unfold"><span><span>${esc(inBox('from'))}</span><span>${esc(inBox('to'))}</span></span><b>Change</b></button>`;
// On Now it folds for a rider who has no seat yet. While drivers can see them, the places stay as posted, so there is no line to change them.
const nowSwipes = () => area === 'city' && N.mode === 'ride' && !onTrip();
const tripLine = () => bothSet() && !(drawn === 'now' && myWant()) ? foldLine() : '';
function fold() { const box = $('#cityfind') || nowSwipes() && $('#now'); if (!box) return; box.classList.toggle('folded', folded()); $('#tripline').innerHTML = tripLine(); }
function cityFind() {
  return `<div class="find${folded() ? ' folded' : ''}" id="cityfind">${homeTabs('find')}${alertBar()}<div id="tripline">${bothSet() ? foldLine() : ''}</div><div class="search"><h1 class="sr">Find a ride</h1>${cityPickers('Pick me up at', 'Drop me at', true)}</div>
  <div id="cityfound">${cityResults()}</div></div>`;
}
// Find a ride with nothing to show. It only says what a rider can do next: offering has its own button at the top.
const noRides = (way, others) => `<div class="empty">${icon('road')}<h3>No ${F.vehicle === 'all' ? '' : F.vehicle + ' '}rides ${way ? 'on this way ' : ''}${others ? 'on this day' : 'yet'}</h3><p>${others ? 'There are rides on other days. Choose a day above.' : 'Leaving soon? Tell drivers, and anyone starting in the next 30 minutes can offer you a seat.'}</p><button type="button" class="btn" data-act="goNow" data-val="ride">I need a ride now</button>${area === 'road' || way ? '<p>Going later, or every day?</p><a class="btn plain" href="#/need">Ask drivers for this trip</a>' : ''}</div>`;
const askLater = '<p class="soft after">None of these suit you? <a href="#/need">Ask drivers for this trip</a></p>';
function cityResults() {
  const days = week(), keys = days.map(dayKey), set = C.from != null && C.to != null && C.from !== C.to;
  const pool = rides.filter(r => isCity(r) && !gone(r) && !isBlocked(r.driver) && (F.vehicle === 'all' || r.vehicle === F.vehicle) && (set ? fit(r) : ahead(r, r.from)));
  const day = keys.includes(F.date) ? F.date : keys.find(k => pool.some(r => dayKey(start(r)) === k)) || keys[0], date = days[keys.indexOf(day)];
  const list = pool.filter(r => dayKey(start(r)) === day).sort((a, b) => start(a) - start(b));
  return `${dayPicker(days, keys, day)}
  ${resultsHead(list.length, date, set ? 'going your way ' : '')}${set || !list.length ? '' : '<p class="soft">Choose two places to see only rides that pass your way.</p>'}
  ${list.length ? board(`${day},${C.from},${C.to}`, list.map(r => set ? matchCard(r, ...fit(r)) : rideCard(r, r.from, r.to, seeRide(r)))) + (set ? askLater : '')
  : noRides(set, pool.length)}${needStrip()}`;
}
// On a city ride's own page, only places on that driver's way can be picked.
function cityAskBox(r) {
  const on = PLACES.map((_, i) => i).filter(i => i !== r.from && i !== r.to), ups = [r.from, ...on.filter(i => covers(r, i, r.to)).sort((a, b) => cityMin(r.from, a) - cityMin(r.from, b))], downs = [...on.filter(i => covers(r, r.from, i)).sort((a, b) => cityMin(r.from, a) - cityMin(r.from, b)), r.to];
  const [a, b] = fit(r) || [r.from, r.to];
  const opts = (list, sel, k) => list.map(i => `<option value="${i}" ${i === sel ? 'selected' : ''}>${spot(r, i)}, ${fmtTime(at(r, i))}${P[k] ? `, ${walk(walkKm(r, k, i))}` : ''}</option>`).join('');
  return `<div class="field"><label for="k-from">Pick me up at</label><select id="k-from">${opts(ups, a, 'from')}</select></div><div class="field"><label for="k-to">Drop me at</label><select id="k-to">${opts(downs, b, 'to')}</select></div>${P.from ? comeBox() : ''}
    <p id="k-cost" data-id="${r.id}">${askCost(r, a, b)}</p><button type="button" class="btn wide" data-act="askCity" data-id="${r.id}">Request a seat</button>
    <p class="soft">After ${esc(r.driverName)} accepts, a chat opens so you can agree the details. Your phone number stays hidden unless you share it.</p>`;
}
const askCost = (r, a, b) => covers(r, a, b) && seatsLeft(r, a, b) < 1 ? `No seat is free on that part of the way. Free from ${freeText(r)}.` : covers(r, a, b) ? `<strong>₹${fare(r, a, b)}</strong> cost share, paid straight to ${esc(r.driverName)}.` : 'Those two places don\'t fit this trip. Choose a drop further along the way.';

function cityPost(r) {
  return offerForm('postCity', 'Share a seat on a trip you are already making, anywhere in Hyderabad. Riders going part of the way pay less.', cityPickers('You start at', 'You are going to'), '', r);
}
function syncCity(f, reset) {
  const bike = f.vehicle.value === 'bike', max = cityMax(f.vehicle.value, +f.seats.value, C.from, C.to);
  $('#f-seats').hidden = bike; $('#f-helmet').hidden = !bike;
  if ((reset && !f.dataset.id) || (max && +f.cost.value > max)) // a change keeps the driver's own price
    f.cost.value = max || '';
  $('#h-cost').textContent = max ? `Up to ₹${max} for ${cityKm(C.from, C.to).toFixed(0)} km` : 'Choose places first';
  f.cost.max = max; sumUp(f);
}
// A number with a button on each side. It can still be typed.
const stepper = (name, label, hint, by, attrs) => `<div class="line" id="f-${name}"><label for="${name}">${label}<span class="soft" id="h-${name}">${hint}</span></label><div class="stepper"><button type="button" data-act="bump" data-for="${name}" data-by="-${by}" aria-label="${label}: less">−</button><input id="${name}" name="${name}" type="number" inputmode="numeric" step="1" ${attrs}><button type="button" data-act="bump" data-for="${name}" data-by="${by}" aria-label="${label}: more">+</button></div></div>`;
// With a ride, the same form changes that ride: one day, and everything filled in.
function offerForm(form, intro, where, extra, r) {
  const list = week(), day = r && dayKey(start(r)); if (r && !list.some(d => dayKey(d) === day)) list.push(start(r));
  const days = r ? offerDays(list, day) : offerDays(list, N.pre?.days || N.day, false);
  // A new ride starts with the vehicle offered last time, or with the trip someone tapped.
  const last = N.form(), p = r ? { ...r, time: clock(start(r)) } : { ...last, time: '08:30', ...N.pre }, bike = p.vehicle === 'bike';
  return `<div class="slim">${r ? '<a class="back" href="#/trips">Back to My rides</a><h1>Edit ride</h1><p class="soft">Nobody has asked for a seat yet, so you can change anything.</p>' : `${homeTabs('post')}<h1 class="sr">Offer a ride</h1><p class="soft">${intro} Leaving in the next 30 minutes? Tap Now.</p><div id="demand">${demand()}</div>`}
  <form class="offer" data-form="${form}" ${r ? `data-id="${r.id}"` : ''} novalidate>
    <h2 class="group">Where</h2>${where}
    <h2 class="group">When</h2><fieldset><legend class="sr">${r ? 'Day' : 'Days, one or more'}</legend><div class="choice pick">${days}</div></fieldset>
    <div class="line"><label for="time">You leave at</label><input id="time" name="time" type="time" value="${p.time}"></div>
    <h2 class="group">Seats and price</h2><fieldset><legend class="sr">Vehicle</legend><div class="choice slide">${radio('vehicle', 'car', `${icon('car')} Car`, !bike)}${radio('vehicle', 'bike', `${icon('bike')} Bike`, bike)}</div></fieldset>
    ${stepper('seats', 'Seats to offer', 'Leave yourself out', 1, `min="1" max="6" value="${bike ? 3 : p.seats}"`)}
    ${stepper('cost', 'Price per seat', '', 5, `min="0" value="${r ? r.cost : form !== 'post' ? '' : bike ? 30 : maxCost('car', p.seats)}"`)}
    ${field('model', 'Colour and model', 'text', `maxlength="40" placeholder="Grey Swift" value="${esc(p.model)}"`)}
    <label class="check" id="f-helmet"><input type="checkbox" name="helmet" ${p.helmet ? 'checked' : ''}> <span>I carry a spare helmet</span></label>
    <h2 class="group">Good to know (optional)</h2>${extra}
    ${field('note', 'Note for riders', 'text', `maxlength="120" placeholder="${form === 'post' ? 'Where to meet' : 'Which route you take'}" value="${esc(r?.note)}"`, 'All members can read this, so leave out your phone number.')}
    <div class="save"><p id="sum" class="soft" aria-live="polite"></p>${error}<button class="btn wide">${r ? 'Save changes' : 'Offer this ride'}</button></div></form></div>`;
}
// The line above the button: exactly what will be posted.
function sumUp(f) {
  const days = [...f.querySelectorAll('[name=days]:checked')].map(x => x.nextElementSibling.textContent), bike = f.vehicle.value === 'bike', seats = bike ? 1 : +f.seats.value, time = f.time.value;
  $('#sum').textContent = [days.length > 2 ? `${days.length} days` : days.join(' and ') || 'Pick a day', time ? fmtTime(new Date(`2026-01-01T${time}:00+05:30`)) : 'Pick a time', `${seats} ${seats === 1 ? 'seat' : 'seats'}`, f.cost.value === '' ? 'no price yet' : `₹${f.cost.value} each`].join(', ');
  for (const b of f.querySelectorAll('[data-act=bump]')) { const i = f.elements[b.dataset.for]; b.disabled = +b.dataset.by < 0 ? +i.value <= +i.min : +i.value >= +i.max; }
}
// Opens Google Maps for real directions and traffic. No key needed; nothing is sent until someone taps it.
const mapsLink = (points, label) => { const p = points.map(x => x.join(',')); return `<a class="btn plain" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&amp;travelmode=driving&amp;destination=${p.at(-1)}${p.length > 1 ? `&amp;waypoints=${p.slice(0, -1).join('%7C')}` : ''}">${icon('road')}${label}</a>`; };
function driverRoute(r) {
  const points = [];
  for (const q of incoming.filter(x => x.rideId === r.id && x.status === 'accepted' && x.step !== 'done')) { const [a, b] = legOf(q, r), p = pinOf(q); if (q.step !== 'riding') points.push(p ? [a, [p.lat, p.lng]] : [a]); points.push([b]); }
  const end = isNow(r) ? r.to : r.dir === 'out' ? LAST : r.home;
  const way = points.filter(([i, pin]) => pin || i !== end).sort((x, y) => at(r, x[0]) - at(r, y[0])).map(([i, pin]) => pin || spotAt(r, i));
  return mapsLink([...new Map(way.map(p => [p.join(), p])).values()].slice(0, 9).concat([spotAt(r, end)]), 'Directions in Google Maps');
}

/* ---------- live data ---------- */
let user = null, profile, rides = [], myRides = [], asked = [], incoming = [], blocks = [];
const oldRides = new Map(), feeds = new Map(), feed = new Map(); // feeds: open listeners, feed: what they last sent
const scores = new Map(); // member id to { sum, count }
let given = []; // ratings this member has sent
let wanted = []; // people asking for a ride right now
let needs = [], myIds = [], ridesReady = false; // trips riders need on coming days (nobody's name is on them), and which of those are mine
const works = new Map(); // member id to the domain of their confirmed work email
// Choices on the Now page. day is a day picked there for the Offer form. The vehicle starts as the one last offered.
const N = { pre: null, mode: 'ride', road: { from: 0, to: LAST }, set: {}, get area() { return area; }, get from() { return N.trip().from; }, get to() { return N.trip().to; }, trip: () => area === 'city' ? C : N.road, form() { const r = [...myRides].sort((a, b) => a.createdAt - b.createdAt).at(-1); return { leave: 0, vehicle: r?.vehicle || 'car', model: r?.model || '', seats: r?.vehicle === 'car' ? r.seats : 3, helmet: !!r?.helmet, ...N.set }; } };
let stops = [], admin = false, stats = null;
const F = { dir: new Date().getHours() < 12 ? 'out' : 'back', stop: 0, vehicle: 'all', date: null };
const rideBy = id => rides.find(r => r.id === id) || myRides.find(r => r.id === id) || oldRides.get(id);
const isBlocked = who => blocks.some(b => b.who === who);

function stopListening() {
  stops.forEach(f => f()); stops = [];
  profile = undefined; rides = []; myRides = []; asked = []; incoming = []; blocks = []; given = []; wanted = []; needs = []; myIds = []; ridesReady = false; works.clear(); N.pre = null; N.set = {}; C.from = C.to = P.from = P.to = null; P.come = false; side = 'from'; chatWords = ''; scores.clear(); F.date = null; admin = false; stats = null;
  oldRides.clear(); feeds.forEach(f => f()); feeds.clear(); feed.clear();
}
function listen(q, set) {
  stops.push(D.onSnapshot(q, s => { set(s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }))); refresh(); },
    e => { console.error(e); toast('Could not load the latest rides. Refresh the page.'); }));
}
async function loadProfile() {
  const snap = await D.getDoc(ref('users', user.uid));
  profile = snap.exists() ? snap.data() : null;
  if (!profile) return;
  F.stop = profile.stop;
  Object.assign(N, { mode: profile.role === 'driver' ? 'drive' : 'ride', road: new Date().getHours() < 12 ? { from: profile.stop, to: LAST } : { from: LAST, to: profile.stop } });
  D.getDoc(ref('admins', user.uid)).then(s => { admin = s.exists(); if (admin) refresh(); }).catch(console.error);
  const mine = field => [D.where(field, '==', user.uid)];
  listen(D.query(col('rides'), D.where('status', '==', 'open'), D.where('startsAt', '>', D.Timestamp.fromMillis(Date.now() - 2 * HOUR)), D.orderBy('startsAt'), D.limit(200)), x => { rides = x; ridesReady = true; });
  listen(D.query(col('rides'), ...mine('driver')), x => myRides = x);
  listen(D.query(col('requests'), ...mine('rider')), x => { news(x); asked = x; needRides(x); });
  listen(D.query(col('requests'), ...mine('driver')), x => { newsForDriver(x); incoming = x; });
  listen(D.query(col('blocks'), ...mine('by')), x => blocks = x);
  listen(D.query(col('wanted'), D.where('createdAt', '>', D.Timestamp.fromMillis(Date.now() - HOUR / 2)), D.limit(200)), x => wanted = x);
  listen(D.query(col('needs'), D.where('until', '>', D.Timestamp.now()), D.orderBy('until', 'desc'), D.limit(300)), x => needs = x);
  stops.push(D.onSnapshot(ref('mytrips', user.uid), s => { myIds = s.data()?.ids || []; refresh(); }, console.error));
  tidyNeeds().catch(console.error);
  D.getDoc(ref('wanted', user.uid)).then(w => { if (w.exists() && !fresh(w.data())) return D.deleteDoc(w.ref); }).catch(console.error);
  listen(D.query(col('ratings'), ...mine('by')), x => given = x);
  rating(user.uid);
  // A refreshed or closed page stops sharing, so take down the position it left.
  const left = localStorage.getItem(shareKey());
  if (left) D.deleteDoc(spotRef(left)).catch(console.error).finally(() => { if (!track.id) localStorage.removeItem(shareKey()); });
}
async function needRides(reqs) {
  await Promise.all(reqs.filter(q => !oldRides.has(q.rideId)).map(async q => {
    const s = await D.getDoc(ref('rides', q.rideId)).catch(() => null);
    if (s) oldRides.set(q.rideId, s.exists() ? { id: s.id, ...s.data() } : null);
  }));
  refresh();
}
// Listens to the chats and contact cards of accepted seats, and stops when they close.
const accepted = () => [...asked, ...incoming].filter(q => q.status === 'accepted' && statusOf(q) === 'accepted');
const other = q => q.driver === user.uid ? [q.rider, q.riderName] : [q.driver, q.driverName];
const canLost = q => lostOn(rideBy(q.rideId)) && !isBlocked(other(q)[0]);
function syncFeeds() {
  if (!profile) return;
  const want = new Map(), chat = (...p) => D.query(D.collection(db, ...p), D.orderBy('createdAt', 'desc'), D.limit(100));
  for (const r of myRides) if (joined(r) && chatOn(r)) want.set('chat/' + r.id, chat('rides', r.id, 'messages'));
  for (const q of accepted()) {
    if (q.rider === user.uid && chatOn(rideBy(q.rideId))) want.set('chat/' + q.rideId, chat('rides', q.rideId, 'messages'));
    if (q.rider === user.uid && chatOn(rideBy(q.rideId))) want.set('code/' + q.id, ref('requests', q.id, 'private', 'code'));
    if (q.rider === user.uid && tripOn(rideBy(q.rideId)) && q.step !== 'done') want.set('live/' + q.rideId, spotRef(q.rideId));
    if (q.come && chatOn(rideBy(q.rideId)) && q.step !== 'done') want.set('pin/' + q.id, pinRef(q.id));
    if (canLost(q)) want.set('lost/' + q.id, chat('requests', q.id, 'lost'));
    if (start(q) > Date.now() - 47 * HOUR) for (const who of ['rider', 'driver']) want.set(`${who}/${q.id}`, ref('requests', q.id, 'private', who));
  }
  feeds.forEach((stop, k) => { if (!want.has(k)) { stop(); feeds.delete(k); feed.delete(k); } });
  want.forEach((q, k) => {
    if (feeds.has(k)) return;
    feeds.set(k, D.onSnapshot(q, { includeMetadataChanges: true }, s => {
      if (!s.docs && s.metadata.fromCache) return; // contact cards: never show an old copy, wait for the server
      feed.set(k, s.docs ? s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })).reverse() : s.data() || {});
      // The rider's phone makes the pickup code once, as soon as the seat is accepted.
      if (k.startsWith('code/') && !s.exists()) D.setDoc(q, { code: String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0') }).catch(console.error);
      if (k.startsWith('live/')) { nearAlert(); if (drawn === 'live') drawTrip(); if (drawn === 'trips') drawLiveLines(); } else refresh();
    }, e => { console.error(e); feeds.delete(k); feed.delete(k); }));
  });
}
// Stars show after 3 ratings, so nobody can tell who gave which one.
function rating(who) {
  if (!scores.has(who)) {
    scores.set(who, null);
    D.getDoc(ref('scores', who)).then(d => { if (d.exists()) { scores.set(who, d.data()); refresh(); } }).catch(console.error);
  }
  if (!works.has(who)) {
    works.set(who, '');
    D.getDoc(ref('badges', who)).then(d => { if (d.exists()) { works.set(who, d.data().work); refresh(); } }).catch(console.error);
  }
  const x = scores.get(who), work = works.get(who) ? ` <span class="work">${icon('shield')}<span class="sr">Confirmed email at </span>${esc(works.get(who))}</span>` : '';
  return (x?.count >= 3 ? `<span class="rated">${icon('star')}<span class="sr">Rated </span>${(x.sum / x.count).toFixed(1)} <span class="soft">(${x.count})</span></span>` : '<span class="rated soft">New member</span>') + work;
}
const person = (who, name, sub = '') => `<div class="person">${avatar(name)}<div><h3>${esc(name)}</h3><p>${rating(who)}${sub}</p></div></div>`;

// Unread counts live in this browser only.
const seenKey = k => `seen:${user.uid}:${k}`;
const shown = k => (feed.get(k) || []).filter(m => !isBlocked(m.by));
const unread = k => { const t = +localStorage.getItem(seenKey(k)) || 0; return shown(k).filter(m => m.by !== user.uid && m.createdAt.toMillis() > t).length; };
const markSeen = k => { const m = shown(k).at(-1); if (m && !document.hidden) localStorage.setItem(seenKey(k), m.createdAt.toMillis()); };
// What waits for this member's answer: seats offered to them, and people asking for a seat.
const toAnswer = () => ({ offers: asked.filter(q => q.status === 'invited' && statusOf(q) === 'invited' && !gone(q) && !isBlocked(q.driver)), asks: incoming.filter(q => q.status === 'pending' && !gone(q)) });
const openChats = () => [...feeds.keys()].filter(k => /^(chat|lost)/.test(k));
function badge() {
  const { offers, asks } = toAnswer();
  for (const [id, n] of [['#badge', offers.length + asks.length], ['#chatbadge', openChats().reduce((t, k) => t + unread(k), 0)]]) { $(id).hidden = !n; $(id).textContent = n; }
}

/* ---------- signed-out and setup pages ---------- */
const field = (id, label, type, attrs = '', hint = '') => `<div class="field"><label for="${id}">${label}</label><input id="${id}" name="${id}" type="${type}" ${attrs}>${hint ? `<p class="soft">${hint}</p>` : ''}</div>`;
const error = '<p class="error" role="alert"></p>';
let joining = false;
const sharedLink = () => location.hash.startsWith('#/ride/');
// Every pickup place at its real position, with the LB Nagar to Adibatla road.
let net = '';
function network() {
  if (net) return net;
  const pt = ([lat, lng]) => [Math.round((lng - 78.25) * 9550) / 10, Math.round((17.59 - lat) * 10000) / 10], pts = PLACES.map(p => pt(p.slice(1, 3)));
  const names = { 'Miyapur Metro': 'Miyapur', 'HITEC City Metro': 'HITEC City', 'Secunderabad Station': 'Secunderabad', Charminar: 'Charminar', 'LB Nagar Metro': 'LB Nagar', 'RGI Airport': 'Airport', 'Adibatla IT corridor': 'Adibatla' };
  return net = `<svg class="net" viewBox="0 0 430 405" role="img" aria-label="Map of ${PLACES.length} pickup places across Hyderabad"><path d="M${ROAD.map(pt).join('L')}"/>
    ${PLACES.map((p, i) => `<circle class="${names[p[0]] ? 'big' : ''}" cx="${pts[i][0]}" cy="${pts[i][1]}" r="${names[p[0]] ? 6 : 3.2}"/>`).join('')}${PLACES.map((p, i) => names[p[0]] ? `<text ${/^(Char|Adi)/.test(p[0]) ? `text-anchor="end" x="${pts[i][0] - 10}"` : `x="${pts[i][0] + 10}"`} y="${pts[i][1] + 5}">${names[p[0]]}</text>` : '').join('')}</svg>`;
}
const signInPage = () => `
  <div class="hero"><div class="pitch"><h1>Going across Hyderabad? Share the ride.</h1>
    <p>For office, college, shopping or home. Find someone going your way, leaving right now or later. Everyone splits the petrol.</p>
    <p class="facts">${PLACES.length} pickup places. Up to ₹${cityMax('car', 3, 63, 42)} a seat from LB Nagar to HITEC City. We take nothing.</p></div>
  <div class="panel login">
    ${sharedLink() ? '<p class="sharedride"><strong>Someone shared a ride with you.</strong> Sign in or create a free account to see it and ask for a seat.</p>' : ''}<h2>${joining ? 'Create your account' : 'Sign in'}</h2>
    <button type="button" class="btn plain wide" data-act="google">Continue with Google</button>
    <p class="or">or use email</p>
    <form data-form="${joining ? 'join' : 'signin'}" novalidate>
      ${field('email', 'Email', 'email', 'autocomplete="email" required')}
      ${field('password', 'Password', 'password', `autocomplete="${joining ? 'new' : 'current'}-password" required`, joining ? 'At least 8 characters.' : '')}
      ${error}<button class="btn wide">${joining ? 'Create account' : 'Sign in'}</button>
    </form>
    <div class="links"><button type="button" class="linkish" data-act="mode">${joining ? 'I already have an account' : 'New here? Create an account'}</button>
    ${joining ? '' : '<button type="button" class="linkish" data-act="forgot">I forgot my password</button>'}</div>
  </div>${network()}</div>
  <section><h2>LB Nagar to Adibatla has its own section</h2><p class="soft">${STOPS.length} fixed stops on one road, up to ₹${MAX_COST.car} by car. Minutes are approximate, from LB Nagar Metro.</p>
    <ol class="road">${STOPS.map(x => `<li><strong>${x.name}</strong><span>${x.min ? x.min + ' min' : 'Start'}</span></li>`).join('')}</ol></section>
  <section><h2>How it works</h2><ol class="steps">
    <li><h3>Go now or plan ahead</h3><p>See who is live between any two places, or pick a day and see planned rides.</p></li>
    <li><h3>Ask for a seat</h3><p>The driver accepts or declines, or offers you one first. Once accepted, a ride chat opens so you can agree where to meet.</p></li>
    <li><h3>Ride, pay, rate</h3><p>Pay your share straight to the driver. Afterwards you rate each other.</p></li></ol></section>
  <section class="why"><h2>${icon('leaf')}One shared seat, one less vehicle on the road</h2><p>Every finished trip adds to your green savings: vehicle trips avoided, petrol and CO₂. Share your certificate when you're proud of it.</p></section>
  <section><h2>Before you get in</h2><ul class="safe">
    <li>${icon('lock')}<div><h3>Your number stays hidden</h3><p>Chat first. Share your number only if you want to.</p></div></li>
    <li>${icon('share')}<div><h3>Share your trip</h3><p>Send the driver, vehicle and arrival time to someone at home.</p></div></li>
    <li>${icon('shield')}<div><h3>Report and block</h3><p>A blocked member can't join your rides or message you.</p></div></li>
    <li>${icon('person')}<div><h3>Check for yourself</h3><p>We check email addresses only, not identity, licences or insurance.</p></div></li></ul></section>`;
const verifyPage = () => `<h1>Check your email</h1><div class="panel">
  <p>We sent a link to <strong>${esc(user.email)}</strong>. Open it, then come back here. Check your spam folder too.</p>
  <div class="actions"><button type="button" class="btn" data-act="verified">I opened the link</button>
  <button type="button" class="btn plain" data-act="resend">Send it again</button></div>
  <button type="button" class="linkish" data-act="signout">Use a different account</button></div>`;

const stopOptions = sel => STOPS.slice(0, LAST).map((s, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${s.name}</option>`).join('');
function profileForm(p, isNew) {
  const v = x => `value="${esc(x)}"`;
  return `<form class="panel" data-form="profile" novalidate>
    ${field('name', 'Name', 'text', `maxlength="40" autocomplete="name" ${v(p.name || user.displayName || '')}`, 'Other members see this.')}
    ${field('phone', 'Mobile number', 'tel', `inputmode="numeric" maxlength="14" autocomplete="tel-national" ${v(p.phone || '')}`, 'Hidden from other members. After a seat is accepted, you choose whether to share it with that person.')}
    ${field('upi', 'UPI ID (optional)', 'text', `maxlength="60" autocapitalize="none" spellcheck="false" ${v(p.upi || '')}`, 'Riders you accept see this so they can share the cost.')}
    <div class="field"><label for="stop">Your usual stop on the LB Nagar–Adibatla road</label><select id="stop" name="stop">${stopOptions(p.stop ?? 0)}</select></div>
    <fieldset><legend>I am a</legend><div class="choice">${radio('role', 'rider', 'Rider', (p.role || 'rider') === 'rider')}${radio('role', 'driver', 'Driver', p.role === 'driver')}${radio('role', 'both', 'Both', p.role === 'both')}</div></fieldset>
    ${isNew ? '<label class="check"><input type="checkbox" name="adult"> <span>I am 18 or older, and I have read the <a href="#/privacy">privacy and safety page</a>.</span></label>' : '<p class="soft">Changes apply to rides and requests you make from now on.</p>'}
    ${error}<button class="btn wide">${isNew ? 'Finish' : 'Save changes'}</button></form>`;
}
const radio = (name, val, label, on, type = 'radio') => `<label><input type="${type}" name="${name}" value="${val}" ${on ? 'checked' : ''}><span>${label}</span></label>`;

/* ---------- main pages ---------- */
const chip = (act, val, on, label) => `<button type="button" class="chip" id="c-${act}-${val}" data-act="${act}" data-val="${val}" aria-pressed="${on}">${label}</button>`;
function statusTag(status) {
  const t = { pending: ['wait', 'Waiting'], accepted: ['yes', 'Accepted'], declined: ['no', 'Declined'], invited: ['wait', 'Seat offered'], cancelled: ['no', 'Cancelled'], ridecancelled: ['no', 'Ride cancelled'] }[status];
  return `<span class="tag ${t[0]}">${t[1]}</span>`;
}
// A request counts as cancelled as soon as its ride is.
const statusOf = q => { const r = rideBy(q.rideId); return live(q) && (r === null || r?.status === 'cancelled') ? 'ridecancelled' : q.status; };

function findPage() {
  if (area === 'city') return cityFind();
  const days = week(), keys = days.map(dayKey);
  const pool = rides.filter(r => !isNow(r) && r.dir === F.dir && !gone(r) && !isBlocked(r.driver) && r.home <= F.stop && (F.vehicle === 'all' || r.vehicle === F.vehicle));
  // Until someone picks a day, show the first day that has rides.
  const day = keys.includes(F.date) ? F.date : keys.find(k => pool.some(r => dayKey(start(r)) === k)) || keys[0];
  const list = pool.filter(r => dayKey(start(r)) === day).sort((a, b) => at(a, F.stop) - at(b, F.stop));
  const [from, to] = ends(F), out = F.dir === 'out', date = days[keys.indexOf(day)];
  const stop = `<div class="stop-pick"><label for="fstop">${out ? 'Pick me up at' : 'Drop me at'}</label><select id="fstop">${stopOptions(F.stop)}</select></div>`, fixed = '<strong class="fixed">Adibatla</strong>';
  return `<div class="find">${homeTabs('find')}${alertBar()}<div class="search"><h1 class="sr">Find a ride, ${from} to ${to}</h1>
    <div class="way" data-dir="${F.dir}">${out ? stop : fixed}${icon('arrow')}${out ? fixed : stop}<button type="button" class="swap" id="swap" data-act="swap" aria-label="Swap direction">${icon('swap')}</button></div>
  ${dayPicker(days, keys, day)}</div>${resultsHead(list.length, date)}
  ${list.length ? board(`${day},${F.dir}`, list.map(r => { const [a, b] = out ? [F.stop, LAST] : [LAST, F.stop]; return rideCard(r, a, b, seatButton(r, F.stop), r.further ? `<br>${furtherLabel(r.dir)} ${esc(r.further)}` : ''); })) + askLater
  : noRides(false, pool.length)}${needStrip()}</div>`;
}
/* Home asks who you are first (Find or Offer), then when: Now or a day. "Now" is its own page, #/now, and stays chosen when switching between the two. */
function homeTabs(on) {
  const find = on === 'find' || on === 'now' && N.mode === 'ride';
  return `<nav class="pills" aria-label="Rides">${[['ride', '#/find', 'Find a ride', find], ['drive', '#/post', 'Offer a ride', !find]].map(([mode, to, label, me]) => `<a href="${on === 'now' ? '#/now' : to}" ${on === 'now' ? `id="c-nowMode-${mode}" data-act="nowMode" data-val="${mode}"` : ''} ${me ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
}
// "Now", with how many people someone could ride with: drivers for a rider, riders for a driver.
function nowLabel(drive) {
  const here = area === 'city', n = (drive ? wanted.filter(w => isCity(w) === here && fresh(w) && w.id !== user.uid && !isBlocked(w.id)) : rides.filter(r => isNow(r) && isCity(r) === here && soon(r) && !gone(r) && !isBlocked(r.driver) && r.driver !== user.uid)).length;
  return `Now${n ? `<b class="n" aria-hidden="true">${n}</b><span class="sr">, ${n} ${drive ? n === 1 ? 'rider' : 'riders' : n === 1 ? 'driver' : 'drivers'} live</span>` : ''}`;
}
function goNow(mode) {
  if (drawn === 'find' && area !== 'city') N.road = F.dir === 'out' ? { from: F.stop, to: LAST } : { from: LAST, to: F.stop };
  N.mode = mode; if (drawn === 'now') render(); else go('#/now');
}
// The days on Offer. Choosing Now, or a day while on Now, goes to the other form.
const offerDays = (list, on, now) => (now == null ? '' : radio('goNow', '1', nowLabel(true), now, 'checkbox')) + list.map((d, i) => radio(now ? 'goDay' : 'days', dayKey(d), i ? i === 1 ? 'Tomorrow' : fmtDay(d, { weekday: 'short' }) + ' ' + fmtDay(d, { day: 'numeric' }) : 'Today', [].concat(on).includes(dayKey(d)), now == null ? 'radio' : 'checkbox')).join('');
const dayName = d => dayKey(d) === dayKey(new Date()) ? 'Today' : dayKey(d) === dayKey(new Date(Date.now() + 24 * HOUR)) ? 'Tomorrow' : fmtDay(d);
function alertBar() {
  const { offers, asks } = toAnswer(), list = offers.length ? offers : asks; if (!list.length) return matchBar();
  const next = [...list].sort((a, b) => start(a) - start(b))[0], r = rideBy(next.rideId), one = list.length === 1;
  const title = offers.length ? one ? `${esc(next.driverName)} offers you a seat` : `${list.length} drivers offer you a seat` : one ? `${esc(next.riderName)} asks for a seat` : `${list.length} people ask for a seat`;
  return `<a class="alert" href="#/trips"><b>${list.length}</b><span><strong>${title}</strong><span class="soft">${dayName(start(next))}, ${fmtTime(r ? at(r, next.stop) : start(next))}. Answer now</span></span>${icon('next')}</a>`;
}
/* ---------- trips riders need on coming days ---------- */
// Someone who finds no ride leaves the trip here. Drivers see it on Offer a ride without a name, and a ride that fits shows up on the rider's Home.
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], weekday = d => new Date(dayKey(d) + 'T00:00:00Z').getUTCDay();
const clockText = t => fmtTime(new Date(`2026-01-01T${t}:00+05:30`)), minuteOf = t => t.split(':').reduce((h, m) => h * 60 + +m, 0);
const daysText = days => { const k = [...days].sort().join(''); return { 12345: 'Weekdays', '06': 'Weekends', '0123456': 'Every day' }[k] || [1, 2, 3, 4, 5, 6, 0].filter(d => days.includes(d)).map(d => WEEK[d]).join(', '); };
const needOn = n => n.until.toMillis() > Date.now();
const myNeeds = () => needs.filter(n => myIds.includes(n.id) && needOn(n));
function fitsNeed(n, r) {
  if (isCity(n) !== isCity(r) || r.status !== 'open' || r.driver === user.uid || gone(r) || isBlocked(r.driver)) return false;
  if (!(isNow(r) ? covers(r, n.from, n.to) : r.dir === (n.to === LAST ? 'out' : 'back') && r.home <= Math.min(n.from, n.to)) || seatsLeft(r, n.from, n.to) < 1) return false;
  const t = at(r, n.from), apart = Math.abs(minuteOf(clock(t)) - minuteOf(n.time));
  return t > new Date() && +t <= n.until.toMillis() && n.days.includes(weekday(t)) && Math.min(apart, 1440 - apart) <= 60;
}
const ridesFor = n => rides.filter(r => fitsNeed(n, r)).sort((a, b) => start(a) - start(b));
const needTitle = n => `${spot(n, n.from)} to ${spot(n, n.to)}`, needWhen = n => `${daysText(n.days)}, around ${clockText(n.time)}`;
function needStrip() {
  const list = myNeeds().filter(inArea); if (!list.length) return '';
  return `<section class="needs"><h2>Trips you asked for</h2><ul>${list.map(n => { const k = ridesFor(n).length; return `<li><button type="button" class="needgo" data-act="seeNeed" data-id="${n.id}"><span><strong>${needTitle(n)}</strong><span class="soft">${needWhen(n)}, until ${fmtDay(n.until.toDate(), { day: 'numeric', month: 'short' })}</span></span><span class="tag ${k ? 'yes' : 'wait'}">${k ? `${k} ${k === 1 ? 'ride' : 'rides'}` : 'No ride yet'}</span></button><button type="button" class="linkish" data-act="dropNeed" data-id="${n.id}" aria-label="Remove ${needTitle(n)}">Remove</button></li>`; }).join('')}</ul></section>`;
}
// Rides that fit and that this phone hasn't shown yet.
const matchKey = () => 'matched:' + user.uid, matched = () => (localStorage.getItem(matchKey()) || '').split(',');
function matchBar() {
  const old = matched(), all = myNeeds().map(n => [n, ridesFor(n).filter(r => !old.includes(r.id) && !asked.some(q => q.rideId === r.id))]).filter(x => x[1].length); if (!all.length) return '';
  const n = all.reduce((t, x) => t + x[1].length, 0), [need, [r]] = all[0];
  return `<button type="button" class="alert" data-act="seeNeed" data-id="${need.id}" data-fresh="1"><b>${n}</b><span><strong>${n === 1 ? 'A new ride fits' : 'New rides fit'} a trip you asked for</strong><span class="soft">${needTitle(need)}. ${dayName(start(r))}, ${fmtTime(at(r, need.from))}</span></span>${icon('next')}</button>`;
}
// On Offer a ride: what riders are waiting for, the same trips counted together.
function demand() {
  const groups = new Map();
  for (const n of needs) if (inArea(n) && needOn(n) && !myIds.includes(n.id)) { const k = [n.from, n.to, Math.round(minuteOf(n.time) / 30), [...n.days].sort().join('')].join(); groups.set(k, [...groups.get(k) || [], n]); }
  const list = [...groups.values()].sort((a, b) => b.length - a.length).slice(0, 5);
  return list.length ? `<section class="needs first"><h2>Riders need these trips</h2><p class="soft">Going one of these ways? Tap it to fill in the form.</p><ul>${list.map(g => `<li><button type="button" class="needgo" data-act="offerNeed" data-id="${g[0].id}"><span><strong>${needTitle(g[0])}</strong><span class="soft">${needWhen(g[0])}</span></span><span class="tag yes">${g.length} ${g.length === 1 ? 'rider' : 'riders'}</span></button></li>`).join('')}</ul></section>` : '';
}
const needTrip = () => area === 'city' ? { area, from: C.from, to: C.to } : F.dir === 'out' ? { from: F.stop, to: LAST } : { from: LAST, to: F.stop };
function needPage() {
  const t = needTrip(), back = '<a class="back" href="#/find">Back to rides</a>';
  if (t.from == null || t.to == null || t.from === t.to) return `${back}<div class="empty"><h1>Choose your two places first</h1><p>Pick where you start and where you are going, then ask drivers for that trip.</p><a class="btn" href="#/find">Choose places</a></div>`;
  const picked = F.date ? [weekday(new Date(F.date + 'T12:00:00+05:30'))] : [1, 2, 3, 4, 5];
  return `${back}<h1>Ask drivers for this trip</h1><form class="panel" data-form="need" novalidate>
    <ol class="ends"><li>${spot(t, t.from)}</li><li>${spot(t, t.to)}</li></ol>
    <fieldset><legend>Which days?</legend><div class="choice week">${[1, 2, 3, 4, 5, 6, 0].map(d => radio('days', d, WEEK[d], picked.includes(d), 'checkbox')).join('')}</div></fieldset>
    ${field('time', 'Pickup at about', 'time', `value="${t.from === LAST && area === 'road' ? '18:00' : '08:30'}"`, 'We look for rides within an hour of this.')}
    <fieldset><legend>Keep asking for</legend><div class="choice">${radio('weeks', '4', '4 weeks', !F.date)}${radio('weeks', '1', '1 week', !!F.date)}</div></fieldset>
    ${error}<button class="btn wide">Ask drivers</button>
    <p class="soft">Drivers see the two places, the days and the time, without your name, number or exact pin. When a ride fits, it shows on Home the next time you open the app. There are no phone alerts.</p></form>`;
}
// A need and the member's own list change in one step. firestore.rules allows one at a time.
async function dropNeed(id) {
  const s = await D.getDoc(ref('mytrips', user.uid)), ids = s.data()?.ids || []; if (!ids.includes(id)) return;
  const b = D.writeBatch(db); b.delete(ref('needs', id)); b.set(ref('mytrips', user.uid), { ids: ids.filter(x => x !== id), last: id }); await b.commit();
}
async function tidyNeeds() {
  const ids = (await D.getDoc(ref('mytrips', user.uid))).data()?.ids || [];
  for (const id of ids) { const s = await D.getDoc(ref('needs', id)); if (!s.exists() || !needOn(s.data())) await dropNeed(id); }
}
const dayPicker = (days, keys, day) => `<div class="days week" role="group" aria-label="When"><button type="button" class="chip golive" id="c-goNow" data-act="goNow" data-val="ride" aria-pressed="${day === 'now'}">${nowLabel()}</button>${days.map((d, i) => chip('date', keys[i], keys[i] === day, `${fmtDay(d, { weekday: 'short' })}<small>${fmtDay(d, { day: 'numeric' })}</small>`)).join('')}</div>`;
const resultsHead = (n, date, words = '') => `<div class="head"><h2>${n} ${n === 1 ? 'ride' : 'rides'} ${words}on ${fmtDay(date)}</h2><div class="filters" role="group" aria-label="Vehicle">${chip('vehicle', 'all', F.vehicle === 'all', 'All')}${chip('vehicle', 'car', F.vehicle === 'car', `${icon('car')}<span class="sr">Car</span>`)}${chip('vehicle', 'bike', F.vehicle === 'bike', `${icon('bike')}<span class="sr">Bike</span>`)}</div></div>`;
// Cards are swiped sideways on a phone and stacked on a wide screen. The key says which list it is, so a redraw keeps the place in it.
const board = (key, cards) => `<ul class="board swipe" data-key="${key}">${cards.join('')}</ul>`;
function keepPlace(draw) {
  const old = $('.swipe'), key = old?.dataset.key, x = old?.scrollLeft; draw();
  const box = $('.swipe'); if (x && box?.dataset.key === key) box.scrollLeft = x;
}
function rideCard(r, a, b, cta, about = '', more = '') {
  const left = seatsLeft(r, a, b);
  return `<li class="card"><a class="ride" href="#/ride/${r.id}"><span class="who">${avatar(r.driverName)}<span><strong>${esc(r.driverName)}</strong> ${rating(r.driver)}<br><span class="soft">${icon(r.vehicle)}${kind(r)}, ${esc(r.model)}${about}</span>${more}</span></span>
    ${leg(at(r, a), spot(r, a), at(r, b), spot(r, b))}<span class="right"><span class="cost">₹${fare(r, a, b)}</span><span class="soft">${left > 0 ? `${left} ${left === 1 ? 'seat' : 'seats'} left` : 'Full'}</span></span></a><div class="cta">${cta}</div></li>`;
}
// A ride that passes this rider's way. The map above draws the card in view, so it says little more than the times and the walks.
const metres = km => km * 1.3 < .1 ? 'right there' : km * 1.3 < 1 ? `${Math.round(km * 130) * 10} m` : `${(km * 1.3).toFixed(1)} km`;
const myEnd = k => P[k] ? P[k].at : PLACES[C[k]].slice(1, 3);
const comes = k => k === 'from' && P.from && P.come;
function matchCard(r, a, b, cta = seatButton(r, a, b), about = '') {
  const left = seatsLeft(r, a, b), hop = (k, i) => {
    const km = gap(myEnd(k), spotAt(r, i)), what = k === 'from' ? 'pickup' : 'drop';
    const text = comes(k) ? 'Comes to you' : km * 1.3 < .1 ? 'No walk' : `${metres(km)} walk`;
    return `<li><b>${fmtTime(at(r, i))}</b><span>${comes(k) ? esc(P.from.name) : spot(r, i)}</span><button type="button" class="walkto${km * 1.3 > 1.5 && !comes(k) ? ' long' : ''}" data-act="seeWalk" data-id="${r.id}" data-k="${k}" aria-label="${text}, show the ${what} on the map">${text}</button></li>`;
  };
  return `<li class="card match" data-ride="${r.id}" data-a="${a}" data-b="${b}"><a class="ride" href="#/ride/${r.id}"><span class="who">${avatar(r.driverName)}<span><strong>${esc(r.driverName)}</strong> ${rating(r.driver)}<br><span class="soft">${icon(r.vehicle)}${kind(r)}, ${esc(r.model)}</span></span></span>
    <span class="right"><span class="cost">₹${fare(r, a, b)}</span><span class="soft">${left > 0 ? `${left} ${left === 1 ? 'seat' : 'seats'} left` : 'Full'}</span></span>${about && `<span class="eta">${about}</span>`}</a><ol class="hops">${hop('from', a)}${hop('to', b)}</ol><div class="cta">${cta}</div></li>`;
}
// The card in view: the one swiped to on a phone, the one pointed at where cards are stacked.
function cardInView() {
  const box = $('.swipe'), cards = box ? [...box.children] : [];
  if (cards.length > 1 && getComputedStyle(box).display === 'flex') return cards[Math.min(cards.length - 1, Math.round(box.scrollLeft / (cards[1].offsetLeft - cards[0].offsetLeft)))];
  return cards.find(c => c.dataset.ride === look.id) || cards[0];
}
function lookAt(id) { if (look.id === id) return; look.id = id; look.zoom = ''; drawPick(); }
addEventListener('scroll', e => { if (e.target.matches?.('.swipe')) { const c = cardInView(); if (c?.dataset.ride) lookAt(c.dataset.ride); } }, { capture: true, passive: true });
for (const type of ['pointerover', 'focusin']) document.addEventListener(type, e => { const c = e.target.closest?.('.card.match'); if (c && getComputedStyle(c.parentElement).display !== 'flex') lookAt(c.dataset.ride); });
// The streets a ride takes, from OSRM, a free route service over OpenStreetMap. Only the driver's places as every member
// sees them, or will once the ride is posted, and the listed pickup and drop are sent, never a rider's own pin. Asked once the swiping stops.
const ROUTES = 'https://router.project-osrm.org/route/v1/driving/';
const routes = new Map(); let routeWait = 0;
function streets(points) {
  const path = points.filter((p, i) => !i || gap(p, points[i - 1]) > .03).map(p => `${p[1]},${p[0]}`).join(';');
  if (routes.has(path) || !path.includes(';')) return routes.get(path);
  clearTimeout(routeWait);
  routeWait = setTimeout(async () => {
    if (routes.has(path)) return;
    routes.set(path, null); // asked, no answer yet
    try {
      const r = await fetch(`${ROUTES}${path}?overview=full&geometries=geojson`, { signal: AbortSignal.timeout(8000), referrerPolicy: 'origin' });
      const line = r.ok && (await r.json()).routes?.[0]?.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
      if (!line) throw Error('Routes answered ' + r.status);
      routes.set(path, line); drawPick();
    } catch (e) { console.error(e); setTimeout(() => routes.delete(path), 3e4); } // the straight line stays; a later look asks again
  }, 450);
  return null;
}
const seeRide = r => `<a class="btn plain" href="#/ride/${r.id}">See this ride</a>`;
function seatButton(r, from, to = '') {
  const q = asked.find(x => x.rideId === r.id && x.status !== 'cancelled');
  if (r.driver === user.uid) return '<span class="tag">Your ride</span><a class="btn plain" href="#/trips">See requests</a>';
  if (q) return `${statusTag(statusOf(q))}<a class="btn plain" href="#/trips">Open My rides</a>`;
  return `<a class="btn plain" href="#/ride/${r.id}" aria-label="Details of the ride with ${esc(r.driverName)}">Details</a>${seatsLeft(r, from, to === '' ? null : to) > 0 ? `<button type="button" class="btn" data-act="askSeat" data-id="${r.id}" data-from="${from}" data-to="${to}">Request seat</button>` : ''}`;
}
const leg = (t1, a, t2, b) => `<span class="leg"><span><b>${fmtTime(t1)}</b> <span>${a}</span></span><span><b>${fmtTime(t2)}</b> <span>${b}</span></span></span>`;

function ridePage(id) {
  const r = rideBy(id), back = `<a class="back" href="#/${r && isNow(r) && !isCity(r) ? 'now' : 'find'}">Back to rides</a>`;
  if (!r && !ridesReady) return '<p class="soft">Loading…</p>';
  if (!r || isBlocked(r.driver)) return `${back}<div class="empty"><h1>Ride not available</h1><p>It may have been cancelled or already left.</p></div>`;
  const q = asked.find(x => x.rideId === id), mine = r.driver === user.uid, left = r.seats - r.taken, out = r.dir === 'out';
  const stop = q && live(q) ? q.stop : Math.max(r.home, F.stop), [from, to] = ends(r), name = esc(r.driverName);
  let box;
  if (mine) box = `<p>This is your ride.</p><div class="actions"><a class="btn" href="#/trips">See requests</a>${r.status === 'open' && !gone(r) ? shareRide(r) : ''}${canEdit(r) ? `<a class="btn plain" href="#/edit/${id}">Edit</a>` : ''}</div>`;
  else if (r.status === 'cancelled') box = `<p>${name} cancelled this ride.</p>`;
  else if (q && q.status !== 'cancelled') box = `<div class="sign-row"><p>Your request</p>${statusTag(statusOf(q))}</div><a class="btn plain" href="#/trips">Open My rides</a>`;
  else if (gone(r)) box = '<p>This ride has already left.</p>';
  else if (isNow(r) ? !freeParts(r).length : left < 1) box = '<p>This ride is full.</p>';
  else if (isCity(r)) box = cityAskBox(r);
  else if (isNow(r)) box = `<p>${name} is live now. Choose your stops there to ask for a seat.</p><button type="button" class="btn" data-act="goNow" data-val="ride">See rides leaving now</button>`;
  else box = `<p><strong>₹${r.cost}</strong> cost share, paid straight to ${name}. After ${name} accepts, a chat opens so you can agree where to meet. Your phone number stays hidden unless you share it.</p>
    <div class="field"><label for="rstop">${out ? 'Pick me up at' : 'Drop me at'}</label><select id="rstop">${STOPS.slice(0, LAST).map((s, i) => i < r.home ? '' : `<option value="${i}" ${i === stop ? 'selected' : ''}>${s.name}, ${fmtTime(at(r, i))}</option>`).join('')}</select></div>
    <button type="button" class="btn wide" data-act="request" data-id="${id}">Request a seat</button>`;
  let idx = isCity(r) ? [...new Set([r.from, ...(q && live(q) ? [q.stop, q.drop] : []), r.to])] : STOPS.map((_, i) => i).filter(i => isNow(r) ? i >= Math.min(r.from, r.to) && i <= Math.max(r.from, r.to) : i >= r.home); if (!out && !isCity(r)) idx.reverse();
  return `${back}<h1>${from} to ${to}</h1><p>${fmtDay(start(r), { weekday: 'long', day: 'numeric', month: 'long' })}</p>
  <div class="cols"><div><div class="panel">${person(r.driver, r.driverName, mine ? '' : ' <span class="soft">Driver</span>')}</div><div class="panel">${box}</div>
  ${mine ? '' : (r.status === 'open' && !gone(r) ? `<div class="links"><button type="button" class="linkish" data-act="shareRide" data-id="${id}">${icon('share')}Send this ride to a friend</button></div>` : '') + safety(r.driver, r.driverName, id)}</div>
  <div><div class="panel"><dl><dt>${kind(r)}</dt><dd>${esc(r.model)}</dd><dt>Seats</dt><dd>${left} of ${r.seats} left${left < r.seats && freeText(r) ? `<br><span class="soft">Free from ${freeText(r)}</span>` : ''}</dd>${isCity(r) ? `<dt>Whole trip</dt><dd>₹${r.cost} a seat, about ${cityKm(r.from, r.to).toFixed(0)} km</dd>` : ''}
    ${r.vehicle === 'bike' ? `<dt>Helmet</dt><dd>${r.helmet ? 'Spare helmet provided' : 'Bring your own'}</dd>` : ''}
    ${r.further ? `<dt>${furtherLabel(r.dir)}</dt><dd>${esc(r.further)}<br><span class="soft">Not included in the ₹${r.cost}. Agree any extra petrol share before the trip.</span></dd>` : ''}
    ${r.note ? `<dt>Note</dt><dd>${esc(r.note)}</dd>` : ''}</dl></div>
  <div class="panel"><h2>${isCity(r) ? 'Trip' : 'Stops'} and approximate times</h2><ol class="route">${idx.map(i => `<li class="${!mine && (isNow(r) ? q && live(q) && (i === q.stop || i === q.drop) : i === stop) ? 'mine' : ''}"><span>${spot(r, i)}</span><span>${fmtTime(at(r, i))}</span></li>`).join('')}</ol></div></div></div>`;
}

const WHY = { unsafe: 'Unsafe driving or riding', harassment: 'Harassment or rude behaviour', money: 'Asked for extra money', noshow: 'Did not turn up', fake: 'Fake profile' };
const safety = (who, name, rideId) => `<details class="panel"><summary>Report or block ${esc(name)}</summary>
  <form data-form="report" data-who="${esc(who)}" data-ride="${rideId}"><div class="field"><label for="why-${rideId}-${esc(who)}">What happened?</label>
  <select id="why-${rideId}-${esc(who)}" name="why">${Object.entries(WHY).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
  <p class="soft">In an emergency, call 112. Reports go to the organiser and are not watched live.</p>
  <div class="actions"><button class="btn danger">Report and block</button><button type="button" class="btn plain" data-act="block" data-who="${esc(who)}">Block only</button></div></form></details>`;
const chatLink = (k, label, cls = '') => { const n = unread(k); return `<a class="btn ${cls}" href="#/${k}">${icon('chat')}${label}${n ? ` <span class="tag new">${n} new</span>` : ''}</a>`; };
function contactBox(q) {
  if (start(q) < Date.now() - 47 * HOUR) return '';
  const driving = q.driver === user.uid, theirs = feed.get(`${driving ? 'rider' : 'driver'}/${q.id}`), name = esc(other(q)[1]);
  return `<dl><dt>Phone</dt><dd>${theirs?.phone ? `<a href="tel:+91${esc(theirs.phone)}">${esc(theirs.phone)}</a>` : `<span class="soft">${name} hasn't shared a number</span>`}</dd>${theirs?.upi ? `<dt>UPI ID</dt><dd>${esc(theirs.upi)}</dd>` : ''}</dl>
    ${shareToggle(q)}`;
}
const lostLink = q => canLost(q) ? chatLink('lost/' + q.id, 'Lost something?', 'plain') : '';
// Rating opens at the expected arrival and closes 14 days after the start, as in firestore.rules.
function rateBox(q) {
  const r = rideBy(q.rideId), id = q.id + (q.driver === user.uid ? '_d' : '_r'), sent = given.find(x => x.id === id), name = esc(other(q)[1]);
  if (sent) return `<p class="rated">You gave ${name} ${icon('star')}${sent.stars}</p>`;
  if (r?.status !== 'open' || new Date() < arrives(r) || Date.now() > +start(r) + 14 * 24 * HOUR) return '';
  return `<form class="rate" data-form="rate" data-id="${q.id}" novalidate><fieldset><legend>How was the ride with ${name}?</legend><div class="stars">${[1, 2, 3, 4, 5].map(n => `<input type="radio" id="s${n}-${id}" name="stars" value="${n}"><label for="s${n}-${id}">${icon('star')}<span class="sr">${n} ${n === 1 ? 'star' : 'stars'}</span></label>`).join('')}</div></fieldset>
    ${error}<button class="btn plain">Send rating</button><p class="soft">Only the average is shown, after 3 ratings.</p></form>`;
}
function safeLinks(q, r) {
  if (!chatOn(r)) return '';
  return `<div class="links"><button type="button" class="linkish" data-act="shareTrip" data-id="${q.id}">${icon('share')}Share trip with family</button>${Date.now() > +start(r) - HOUR / 2 ? `<a class="linkish" href="tel:112">${icon('shield')}Call 112</a>` : ''}</div>`;
}
// The top of every card on My rides: time and state, who, and the two places. Under it: the price, one main button and a menu for the rest.
const tripHead = (id, time, tag, ic, who, a, b) => `<div class="sign-row"><h3 class="time"><a href="#/ride/${id}">${time}</a></h3>${tag}</div><p class="soft">${icon(ic)} ${who}</p><ol class="ends"><li>${a}</li><li>${b}</li></ol>`;
const more = (label, items) => items.trim() ? `<details class="more"><summary aria-label="${label}">${icon('dots')}</summary><div>${items}</div></details>` : '';
const foot = (price, buttons, menu) => price || buttons || menu ? `<div class="foot"><span class="price">${price}</span>${buttons}${menu}</div>` : '';
const chatIcon = k => { const n = unread(k); return `<a class="btn plain round" href="#/${k}">${icon('chat')}<span class="sr">Open chat</span>${n ? `<b>${n}<span class="sr"> new</span></b>` : ''}</a>`; };
const redItem = (act, id, label) => `<button type="button" class="linkish give" data-act="${act}" data-id="${id}">${label}</button>`;
// Live trip comes first when it is open, then the chat. The lost item chat is the main button once those have closed.
function tripButtons(r, chat, lost) {
  if (r && tripOn(r) && chat) return liveLink(r) + chatIcon('chat/' + r.id);
  return chat ? chatLink('chat/' + r.id, 'Open chat') : lost;
}
// On My rides: how far the driver is, while they share a live location.
function liveLine(q) {
  const r = rideBy(q.rideId); if (!r || statusOf(q) !== 'accepted' || ['here', 'done'].includes(q.step) || !tripOn(r) || !spotOf(r)) return '';
  const [a, b] = legOf(q, r); return `${icon('pin')}<strong>Live</strong> ${q.step === 'riding' ? etaText(r, b, at(r, b), 'Reaching') : etaText(r, a, at(r, a), 'At your pickup', pinOf(q))}`;
}
const drawLiveLines = () => document.querySelectorAll('[data-live]').forEach(p => { const q = asked.find(x => x.id === p.dataset.live); if (q) p.innerHTML = liveLine(q); });
setInterval(() => { if (drawn === 'trips') drawLiveLines(); }, 3e4);
// There are no phone alerts, so a calendar entry is the reminder. Nothing is sent to Google until someone taps it.
function calendar(title, from, to, where, details) {
  if (+from < Date.now() + HOUR / 2) return '';
  const t = d => d.toISOString().replace(/[-:]|\.\d+/g, ''), url = 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${t(from)}/${t(to)}`, location: `${where}, Hyderabad`, details: `${details} ${location.origin}/app/#/trips` });
  return `<p class="links"><a class="linkish" target="_blank" rel="noopener" href="${esc(url)}">${icon('list')}Add to Google Calendar for a reminder</a></p>`;
}
// Opens the rider's own UPI app with the driver and the amount filled in. The rider checks it and pays there.
const TOUCH = matchMedia('(pointer: coarse)').matches;
function payBox(q, r) {
  const upi = feed.get('driver/' + q.id)?.upi, sum = fare(r, q.stop, q.drop); if (q.rider !== user.uid || q.step !== 'done' || !sum || !/^[\w.-]+@[A-Za-z0-9.-]+$/.test(upi || '')) return '';
  const url = `upi://pay?pa=${upi}&pn=${encodeURIComponent(q.driverName)}&am=${sum}.00&cu=INR&tn=${encodeURIComponent('Hyderabad Pool ride')}`;
  return `<div class="pay"><div class="actions">${TOUCH ? `<a class="btn" href="${esc(url)}">${icon('rupee')}Pay ₹${sum} by UPI</a>` : ''}<button type="button" class="btn plain" data-act="copyUpi" data-val="${esc(upi)}">Copy UPI ID</button></div><p class="soft">${esc(upi)}. Check the name in your UPI app before you pay. If you already paid, there is nothing more to do: this app can't see payments.</p></div>`;
}
function askedPanel(q) {
  const r = rideBy(q.rideId), s = statusOf(q), name = esc(q.driverName), soon = !gone(q), tag = s === 'accepted' ? stepTag(q) : statusTag(s), what = `More about the ride with ${name}`;
  let body = '', buttons = '', items = '';
  if (s === 'pending') { body = `<p class="soft">${name} ${soon ? 'hasn\'t answered yet.' : 'didn\'t answer in time.'}</p>`; if (soon) items = redItem('cancel', q.id, 'Cancel request'); }
  if (s === 'invited') {
    body = soon ? `<p>${name} is on the way and offers you a seat. ${r ? `${kind(r)}, ${esc(r.model)}.` : ''} ${rating(q.driver)}</p><div class="actions"><button type="button" class="btn" data-act="take" data-id="${q.id}">Take the seat</button><button type="button" class="btn plain" data-act="cancel" data-id="${q.id}">No thanks</button></div>` : '<p class="soft">This offer has run out.</p>';
    if (soon) items = safety(q.driver, q.driverName, q.rideId);
  }
  if (s === 'accepted') {
    const chat = chatOn(r), lost = lostLink(q);
    body = (r && soon && !q.step ? calendar(`Ride to ${spot(r, legOf(q, r)[1])}`, at(r, legOf(q, r)[0]), at(r, legOf(q, r)[1]), spot(r, legOf(q, r)[0]), `Driver: ${q.driverName}. ${kind(r)}: ${r.model}.`) : '') + (r ? payBox(q, r) : '') + greenLine(q) + rateBox(q); buttons = tripButtons(r, chat, lost);
    items = contactBox(q) + safeLinks(q, r) + (chat ? lost : '') + (soon && !['riding', 'done'].includes(q.step) ? redItem('cancel', q.id, 'Give up my seat') : '');
  }
  if (!r) return `<div class="panel trip"><div class="sign-row"><h3>Ride with ${name}</h3>${tag}</div>${body}${foot('', buttons, more(what, items))}</div>`;
  const [a, b] = legOf(q, r);
  return `<div class="panel trip">${tripHead(q.rideId, fmtTime(at(r, a)), tag, r.vehicle, `${name} is driving`, pinOf(q) ? esc(pinOf(q).name) : spot(r, a), spot(r, b))}<p class="liveline" data-live="${q.id}">${liveLine(q)}</p>
    ${q.come && live(q) ? `<p class="soft">${icon('pin')} ${s === 'accepted' ? `${name} is coming to your pin.` : `You asked ${name} to come to your pin.`}</p>` : ''}${foot(`₹${fare(r, q.stop, q.drop)} share`, buttons, more(what, items))}${body}</div>`;
}
function riderPanel(q, r) {
  const full = seatsLeft(r, q.stop, q.drop) < 1, name = esc(q.riderName);
  const body = q.status === 'pending' ? `<div class="actions">${full ? `<p>No seats left${r.legs ? ' on that part' : ''}.</p>` : `<button type="button" class="btn" data-act="accept" data-id="${q.id}">Accept</button>`}<button type="button" class="btn plain" data-act="decline" data-id="${q.id}">Decline</button></div>`
    : q.status === 'invited' ? `<div class="actions"><p>${name} hasn't answered yet.</p><button type="button" class="btn plain" data-act="decline" data-id="${q.id}">Take back the offer</button></div>`
    : greenLine(q) + rateBox(q);
  const items = (q.status === 'accepted' ? contactBox(q) + lostLink(q) + (gone(r) || ['riding', 'done'].includes(q.step) ? '' : redItem('decline', q.id, 'Remove from ride')) : '') + safety(q.rider, q.riderName, q.rideId);
  return `<div class="panel"><div class="sign-row">${person(q.rider, q.riderName)}<span class="state">${stepTag(q)}${more(`More about ${name}`, items)}</span></div><p>${fmtTime(at(r, q.stop))} at ${spot(r, q.stop)}${q.drop != null ? ` to ${spot(r, q.drop)}, ₹${fare(r, q.stop, q.drop)}` : ''}</p>${askedCome(q, r)}${body}</div>`;
}

/* ---------- chats ---------- */
function messages(k, driver) {
  const list = shown(k);
  return list.length ? list.map(m => `<li class="${m.by === user.uid ? 'me' : ''}"><span class="soft"><strong>${m.by === user.uid ? 'You' : esc(m.name)}</strong>${m.by === driver ? ' (driver)' : ''}, ${fmtTime(m.createdAt.toDate())}</span><p>${esc(m.text)}</p></li>`).join('')
    : `<li class="none soft">${feed.has(k) ? 'No messages yet. Say hello and agree where to meet.' : 'Loading messages…'}</li>`;
}
const chatBox = (k, driver) => `<div class="panel chat"><ul id="msgs" data-key="${k}" data-driver="${esc(driver)}" role="log" aria-label="Messages" tabindex="0">${messages(k, driver)}</ul>
  <form data-form="message" data-key="${k}" novalidate><label class="sr" for="msg">Message</label><div class="say"><input id="msg" name="text" type="text" maxlength="300" autocomplete="off" placeholder="Type a message"><button class="btn">Send</button></div>${error}</form></div>`;
const toTrips = '<a class="back" href="#/trips">Back to My rides</a>', toChats = '<a class="back" href="#/chats">Back to Chats</a>';
const closed = why => `${toTrips}<div class="empty"><h1>This chat is closed</h1><p>${why}</p></div>`;
// Everyone else in a ride chat. A rider knows the driver, and other riders once they write.
function peopleIn(id) {
  const r = rideBy(id), people = new Map(shown('chat/' + id).map(m => [m.by, m.name]));
  if (r.driver === user.uid) incoming.filter(q => q.rideId === id && q.status === 'accepted').forEach(q => people.set(q.rider, q.riderName)); else people.set(r.driver, r.driverName);
  people.delete(user.uid);
  return people;
}
const withNames = id => rideBy(id).driver === user.uid ? [...peopleIn(id).values()].map(esc).join(', ') : esc(rideBy(id).driverName);
const reportAll = id => [...peopleIn(id)].map(([who, name]) => safety(who, name, id)).join('');
function chatPage(id) {
  const r = rideBy(id), driving = r?.driver === user.uid, on = r && chatOn(r) && (driving ? joined(r) : accepted().some(q => q.rideId === id && q.rider === user.uid));
  if (!on) return closed('Ride chats are for the driver and accepted riders, and close 1 hour after the expected arrival.');
  return `${toChats}<h1>Ride chat</h1><p>${fmtDay(start(r))}, ${fmtTime(start(r))} to ${ends(r)[1]}, with <span id="with">${withNames(id)}</span></p>
    <p class="soft">${r.vehicle === 'car' ? 'The driver and everyone with a seat can read this. ' : ''}It closes at ${fmtTime(chatEnds(r))}. There are no phone alerts, so check back before you leave.</p>
    <div id="calls">${calls(id)}</div>${chatBox('chat/' + id, r.driver)}<div id="others">${reportAll(id)}</div>`;
}
function lostPage(id) {
  const q = accepted().find(x => x.id === id), r = q && rideBy(q.rideId);
  if (!q || !canLost(q)) return closed('Lost item chats open after the ride and close 2 days after it started.');
  const [who, name] = other(q);
  return `${toChats}<h1>Lost something?</h1><p>Private chat with ${esc(name)} about ${fmtDay(start(q))}, ${fmtTime(start(q))} to ${ends(r)[1]}.</p>
    <p class="soft">Only the two of you can read this. It closes on ${fmtDay(lostEnds(r))} at ${fmtTime(lostEnds(r))}.</p>${chatBox('lost/' + id, q.driver)}
    <details class="panel"><summary>No reply? Tell us</summary><form data-form="lost" data-who="${esc(who)}" data-ride="${q.rideId}" novalidate>
      ${field('note', 'What did you lose or find?', 'text', 'maxlength="300" placeholder="Blue bag, left on the back seat"', 'This goes to the organiser with your name and this ride. We may call or email you about it. We can\'t promise to find it.')}
      ${error}<button class="btn">Send to the organiser</button></form></details>${safety(who, name, q.rideId)}`;
}
function drawMessages() {
  const box = $('#msgs'); if (!box) return;
  const k = box.dataset.key, html = messages(k, box.dataset.driver);
  if (box.drawn !== html) { box.innerHTML = box.drawn = html; box.scrollTop = box.scrollHeight; } // leave the scroll alone otherwise
  markSeen(k);
  const others = $('#others'), id = k.slice(5); // names can arrive after the page is drawn
  if (!others || !rideBy(id)) return;
  $('#with').innerHTML = withNames(id);
  const top = $('#calls'), row = calls(id); if (top.drawn !== row) top.innerHTML = top.drawn = row;
  const list = reportAll(id);
  if (others.drawn !== list && !$('details[open]', others)) others.innerHTML = others.drawn = list;
}
// Every open chat, newest message first. The search looks at names and messages already on this phone.
let chatWords = '';
function chatList() {
  const words = chatWords.trim().toLowerCase(), all = openChats().map(k => {
    const [type, id] = k.split('/'), q = type === 'lost' && accepted().find(x => x.id === id), r = rideBy(q ? q.rideId : id); if (!r || (type === 'lost' && !q)) return null;
    const names = q ? [other(q)[1]] : r.driver === user.uid ? [...peopleIn(id).values()] : [r.driverName], list = shown(k), last = list.at(-1);
    return { k, names, list, last, n: unread(k), about: `${q ? 'Lost item, ride on ' : ''}${dayName(start(r))}, ${fmtTime(start(r))} to ${ends(r)[1]}`, t: last ? last.createdAt.toMillis() : 0 };
  }).filter(c => c && (c.t || c.k.startsWith('chat/'))), found = all.filter(c => !words || [...c.names, ...c.list.map(m => m.text)].some(x => x.toLowerCase().includes(words))).sort((a, b) => b.t - a.t);
  if (!all.length) return '<div class="none"><h2>No chats yet</h2><p class="soft">When a driver accepts a seat, the ride chat shows up here. It closes an hour after the ride.</p></div>';
  return found.length ? `<div class="menu chats">${found.map(c => `<a href="#/${c.k}">${avatar(c.names[0] || '?')}<span><strong>${c.names.map(esc).join(', ')}</strong><span class="soft">${c.about}</span><span class="last">${c.last ? `${c.last.by === user.uid ? 'You: ' : ''}${esc(c.last.text)}` : 'No messages yet'}</span></span><span class="side">${c.last ? `<span class="soft">${fmtTime(c.last.createdAt.toDate())}</span>` : ''}${c.n ? `<b>${c.n}<span class="sr"> new</span></b>` : ''}</span></a>`).join('')}</div>` : '<div class="none"><h2>Nothing found</h2><p class="soft">Try another name or word.</p></div>';
}
const chatsPage = () => `<h1>Chats</h1><div class="lookup">${icon('search')}<label class="sr" for="chatsearch">Search names or messages</label><input id="chatsearch" type="text" autocomplete="off" placeholder="Search names or messages" value="${esc(chatWords)}"></div><div id="chatlist">${chatList()}</div>`;
document.addEventListener('input', e => { if (e.target.id === 'chatsearch') { chatWords = e.target.value; $('#chatlist').innerHTML = chatList(); } });
/* ---------- live trip: status, pickup code, map and position ---------- */
const STEPS = { coming: 'On the way', here: 'At pickup', riding: 'Ride started', done: 'Reached' };
const tripOn = r => chatOn(r) && Date.now() > +start(r) - HOUR + 5e3; // firestore.rules has the same times
const inTrip = id => { const r = rideBy(id); return chatOn(r) && (r.driver === user.uid ? joined(r) : accepted().some(q => q.rideId === id && q.rider === user.uid)); };
const legOf = (q, r) => q.drop != null ? [q.stop, q.drop] : r.dir === 'out' ? [q.stop, LAST] : [LAST, q.stop];
const stepTag = q => q.status === 'accepted' && q.step ? `<span class="tag yes">${STEPS[q.step]}</span>` : statusTag(q.status);
const liveLink = r => tripOn(r) ? `<a class="btn" href="#/live/${r.id}">${icon('pin')}Live trip</a>` : '';

// Kilometres on a flat map are close enough for a 19 km road.
const xy = ([lat, lng]) => [lat * 110.6, lng * 105.6], gap = (a, b) => { const [p, q] = [xy(a), xy(b)]; return Math.hypot(p[0] - q[0], p[1] - q[1]); };
const ROAD_KM = ROAD.reduce((t, p, i) => [...t, i ? t[i - 1] + gap(ROAD[i - 1], p) : 0], []);
// How far along the road a point is, and how far off it.
function onRoad(point) {
  let best = { off: Infinity };
  const p = xy(point);
  for (let i = 1; i < ROAD.length; i++) {
    const a = xy(ROAD[i - 1]), b = xy(ROAD[i]), dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const off = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    if (off < best.off) best = { off, km: ROAD_KM[i - 1] + t * (ROAD_KM[i] - ROAD_KM[i - 1]) };
  }
  return best;
}
const STOP_KM = STOP_AT.map(p => onRoad(p).km);
// Minutes from a position to a stop, using the stop times in data.js. No live traffic. null when it can't be told.
function minutesTo(r, here, stop, pin) {
  if (isCity(r)) { // straight line, stretched to road length, at this trip's average speed
    const far = gap([here.lat, here.lng], pin ? [pin.lat, pin.lng] : spotAt(r, stop)) * 1.35;
    return far > 60 ? null : Math.round(far * travel(r, r.from, r.to) / cityKm(r.from, r.to));
  }
  const { off, km } = onRoad([here.lat, here.lng]); if (off > 15) return null;
  const i = Math.max(1, STOP_KM.findIndex(k => k >= km) === -1 ? LAST : STOP_KM.findIndex(k => k >= km)), t = Math.max(0, Math.min(1, (km - STOP_KM[i - 1]) / (STOP_KM[i] - STOP_KM[i - 1])));
  const done = STOPS[i - 1].min + t * (STOPS[i].min - STOPS[i - 1].min), left = r.dir === 'out' ? STOPS[stop].min - done : done - STOPS[stop].min;
  return left < -3 ? null : Math.round(Math.max(0, left) + (off > 0.3 ? off * 2.5 : 0));
}
const seenAt = s => s?.at?.toMillis?.() ?? s?.at;
function spotOf(r) { // where the driver is, or null if not shared or too old to trust
  const s = r.driver === user.uid ? track.id === r.id && track.last : feed.get('live/' + r.id);
  return s && s.lat != null && Date.now() - seenAt(s) < 2 * 6e4 ? s : null;
}
function etaText(r, stop, planned, verb, pin) {
  const s = spotOf(r), m = s && minutesTo(r, s, stop, pin);
  if (m == null) return `${verb} about ${fmtTime(planned)}, by the planned time.`;
  return m < 1 ? `${verb} now.` : `${verb} in about ${m} min, around ${fmtTime(new Date(Date.now() + m * 6e4))}.`;
}
function callButton(q) {
  const [who, name] = other(q), phone = feed.get(`${q.driver === user.uid ? 'rider' : 'driver'}/${q.id}`)?.phone;
  return phone ? `<a class="btn plain" href="tel:+91${esc(phone)}">${icon('phone')}Call ${esc(name)}</a>` : '';
}
function shareToggle(q) {
  const driving = q.driver === user.uid, mine = feed.get(`${driving ? 'driver' : 'rider'}/${q.id}`), name = esc(other(q)[1]);
  return mine ? `<div class="share"><span class="soft">${mine.phone ? `${name} can see your number.` : `${name} can't see your number.`}</span><button type="button" class="linkish" data-act="share" data-id="${q.id}" data-on="${mine.phone ? '' : 1}">${mine.phone ? 'Hide my number' : 'Share my number'}</button></div>` : '';
}
// Top of the ride chat. A driver may have several riders.
function calls(id) {
  const all = accepted().filter(q => q.rideId === id), on = all.map(callButton).filter(Boolean), off = all.filter(q => !callButton(q)).map(q => esc(other(q)[1]));
  const live = liveLink(rideBy(id));
  return `${on.length || live ? `<div class="actions">${on.join('')}${live}</div>` : ''}${off.length ? `<p class="soft">To call, ${off.join(', ')} must first share a number.</p>` : ''}${all.length === 1 ? shareToggle(all[0]) : ''}`;
}

function livePage(id) {
  if (!inTrip(id)) return closed('It is for the driver and accepted riders, and closes 1 hour after the expected arrival.').replace('This chat is closed', 'This trip is closed');
  return `${toTrips}<h1>Live trip</h1><div class="livecols" id="live-trip" data-id="${id}"><div id="trip">${tripPanel(id)}</div>
    <div class="panel mapbox"><div id="map"></div><p class="soft" id="mapnote"></p></div></div>`;
}
function tripPanel(id) {
  const r = rideBy(id), soon = !tripOn(r) ? `<p>Tracking opens at ${fmtTime(new Date(+start(r) - HOUR))} on ${fmtDay(start(r))}, 1 hour before the ride.</p>` : '';
  return r.driver === user.uid ? driverTrip(r, soon) : riderTrip(r, soon);
}
function driverTrip(r, soon) {
  const riders = incoming.filter(q => q.rideId === r.id && q.status === 'accepted').sort((a, b) => at(r, legOf(a, r)[0]) - at(r, legOf(b, r)[0])), on = track.id === r.id;
  return `<div class="panel"><p class="when">${ends(r)[0]} to ${ends(r)[1]}, ${gone(r) || start(r) < new Date() ? 'left' : 'leaving'} ${fmtTime(start(r))}</p>${soon || `
      <div class="actions">${riders.some(q => !q.step) ? `<button type="button" class="btn" data-act="setOff" data-id="${r.id}">I'm on the way</button>` : ''}
      ${on ? '<button type="button" class="btn danger" data-act="untrack">Stop sharing location</button>' : `<button type="button" class="btn plain" data-act="track" data-id="${r.id}">${icon('pin')}Share my location</button>`}</div>
      <p class="soft">${on ? 'Your riders can see where you are. Keep this page open and the screen on, or it stops updating.' : 'Off now. If you turn it on, only your accepted riders see where you are, and it ends with the ride.'} Don't use your phone while driving. Stop first.</p>`}
      <div class="actions">${chatLink('chat/' + r.id, 'Open chat', 'plain')}${driverRoute(r)}</div></div>
    ${riders.map(q => {
      const [a, b] = legOf(q, r), name = esc(q.riderName);
      return `<div class="panel"><div class="sign-row">${person(q.rider, q.riderName)}${stepTag(q)}</div><p>${spot(r, a)} to ${spot(r, b)}, ₹${fare(r, q.stop, q.drop)}</p>${['riding', 'done'].includes(q.step) ? '' : askedCome(q, r)}
        ${q.step === 'done' ? '<p>Dropped off. You can rate them in My rides after the expected arrival.</p>' + greenLine(q) : `<p class="soft">${q.step === 'riding' ? etaText(r, b, at(r, b), 'Reaching') : q.step === 'here' ? 'You told them you have arrived.' : etaText(r, a, at(r, a), 'At pickup', pinOf(q))}</p>`}
        ${soon || q.step === 'done' ? '' : q.step === 'riding' ? `<button type="button" class="btn" data-act="step" data-id="${q.id}" data-to="done">Dropped off</button>`
        : `${q.step === 'here' ? '' : `<button type="button" class="btn plain" data-act="step" data-id="${q.id}" data-to="here">I've arrived at pickup</button>`}
          <form data-form="otp" data-id="${q.id}" novalidate><div class="field"><label for="otp-${q.id}">${name}'s 4-digit code</label><div class="say"><input id="otp-${q.id}" name="otp" type="text" inputmode="numeric" maxlength="4" autocomplete="off"><button class="btn">Start ride</button></div></div>${error}</form>`}
        <div class="actions">${callButton(q)}</div></div>`;
    }).join('')}${soon ? '' : refill(r)}`;
}
function riderTrip(r, soon) {
  const q = accepted().find(x => x.rideId === r.id && x.rider === user.uid), [a, b] = legOf(q, r), name = esc(r.driverName), upi = feed.get('driver/' + q.id)?.upi, code = feed.get('code/' + q.id)?.code;
  const seen = feed.get('live/' + r.id), old = seen?.lat != null && !spotOf(r);
  const head = { coming: [`${name} is on the way`, etaText(r, a, at(r, a), 'At your pickup', pinOf(q))], here: [`${name} has arrived`, `Meet at ${q.come ? 'your pin' : spot(r, a)}. Check the vehicle and the person before you get in.`],
    riding: [`On the way to ${spot(r, b)}`, etaText(r, b, at(r, b), 'Reaching')], done: [`You have reached ${spot(r, b)}`, `Pay ₹${fare(r, q.stop, q.drop)} straight to ${name}${upi ? '' : ', in cash or as you agreed'}.`] }[q.step]
    || ['Your seat is confirmed', etaText(r, a, at(r, a), 'Pickup', pinOf(q)) + (q.come ? ` ${name} can see your exact pin.` : '')];
  if (isNear(q)) head[0] = `${name} is near your pickup`;
  const order = ['', ...Object.keys(STEPS)], now = order.indexOf(q.step || '');
  return `<div class="panel" ><h2>${head[0]}</h2><p>${head[1]}</p>${payBox(q, r)}${soon}
      ${['riding', 'done'].includes(q.step) ? '' : `<div class="otp"><span>Your pickup code</span><strong>${code ? esc(code) : '····'}</strong><span class="soft">Tell ${name} this only when you are at the right vehicle.</span></div>`}
      <ol class="progress">${['Accepted', ...Object.values(STEPS)].map((s, i) => `<li class="${i <= now ? 'on' : ''}" ${i === now ? 'aria-current="step"' : ''}>${s}</li>`).join('')}</ol>
      ${q.step === 'done' || soon ? '' : `<p class="soft">${spotOf(r) ? `${name} is sharing a live location. Times are estimates without traffic.${q.step === 'riding' || q.step === 'here' ? '' : ' Keep this site open with the screen on, and it will alert you when they are about 500 metres away.'}` : old ? `Last location was ${Math.round((Date.now() - seenAt(seen)) / 6e4)} min ago. ${name}'s page may be closed.` : `${name} isn't sharing a location now.`}</p>`}</div>
    <div class="panel">${person(r.driver, r.driverName)}<p>${icon(r.vehicle)} ${kind(r)}, ${esc(r.model)}</p><p>${spot(r, a)} to ${spot(r, b)}, ₹${fare(r, q.stop, q.drop)}</p>
      <div class="actions">${callButton(q)}${chatLink('chat/' + r.id, 'Open chat', 'plain')}${['riding', 'done'].includes(q.step) ? '' : mapsLink([pinOf(q) ? [pinOf(q).lat, pinOf(q).lng] : spotAt(r, a)], 'Pickup in Google Maps')}</div>${callButton(q) ? '' : `<p class="soft">To call, ${name} must first share a number.</p>`}${shareToggle(q)}${safeLinks(q, r)}</div>`;
}
// Redraws the text without losing a half-typed code.
function drawTrip() {
  const box = $('#trip'); if (!box) return;
  const html = tripPanel($('#live-trip').dataset.id);
  if (box.drawn !== html) {
    const typed = [...box.querySelectorAll('input')].map(i => [i.id, i.value]), focus = document.activeElement?.id;
    box.innerHTML = box.drawn = html;
    typed.forEach(([id, v]) => { const i = document.getElementById(id); if (i) i.value = v; });
    if (focus && document.activeElement?.id !== focus) document.getElementById(focus)?.focus({ preventScroll: true });
  }
  drawMap();
}

// The live trip map, loaded only when someone opens a live trip. Google if config.js has a key, else Leaflet
// with OpenStreetMap pictures. Both draw the same thing, and Leaflet takes over if Google refuses the key.
let map = null, noGoogle = false;
const libs = {};
const script = src => libs[src] ??= new Promise((ok, fail) => document.head.append(Object.assign(document.createElement('script'), { src, onload: ok, onerror: () => { delete libs[src]; fail(Error('map')); } })));
const testGoogle = LOCAL && new URLSearchParams(location.search).has('gmaps'); // tries Google's watermarked test map on this laptop
const useGoogle = () => (GOOGLE_MAPS_KEY || testGoogle) && !noGoogle;
window.gm_authFailure = () => { noGoogle = true; map?.close(); map = null; drawMap(); };

// Each maker returns { move(spot or null), close() }. points: { at, name, key, left }
async function leaflet() {
  if (!$('#leafcss')) document.head.append(Object.assign(document.createElement('link'), { id: 'leafcss', rel: 'stylesheet', href: 'vendor/leaflet.css' }));
  await script('vendor/leaflet.js');
  return window.L;
}
function newMap(L, box) {
  const m = L.map(box, { scrollWheelZoom: false, zoomSnap: .5 });
  m.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(m);
  return m;
}
async function leafletMap(box, r, points, line) {
  const L = await leaflet(), m = newMap(L, box); let car = null;
  if (line) L.polyline(line, { color: '#15171a', weight: 5, opacity: .8 }).addTo(m);
  for (const p of points) L.circleMarker(p.at, { radius: p.key ? 9 : 5, color: '#15171a', weight: 3, fillColor: p.key ? '#f8c81c' : '#fff', fillOpacity: 1 }).addTo(m)
    .bindTooltip(p.name, { permanent: p.key, direction: p.left ? 'left' : 'right', offset: [p.left ? -8 : 8, 0] });
  m.fitBounds(points.filter(p => p.key).map(p => p.at), { maxZoom: 15, paddingTopLeft: [110, 30], paddingBottomRight: [130, 30] });
  return { close: () => m.remove(), move(s) {
    if (!s) { car?.remove(); car = null; return; }
    if (car) car.setLatLng(s); else car = L.marker(s, { icon: L.divIcon({ className: 'carpin', html: icon(r.vehicle), iconSize: [40, 40] }), alt: 'Driver', keyboard: false }).addTo(m);
    if (!m.getBounds().contains(s)) m.fitBounds(m.getBounds().extend(s));
  } };
}
async function googleMap(box, r, points, line) {
  libs.google ??= new Promise((ok, fail) => { window.googleReady = ok; script(`https://maps.googleapis.com/maps/api/js?v=weekly&libraries=marker&loading=async&callback=googleReady${GOOGLE_MAPS_KEY ? '&key=' + GOOGLE_MAPS_KEY : ''}`).catch(fail); setTimeout(() => fail(Error('Google map took too long')), 12e3); });
  await libs.google;
  const { Map, Polyline, TrafficLayer, InfoWindow } = await google.maps.importLibrary('maps'), { Marker } = await google.maps.importLibrary('marker'), { LatLngBounds, SymbolPath } = await google.maps.importLibrary('core');
  const ll = ([lat, lng]) => ({ lat, lng }), m = new Map(box, { center: ll(points[0].at), zoom: 12, streetViewControl: false, mapTypeControl: false, gestureHandling: 'cooperative' }), view = new LatLngBounds();
  let car = null;
  new TrafficLayer().setMap(m);
  if (line) new Polyline({ path: line.map(ll), strokeColor: '#15171a', strokeWeight: 5, strokeOpacity: .8, map: m });
  for (const p of points) {
    const mark = new Marker({ map: m, position: ll(p.at), title: p.name, icon: { path: SymbolPath.CIRCLE, scale: p.key ? 9 : 5, strokeColor: '#15171a', strokeWeight: 3, fillColor: p.key ? '#f8c81c' : '#fff', fillOpacity: 1 } });
    if (p.key) { view.extend(ll(p.at)); const w = new InfoWindow({ content: Object.assign(document.createElement('span'), { textContent: p.name }) }); mark.addListener('click', () => w.open({ map: m, anchor: mark })); }
  }
  m.fitBounds(view, 50);
  return { close() {}, move(s) {
    if (!s) { car?.setMap(null); car = null; return; }
    if (car) car.setPosition(ll(s)); else car = new Marker({ map: m, position: ll(s), title: 'Driver', zIndex: 9, icon: { path: SymbolPath.FORWARD_CLOSED_ARROW, scale: 7, strokeColor: '#12201a', strokeWeight: 2, fillColor: '#f8c81c', fillOpacity: 1 } });
    if (m.getBounds() && !m.getBounds().contains(ll(s))) m.fitBounds(m.getBounds().extend(ll(s)));
  } };
}
async function drawMap() {
  const box = $('#map'); if (!box) return;
  const id = $('#live-trip').dataset.id, r = rideBy(id); if (!r || !inTrip(id)) return;
  const pins = accepted().filter(q => q.rideId === id && pinOf(q) && !['riding', 'done'].includes(q.step)), key = pins.map(q => q.id).join();
  if (map?.box !== box || map.key !== key) {
    if (box.busy) return;
    box.busy = true; map?.close(); map = null;
    const legs = accepted().filter(q => q.rideId === id).map(q => legOf(q, r)), ups = new Set(legs.map(l => l[0])), downs = new Set(legs.map(l => l[1]));
    const all = isCity(r) ? [...new Set([r.from, ...ups, ...downs, r.to])] : STOPS.map((_, i) => i);
    const points = all.map((i, n) => { const key = ups.has(i) || downs.has(i); return { at: spotAt(r, i), name: `${ups.has(i) ? 'Pickup: ' : downs.has(i) ? 'Drop: ' : ''}${spot(r, i)}`, key, left: key && (isCity(r) ? n % 2 === 1 : i % 2 === 1 && i < LAST) }; }); // neighbours take opposite sides, so names don't cover each other
    for (const q of pins) points.push({ at: [pinOf(q).lat, pinOf(q).lng], name: q.rider === user.uid ? 'Your pin' : `${q.riderName}'s pin`, key: true, left: false });
    try {
      const args = [box, r, points, isCity(r) ? null : ROAD];
      const made = useGoogle() ? await googleMap(...args).catch(e => { console.error(e); noGoogle = true; box.replaceChildren(); return leafletMap(...args); }) : await leafletMap(...args);
      if (!box.isConnected) { made.close(); return; }
      map = Object.assign(made, { box, key });
    } catch (e) { console.error(e); $('#mapnote').textContent = 'The map could not load. Everything else still works.'; return; }
    finally { box.busy = false; }
  }
  const s = spotOf(r);
  map.move(s && [s.lat, s.lng]);
  $('#mapnote').textContent = s ? `${r.driver === user.uid ? 'You' : r.driverName}, updated ${fmtTime(new Date(seenAt(s)))}.` : 'The driver shows here when they share their location.';
}

// The map above Now, Find and Offer. It sits outside the page, so redrawing the page never reloads it.
const pick = { map: null, layer: null, key: '', ends: '' };
async function drawPick(quiet) {
  const box = $('#pick'), on = ['now', 'find', 'post'].includes(drawn), city = area === 'city';
  box.hidden = !on; if (!on) return;
  const drive = drawn === 'post' || (drawn === 'now' && N.mode === 'drive'), names = { from: drive ? 'Start' : 'Pickup', to: drive ? 'End' : 'Drop' };
  const busy = drawn === 'now' && (drive ? myNow() : onTrip() || myWant()); // an active post can't be changed from the map
  const swipe = city && folded() && (drawn === 'find' || drawn === 'now' && nowSwipes()), card = swipe ? cardInView() : null, ride = card?.dataset.ride && rideBy(card.dataset.ride);
  if (ride) look.id = ride.id;
  box.classList.toggle('tall', swipe || city && drive && C.from != null && C.to != null);
  $('#pickbar').hidden = !city || !!busy || swipe;
  for (const k of ['from', 'to']) { $('#p-' + k).textContent = names[k]; $('#p-' + k).setAttribute('aria-pressed', side === k); }
  try { await (pick.loading ??= leaflet().then(L => {
    const m = newMap(L, $('#pickmap')).setView([17.41, 78.46], 11); pick.map = m; pick.layer = L.layerGroup().addTo(m);
    m.on('click', e => { if (area === 'city' && !$('#pickbar').hidden) dropPin(side, [e.latlng.lat, e.latlng.lng]); });
    new ResizeObserver(() => m.invalidateSize()).observe($('#pickmap'));
  })); } catch (e) { console.error(e); pick.loading = null; $('#pickmap').textContent = 'The map could not load. You can still type a place.'; return; }
  if (!['now', 'find', 'post'].includes(drawn) || (area === 'city') !== city) return;
  const L = window.L, m = pick.map, x = city ? C : drawn === 'now' ? N.road : drawn === 'find' ? (F.dir === 'out' ? { from: F.stop, to: LAST } : { from: LAST, to: F.stop }) : { from: 0, to: LAST };
  const mine = city && drive && busy; // a live ride is drawn as it was posted
  // meet: the listed place that stands for a pin. A driver's own place has none when riders will see it, because the ride then starts or ends right there.
  const spots = {}; for (const k of ['from', 'to']) if (x[k] != null) spots[k] = mine ? { at: spotAt(mine, mine[k]) } : { at: city && P[k] ? P[k].at : spotAt(city ? { area: 'city' } : {}, x[k]), meet: city && P[k] && !(drive && nameOf(k)) && spotAt({ area: 'city' }, x[k]) };
  const mid = k => spots[k].meet || (drive && city && P[k] && !mine ? about(spots[k].at) : spots[k].at), road = city && drive && spots.from && spots.to && streets([mid('from'), mid('to')]);
  // On Now: how many people start from each place. Their chosen place, never a phone's position.
  const crowd = new Map();
  if (drawn === 'now') for (const o of drive ? wanted.filter(w => isCity(w) === city && fresh(w) && w.id !== user.uid && !isBlocked(w.id)) : rides.filter(r => isNow(r) && isCity(r) === city && soon(r) && !gone(r) && !isBlocked(r.driver) && r.driver !== user.uid)) crowd.set(o.from, (crowd.get(o.from) || 0) + 1);
  const trip = ride && { a: +card.dataset.a, b: +card.dataset.b }; if (trip) trip.line = streets([ride.from, trip.a, trip.b, ride.to].map(i => spotAt(ride, i)));
  const key = JSON.stringify([city, drawn, drive, !!busy, spots, [...crowd], !!ride && [ride.id, trip.a, trip.b, !!trip.line, look.zoom, !!P.come], swipe, !!road]); if (key === pick.key && !(quiet === true)) return;
  pick.key = key; pick.layer.clearLayers(); $('#picknote').hidden = true; m.invalidateSize({ animate: false }); // it may have been hidden until now
  const add = o => o.addTo(pick.layer), line = (a, dash) => add(L.polyline(a, { color: '#15171a', weight: dash ? 3 : 4, opacity: .8, dashArray: dash ? '2 7' : null, interactive: false }));
  if (!city) { line(ROAD); STOP_AT.forEach((p, i) => add(L.circleMarker(p, { radius: 5, color: '#15171a', weight: 3, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(STOPS[i].name))); }
  if (!ride) for (const [i, n] of crowd) { const p = spotAt({ area: city && 'city' }, i), what = drive ? n === 1 ? 'rider waits' : 'riders wait' : n === 1 ? 'driver starts' : 'drivers start'; add(L.marker(p, { icon: L.divIcon({ className: 'carpin', html: icon(drive ? 'person' : 'car') + (n > 1 ? `<b>${n}</b>` : ''), iconSize: [36, 36] }), alt: `${n} ${what} at ${spot({ area: city && 'city' }, i)}` }).bindTooltip(`${n} ${what} at ${spot({ area: city && 'city' }, i)}`)); }
  if (ride) { drawMatch(L, m, add, ride, trip); return; }
  const marks = [];
  if (city && spots.from && spots.to) line(road || [mid('from'), mid('to')]);
  for (const k of ['from', 'to']) if (spots[k]) {
    const { at: p, meet } = spots[k];
    if (meet) { line([p, meet], true); add(L.circleMarker(meet, { radius: 7, color: '#15171a', weight: 3, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(PLACES[x[k]][0], { direction: 'bottom' })); }
    const mark = add(L.marker(p, { draggable: city && !busy && !swipe, zIndexOffset: 500, alt: names[k], keyboard: false, icon: L.divIcon({ className: `pinmark ${k}`, html: `<span>${names[k]}</span><i></i><b></b>`, iconSize: [90, 54], iconAnchor: [45, 47] }) }));
    marks.push(mark); mark.on('dragend', () => { const t = mark.getLatLng(); side = k; dropPin(k, [t.lat, t.lng]); });
  }
  const all = Object.values(spots).flatMap(s => s.meet ? [s.at, s.meet] : [s.at]), ends = JSON.stringify([city, all]);
  // A tap on the map leaves it where it is, unless one of the pins would be out of sight behind the buttons or the page.
  const top = $('#pickbar').hidden ? 118 : 178, size = m.getSize(), hidden = all.some(p => { const s = m.latLngToContainerPoint(p); return s.x < 30 || s.x > size.x - 30 || s.y < top - 10 || s.y > size.y - 30; });
  if (ends !== pick.ends && (!quiet || all.length > 1 && hidden)) { if (all.length > 1) m.fitBounds(all, { paddingTopLeft: [50, top], paddingBottomRight: [50, 42], maxZoom: 15, animate: false }); else if (all.length) m.setView(all[0], 15, { animate: false }); else m.setView([17.41, 78.46], 11, { animate: false }); }
  pick.ends = ends;
  // Two pins close together: the lower label goes beside its pin, so it does not cover the upper pin.
  const [hi, lo] = marks.map(k => ({ el: k.getElement(), ...m.latLngToContainerPoint(k.getLatLng()) })).sort((a, b) => a.y - b.y);
  if (lo && lo.y - hi.y < 62 && Math.abs(lo.x - hi.x) < 80) lo.el.classList.add('beside', lo.x < hi.x ? 'left' : 'right');
}

// One ride against this rider's own trip: the driver's road, where to get on and off, and the walk at each end.
function drawMatch(L, m, add, r, { a, b, line }) {
  const way = line || [r.from, a, b, r.to].map(i => spotAt(r, i)), ends = [];
  add(L.polyline(way, { color: '#fff', weight: 9, opacity: .9, interactive: false }));
  add(L.polyline(way, { color: '#15171a', weight: line ? 5 : 3, opacity: line ? .9 : .45, interactive: false }));
  const label = (p, cls, html, side) => add(L.marker(p, { interactive: false, keyboard: false, zIndexOffset: cls.includes('meet') ? 600 : 400, icon: L.divIcon({ className: `tag-at ${cls} ${side}`, html, iconSize: [0, 0] }) }));
  const spots = { from: spotAt(r, a), to: spotAt(r, b) }, above = spots.from[0] >= spots.to[0]; // the northern label goes up, the southern one down, so they never cover each other
  for (const k of ['from', 'to']) {
    const me = myEnd(k), meet = comes(k) ? me : spots[k], km = gap(me, meet), side = (k === 'from') === above ? 'up' : 'down', far = km * 1.3 >= .1;
    if (far) { add(L.polyline([me, meet], { color: '#15171a', weight: 4, opacity: .75, dashArray: '2 9', interactive: false })); label(me, 'mine ' + k, `<i></i><span>${k === 'from' ? 'Your start' : 'Your end'}</span>`, (me[0] >= meet[0]) ? 'up' : 'down'); }
    label(meet, 'meet ' + k, `<i></i><span>${k === 'from' ? 'Pickup' : 'Drop'}<small>${comes(k) ? 'at your pin' : far ? metres(km) : 'no walk'}</small></span>`, far && Math.abs(me[0] - meet[0]) > 1e-4 ? me[0] >= meet[0] ? 'down' : 'up' : side);
    if (!look.zoom || look.zoom === k) ends.push(me, meet);
  }
  $('#picknote').hidden = !!line || routes.get('') !== undefined;
  const view = r.id + look.zoom + ends; if (view === pick.ends) return;
  pick.ends = view; m.fitBounds(ends, { paddingTopLeft: [64, 110], paddingBottomRight: [64, 68], maxZoom: look.zoom ? 17 : 15, animate: false }); // Leaflet drops a move that comes while another is still animating
}

// Sharing a position: only after the driver taps the button, only while this page stays open.
const track = { id: null, last: null, sent: 0 };
const shareKey = () => 'sharing:' + user.uid;
const spotRef = id => ref('rides', id, 'live', 'driver');
const askSpot = o => new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: true, timeout: 15000, ...o }));
async function sendSpot(p) {
  if (!track.id) return;
  const s = { lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) }, wait = Date.now() - track.sent;
  if (track.last && wait < 1e4) return;
  if (track.last && wait < 4e4 && gap([track.last.lat, track.last.lng], [s.lat, s.lng]) < .025) return;
  track.last = { ...s, at: Date.now() }; track.sent = Date.now();
  await D.setDoc(spotRef(track.id), { ...s, at: now() });
  if (drawn === 'live') drawTrip();
}
const keepAwake = async () => { try { track.lock = await navigator.wakeLock?.request('screen'); } catch { /* not allowed on this phone; sharing still works */ } };
async function stopTrack() {
  if (!track.id) return;
  const id = track.id;
  navigator.geolocation.clearWatch(track.watch); track.lock?.release?.().catch(() => {});
  Object.assign(track, { id: null, last: null, sent: 0, lock: null });
  await D.deleteDoc(spotRef(id)); localStorage.removeItem(shareKey());
}
// Ends sharing by itself when the ride is over, cancelled, or everyone is dropped off.
function tidyTrack() {
  if (!track.id) return;
  const mine = incoming.filter(q => q.rideId === track.id && q.status === 'accepted');
  if (!tripOn(rideBy(track.id)) || !mine.length || mine.every(q => q.step === 'done')) stopTrack().catch(console.error);
}
setInterval(() => { if (track.id && Date.now() - track.sent > 4e4) askSpot({ maximumAge: 2e4 }).then(sendSpot).catch(() => {}); }, 2e4);

// Messages inside the open page when something changes.
function news(x) {
  if (asked.loaded) for (const q of x) {
    const old = asked.find(o => o.id === q.id), name = q.driverName; if (!old) continue;
    if (old.status === 'pending' && q.status === 'accepted') tell(`${name} accepted. You have a seat.`);
    else if (q.step && q.step !== old.step) tell({ coming: `${name} is on the way`, here: `${name} has arrived at your pickup`, riding: 'Your ride has started', done: 'You have reached. Remember to pay your share.' }[q.step]);
  }
  x.loaded = true;
}
function newsForDriver(x) {
  if (incoming.loaded) for (const q of x) if (q.status === 'pending' && incoming.find(o => o.id === q.id)?.status !== 'pending') tell(`${q.riderName} asks for a seat`);
  x.loaded = true;
}
const tell = msg => { toast(msg); navigator.vibrate?.(200); };

// "The driver is near": once per seat, while the rider has this site open and the driver shares a live location.
const NEAR_KM = .5;
function isNear(q) {
  const r = rideBy(q.rideId), s = r && spotOf(r), pin = pinOf(q);
  if (!s || q.rider !== user.uid || ['here', 'riding', 'done'].includes(q.step) || (q.come && !feed.has('pin/' + q.id))) return false;
  return gap([s.lat, s.lng], pin ? [pin.lat, pin.lng] : spotAt(r, legOf(q, r)[0])) <= NEAR_KM;
}
let missed = ''; // an alert that came while another tab or app was in front
function nearAlert() {
  for (const q of accepted()) {
    const key = 'near:' + q.id; if (localStorage.getItem(key) || !isNear(q)) continue;
    localStorage.setItem(key, 1);
    const msg = `${q.driverName} is near, about ${NEAR_KM * 1000} metres or less from your pickup`;
    toast(msg, 12e3); navigator.vibrate?.([300, 150, 300, 150, 300]); chime();
    if (document.hidden) missed = msg;
  }
}
// Browsers allow sound only after a tap on the page, so the first tap gets it ready.
let audio = null;
addEventListener('pointerup', () => { try { audio ??= new AudioContext(); if (audio.state !== 'running') audio.resume().catch(() => {}); } catch { /* no sound on this browser */ } });
function chime() {
  if (!audio) return;
  audio.resume().then(() => [0, .22, .44, 1, 1.22, 1.44].forEach((t, i) => {
    const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + t;
    o.frequency.value = [660, 880, 1100][i % 3]; g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(.5, at + .02); g.gain.exponentialRampToValueAtTime(.0001, at + .2);
    o.connect(g).connect(audio.destination); o.start(at); o.stop(at + .22);
  })).catch(() => {});
}

const nextWeek = r => new Date(+start(r) + 7 * 24 * HOUR);
const shareRide = r => `<button type="button" class="btn plain" data-act="shareRide" data-id="${r.id}">${icon('share')}Share ride</button>`;
const canRepeat = r => (!isNow(r) || isCity(r)) && nextWeek(r) > new Date() && +nextWeek(r) < Date.now() + 9 * 24 * HOUR && !myRides.some(x => x.status === 'open' && +start(x) === +nextWeek(r));
// Where a seat or a ride belongs on My rides. Anything still ahead stays on Upcoming, even a cancelled seat, so nobody misses the news.
function tabOf(q) {
  const s = statusOf(q);
  if (s === 'accepted') return q.step === 'done' || !chatOn(rideBy(q.rideId)) ? 'done' : 'soon';
  return ['pending', 'invited'].includes(s) ? gone(q) ? 'off' : 'soon' : start(q) > new Date() ? 'soon' : 'off';
}
function tabOfRide(r) {
  if (r.status !== 'open') return 'off';
  if (!joined(r)) return gone(r) ? 'off' : 'soon';
  const riders = incoming.filter(q => q.rideId === r.id && q.status === 'accepted');
  return !chatOn(r) || (gone(r) && riders.length && riders.every(q => q.step === 'done')) ? 'done' : 'soon';
}
function offeredPanel(r) {
  const off = r.status !== 'open', reqs = off ? [] : incoming.filter(q => q.rideId === r.id && (q.status === 'accepted' || (['pending', 'invited'].includes(q.status) && !gone(r)))), [a, b] = ends(r);
  const edit = canEdit(r), chat = !off && joined(r) && chatOn(r), editLink = cls => `<a class="${cls}" href="#/edit/${r.id}">Edit</a>`;
  const items = (edit && chat ? editLink('linkish') : '') + (off || gone(r) ? '' : `<button type="button" class="linkish" data-act="shareRide" data-id="${r.id}">${icon('share')}Share this ride</button><button type="button" class="linkish" data-act="wayBack" data-id="${r.id}">${icon('swap')}Offer the way back</button>`) + (canRepeat(r) ? `<button type="button" class="linkish" data-act="repeat" data-id="${r.id}">${icon('repeat')}Offer again on ${fmtDay(nextWeek(r))}</button>` : '') + (off || gone(r) ? '' : redItem('cancelRide', r.id, 'Cancel ride'));
  return `<section class="mine trip">${tripHead(r.id, fmtTime(start(r)), off ? statusTag('ridecancelled') : '<span class="tag">You drive</span>', r.vehicle, `${kind(r)}, ${r.taken} of ${r.seats} seats taken`, a, b)}
    ${!off && !gone(r) && r.taken >= r.seats && freeText(r) ? `<p class="soft">${icon('person')} Another rider can join from ${freeText(r)}.</p>` : ''}
    ${foot(isNow(r) && !isCity(r) ? '' : `₹${r.cost} per seat`, chat ? tripButtons(r, chat, '') : edit ? editLink('btn plain') : '', more('More about this ride', items))}
    ${off ? '' : reqs.map(q => riderPanel(q, r)).join('') || `<p class="soft">${gone(r) ? 'Nobody joined.' : 'No requests yet. Send it to your office or apartment group so people going your way see it.'}</p>${gone(r) ? '' : `<div class="actions">${shareRide(r)}</div>`}`}${!off && !gone(r) && joined(r) ? calendar(`Drive to ${b}`, start(r), arrives(r), a, `${r.taken} of ${r.seats} seats taken.`) : ''}</section>`;
}
function tripsPage(tab) {
  if (!['done', 'off'].includes(tab)) tab = 'soon';
  const recent = x => start(x) > Date.now() - 14 * 24 * HOUR, when = x => +start(x);
  const list = [...asked.filter(q => recent(q) && tabOf(q) === tab), ...myRides.filter(r => recent(r) && tabOfRide(r) === tab)].sort((a, b) => tab === 'soon' ? when(a) - when(b) : when(b) - when(a));
  const days = Map.groupBy ? Map.groupBy(list, x => dayKey(start(x))) : list.reduce((m, x) => m.set(dayKey(start(x)), [...(m.get(dayKey(start(x))) || []), x]), new Map());
  const rate = tab === 'soon' ? accepted().filter(q => tabOf(q) === 'done' && rateBox(q).startsWith('<form')) : [];
  const none = { soon: ['No rides coming up', 'Ask for a seat or offer one, and it shows here.'], done: ['No completed rides yet', 'Rides from the last 14 days show here after they end.'], off: ['Nothing here', 'Cancelled, declined and unanswered rides from the last 14 days show here.'] }[tab];
  return `${tab === 'off' ? '<a class="back" href="#/trips">Back to My rides</a><h1>Rides that didn\'t happen</h1>' : `<h1>My rides</h1><nav class="seg" aria-label="My rides">${[['', 'soon', 'Upcoming'], ['/done', 'done', 'Completed']].map(([path, k, label]) => `<a href="#/trips${path}" ${k === tab ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`}
  ${rate.length ? `<a class="alert" href="#/trips/done"><b>${icon('star')}</b><span><strong>${rate.length === 1 ? `Rate your ride with ${esc(other(rate[0])[1])}` : `Rate your last ${rate.length} rides`}</strong></span>${icon('next')}</a>` : ''}
  ${[...days.values()].map(x => `<h2 class="day">${dayName(start(x[0]))}</h2>${x.map(y => y.rideId ? askedPanel(y) : offeredPanel(y)).join('')}`).join('') || `<div class="empty"><h2>${none[0]}</h2><p>${none[1]}</p>${tab === 'soon' ? '<a class="btn plain" href="#/find">Find a ride</a>' : ''}</div>`}
  ${tab === 'off' ? '' : '<p class="missed"><a href="#/trips/off">Rides that didn\'t happen</a></p><a class="fab" href="#/post">' + icon('add') + 'Offer a ride</a>'}`;
}
/* ---------- Now ---------- */
const ahead = (r, i) => +at(r, i) > Date.now() - 5 * 6e4; // the driver may still be at that stop; firestore.rules allows the same 5 minutes
const soon = x => +start(x) < Date.now() + 36 * 6e4; // city rides can also be planned for later
const onTrip = () => asked.find(q => q.drop != null && soon(q) && q.status === 'accepted' && q.step !== 'done' && statusOf(q) === 'accepted' && !gone(q));
const myNow = () => myRides.find(r => isNow(r) && soon(r) && r.status === 'open' && !gone(r));
const fresh = w => w.createdAt.toMillis() > Date.now() - HOUR / 2;
const myWant = () => wanted.find(w => w.id === user.uid && fresh(w));
const covers = (r, a, b) => r.from == null || r.to == null || a == null || b == null ? false : isCity(r) ? onCityWay(r, a, b) : r.from < r.to ? r.from <= a && a < b && b <= r.to : r.from >= a && a > b && b >= r.to;
const inMin = d => { const m = Math.round((d - Date.now()) / 6e4); return m < 1 ? 'now' : `in about ${m} min`; };
const allStops = sel => STOPS.map((s, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${s.name}</option>`).join('');
// The form is only redrawn when one of these changes, so live updates never wipe what someone is choosing.
const nowKey = () => [area, N.mode, myNow()?.id, myWant()?.id, onTrip()?.id].join();

function nowPage() {
  const drive = N.mode === 'drive', busy = drive ? myNow() : onTrip() || myWant(), f = N.form();
  const want = !drive && myWant(), swipes = nowSwipes();
  if (want && swipes) { look.open = false; if (isCity(want) && (C.from !== want.from || C.to !== want.to)) { Object.assign(C, { from: want.from, to: want.to }); P.from = P.to = null; } }
  return `<div class="find${swipes && folded() ? ' folded' : ''}${want ? ' asking' : ''}" id="now" data-key="${nowKey()}">${homeTabs('now')}${swipes ? `<div id="tripline">${bothSet() && !want ? foldLine() : ''}</div>` : ''}<div class="search"><div><div><h1 class="sr">${drive ? 'Offer a ride now' : 'Find a ride now'}</h1>
    ${busy ? '' : area === 'city' ? cityPickers(drive ? 'Starting at' : 'Pick me up at', drive ? 'Going to' : 'Drop me at', !drive) : `<div class="fromto"><div class="stop-pick"><label for="n-from">${drive ? 'Starting at' : 'Pick me up at'}</label><select id="n-from">${allStops(N.from)}</select></div>
    <div class="stop-pick"><label for="n-to">${drive ? 'Going to' : 'Drop me at'}</label><select id="n-to">${allStops(N.to)}</select></div>
    <button type="button" class="swap" data-act="nowSwap" aria-label="Swap the two stops">${icon('swap')}</button></div>`}</div></div>
    ${drive ? `<fieldset class="nowdays"><legend>When</legend><div class="choice pick">${offerDays(week(), null, true)}</div></fieldset>` : dayPicker(week(), week().map(dayKey), 'now')}
    ${busy ? '' : drive ? `<form class="panel" data-form="leave" novalidate>
      <fieldset><legend>Leaving</legend><div class="choice four">${[[0, 'Now'], [10, '10 min'], [20, '20 min'], [30, '30 min']].map(([v, l]) => radio('leave', v, l, v === f.leave)).join('')}</div></fieldset>
      <fieldset><legend>Vehicle</legend><div class="choice">${radio('vehicle', 'car', 'Car', f.vehicle === 'car')}${radio('vehicle', 'bike', 'Bike', f.vehicle === 'bike')}</div></fieldset>
      ${field('model', 'Colour and model', 'text', `maxlength="40" placeholder="Grey Swift" value="${esc(f.model)}"`)}
      <div class="field" id="n-seats" ${f.vehicle === 'bike' ? 'hidden' : ''}><label for="seats">Free seats</label><select id="seats" name="seats">${[1, 2, 3, 4, 5, 6].map(n => `<option ${n === f.seats ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <label class="check" id="n-helmet" ${f.vehicle === 'bike' ? '' : 'hidden'}><input type="checkbox" name="helmet" ${f.helmet ? 'checked' : ''}> <span>I carry a spare helmet</span></label>
      <p class="soft" id="n-cost">${nowCost()}</p>
      ${error}<button class="btn wide">I'm leaving</button><p class="soft">Only for a trip you are already making. Don't use your phone while driving. Stop somewhere safe to answer riders.</p></form>`
    : `<div class="panel"><button type="button" class="btn wide" data-act="want">Tell drivers I need a ride</button><p class="soft">Signed-in members see your name and ${area === 'city' ? 'the closest places in our list' : 'these two stops'} for 30 minutes, never your ${area === 'city' ? 'exact pin or number' : 'number'}. Wait somewhere safe and public.</p></div>`}
    </div><div class="results" id="live">${liveList()}</div></div>`;
}
// The ride this driver would post, for showing costs before they go live.
const offer = () => { const f = N.form(), { from, to } = N; return area === 'city' ? { area, from, to, cost: cityMax(f.vehicle, f.seats, from, to) } : { from, to, cost: maxCost(f.vehicle, f.seats) }; };
function nowCost() {
  const share = N.from === N.to || N.from == null || N.to == null ? 0 : fare(offer(), N.from, N.to);
  return share ? `A rider pays you ₹${share} for this whole trip, less for a shorter part. It is worked out from the distance, so it stays cost sharing.` : area === 'city' ? 'Choose two different places.' : 'Choose two different stops.';
}
// People asking for a ride right now, with a button to offer them a seat.
const waitList = (list, my) => `<ul class="board">${list.map(w => `<li class="ride">${person(w.id, w.riderName)}<span class="right"><span class="cost">₹${fare(my || offer(), w.from, w.to)}</span></span>
        <div class="wide"><p>${spot(w, w.from)} to ${spot(w, w.to)}</p>${askedCome(w, w)}<p class="soft">Asked at ${fmtTime(w.createdAt.toDate())}${my ? `. You reach the pickup ${inMin(at(my, w.from))}` : ''}</p></div>
        ${my ? (seatsLeft(my, w.from, w.to) > 0 ? `<button type="button" class="btn wide" data-act="offerSeat" data-id="${w.id}" data-ride="${my.id}">Offer a seat</button>` : '<p class="soft wide">Your seats are full on that part.</p>') : ''}</li>`).join('')}</ul>`;
// On the live trip: who could take a seat that is free, or about to be, for the rest of the way.
function refill(r) {
  if (!isNow(r) || !soon(r) || gone(r) || r.status !== 'open') return '';
  const reqs = incoming.filter(q => q.rideId === r.id && live(q)), asks = reqs.filter(q => q.status !== 'accepted'), along = Math.max(-1, ...reqs.map(q => q.step === 'done' ? far(r, q.drop) : q.step === 'riding' ? far(r, q.stop) : -1)), here = reqs.find(q => far(r, q.step === 'done' ? q.drop : q.stop) === along);
  const parts = freeParts(r).filter(([, b]) => far(r, b) > along).map(([a, b]) => [far(r, a) < along ? here.step === 'done' ? here.drop : here.stop : a, b]);
  const near = wanted.filter(w => isCity(w) === isCity(r) && fresh(w) && w.id !== user.uid && !isBlocked(w.id) && !reqs.some(q => q.rider === w.id) && covers(r, w.from, w.to) && (along < 0 ? ahead(r, w.from) : far(r, w.from) >= along) && seatsLeft(r, w.from, w.to) > 0);
  if (!asks.length && !parts.length) return '';
  return `${asks.map(q => riderPanel(q, r)).join('')}${parts.length ? `<div class="panel" id="refill"><h2>Fill your free seat</h2><p>Free from ${parts.map(([a, b]) => `${spot(r, a)} to ${spot(r, b)}`).join(', and ')}.</p>
    ${near.length ? waitList(near, r) : '<p class="soft">Nobody is waiting on that part yet. Riders looking there can see you and ask, and they show up here.</p>'}</div>` : ''}`;
}
function liveList() {
  const drive = N.mode === 'drive', now = drive ? myNow() : myWant(), here = now ? isCity(now) : area === 'city'; // an active post decides the section
  const going = rides.filter(r => isNow(r) && isCity(r) === here && soon(r) && !gone(r) && !isBlocked(r.driver) && r.driver !== user.uid), waiting = wanted.filter(w => isCity(w) === here && fresh(w) && w.id !== user.uid && !isBlocked(w.id));
  if (drive) {
    const my = myNow(), way = my || N, reqs = my ? incoming.filter(q => q.rideId === my.id && ['pending', 'accepted', 'invited'].includes(q.status)) : [];
    const near = waiting.filter(w => covers(way, w.from, w.to) && !reqs.some(q => q.rider === w.id) && (!my || ahead(my, w.from)));
    return `${my ? `<section class="mine first"><h2>You are live</h2><p>${ends(my).join(' to ')}, ${start(my) > new Date() ? 'leaving' : 'left'} ${fmtTime(start(my))}. ${my.taken} of ${my.seats} ${my.seats === 1 ? 'seat' : 'seats'} taken.</p><p class="soft">Riders can join until ${fmtTime(closes(my))}. Keep this page open, as there are no phone alerts. Don't use your phone while driving.</p>
        ${joined(my) ? `<div class="actions">${liveLink(my)}${chatLink('chat/' + my.id, 'Open ride chat')}</div>` : ''}${reqs.map(q => riderPanel(q, my)).join('')}
        <div class="actions"><button type="button" class="btn danger" data-act="cancelRide" data-id="${my.id}">Cancel this ride</button></div></section>` : ''}
      <h2>${near.length} ${near.length === 1 ? 'person needs' : 'people need'} a ride on your way</h2>
      ${near.length ? `${waitList(near, my)}${my ? '' : '<p class="soft after">Tap "I\'m leaving" first, then you can offer them a seat.</p>'}`
      : `<div class="empty">${icon('person')}<h3>Nobody is waiting on this way yet</h3><p>${my ? 'Riders who need this trip can see you now and ask for a seat.' : 'Say you are leaving, and riders on your way will see you.'}</p></div>`}${elsewhere(waiting.length - near.length, 'rider is waiting', 'riders are waiting')}`;
  }
  const trip = onTrip(), want = myWant(), from = want?.from ?? N.from, to = want?.to ?? N.to;
  if (trip) return `<h2>Your ride</h2>${askedPanel(trip)}`;
  const { offers } = toAnswer();
  const unset = from === to || from == null || to == null, pinned = here && from === C.from && to === C.to && (P.from || P.to), way = r => pinned ? fit(r) : covers(r, from, to) && ahead(r, from) ? [from, to] : null;
  const list = unset ? [] : going.filter(r => way(r) && !offers.some(q => q.rideId === r.id)).sort((a, b) => at(a, way(a)[0]) - at(b, way(b)[0]));
  return `${want ? `<section class="mine first"><h2>Drivers can see you</h2><p>${spot(want, from)} to ${spot(want, to)}, until ${fmtTime(new Date(want.createdAt.toMillis() + HOUR / 2))}.</p><p class="soft">Keep this page open, as there are no phone alerts.</p><div class="actions"><button type="button" class="btn danger" data-act="unwant">Stop asking</button></div></section>` : ''}
    ${offers.map(askedPanel).join('')}
    <h2>${unset ? here ? 'Choose where from and where to' : 'Choose two different stops' : `${list.length} ${list.length === 1 ? 'driver' : 'drivers'} going your way`}</h2>
    ${list.length ? board(`now,${from},${to}`, list.map(r => {
      const q = asked.find(x => x.rideId === r.id), [from, to] = way(r);
      const cta = q && q.status !== 'cancelled' ? `${statusTag(statusOf(q))}${q.status === 'pending' ? `<button type="button" class="btn danger" data-act="cancel" data-id="${q.id}">Cancel request</button>` : ''}`
        : seatsLeft(r, from, to) > 0 ? `<button type="button" class="btn" data-act="askNow" data-id="${r.id}" data-from="${from}" data-to="${to}">Ask for a seat</button>` : seeRide(r), helmet = r.vehicle === 'bike' ? r.helmet ? ', spare helmet' : ', bring a helmet' : '';
      return here && area === 'city' ? matchCard(r, from, to, cta, `<strong>Pickup ${inMin(at(r, from))}</strong>${helmet}`) : rideCard(r, from, to, cta, helmet, `<br>At ${pinned ? spot(r, from) : 'your stop'} ${inMin(at(r, from))}${here && !unset ? walks(r, from, to) : ''}`);
    })) : unset ? '' : `<div class="empty">${icon('road')}<h3>No driver is going your way right now</h3><p>${want ? 'We will show a driver here as soon as one starts.' : 'Tell drivers you need a ride, and anyone starting in the next 30 minutes will see you.'}</p><a href="#/find">See planned rides</a></div>`}${elsewhere(going.length - list.length - offers.filter(q => isCity(rideBy(q.rideId)) === here).length, 'driver is live', 'drivers are live')}`;
}
const elsewhere = (n, one, many) => n > 0 ? `<p class="soft after">${n} other ${n === 1 ? one : many} ${area === 'city' ? 'in Hyderabad' : 'on this road'}, but not on this way.</p>` : '';
function drawLive() {
  const box = $('#live'); if (!box) return;
  const html = liveList(), badge = N.mode === 'drive' ? $('[name=goNow] + span') : $('.golive'); if (badge) badge.innerHTML = nowLabel(N.mode === 'drive');
  if (box.drawn !== html && !$('details[open]', box)) keepPlace(() => box.innerHTML = box.drawn = html);
  drawPick();
}
// A post that has run out, or that got its ride, is taken down by its owner's app.
function tidyNow() {
  const mine = wanted.find(w => w.id === user?.uid);
  if (mine && !tidyNow.busy && (!fresh(mine) || onTrip())) { tidyNow.busy = true; D.deleteDoc(ref('wanted', user.uid)).catch(console.error).finally(() => tidyNow.busy = false); }
}

// Exact pins are deleted by the rider's app once the ride is over.
const cleared = new Set();
function tidyPins() {
  for (const q of asked) { const r = rideBy(q.rideId); if (q.come && !cleared.has(q.id) && r && !chatOn(r)) { cleared.add(q.id); D.deleteDoc(pinRef(q.id)).catch(console.error); } }
}

function postPage() { return area === 'city' ? cityPost() : roadPost(); }
function roadPost(r) {
  return offerForm('post', 'Share a seat on a trip you are already making.', `<fieldset><legend class="sr">Going to</legend><div class="choice slide">${radio('dir', 'out', 'To Adibatla', (r || N.pre)?.dir !== 'back')}${radio('dir', 'back', 'To LB Nagar', (r || N.pre)?.dir === 'back')}</div></fieldset>
    <div class="line"><label for="p-home" id="l-home">You start at</label><select id="p-home" name="home">${stopOptions(r ? r.home : N.pre?.home ?? profile.stop)}</select></div>`,
    field('further', '<span id="l-further">Going further to</span>', 'text', `maxlength="60" placeholder="Dilsukhnagar, Koti" value="${esc(r?.further)}"`, 'The price covers LB Nagar to Adibatla only. Agree any extra petrol share with your rider before the trip.'), r);
}
function editPage(id) {
  const r = myRides.find(x => x.id === id);
  if (!r || !canEdit(r)) return '<a class="back" href="#/trips">Back to My rides</a><div class="empty"><h1>This ride can\'t be edited</h1>' + (r && joined(r) ? '<p>A rider has joined, and they agreed to it as it is. If something changes, tell them in the chat, or cancel this ride and offer a new one.</p>' : '') + '</div>';
  if (isFree(r)) { if (!isCity(r)) return roadPost(r); Object.assign(C, { from: r.from, to: r.to }); for (const k of ['from', 'to']) P[k] = own(r, r[k]) ? { at: spotAt(r, r[k]), name: r[k + 'Name'] } : null; return cityPost(r); }
  return `<a class="back" href="#/trips">Back to My rides</a><h1>Edit ride</h1><p>${fmtDay(start(r))}, ${fmtTime(start(r))} to ${ends(r)[1]}, ₹${r.cost}</p>
  <form class="panel" data-form="edit" data-id="${id}" novalidate>${field('model', 'Colour and model', 'text', `maxlength="40" value="${esc(r.model)}"`)}
    ${r.vehicle === 'car' ? `<div class="field"><label for="seats">Total seats offered</label><select id="seats" name="seats">${[1, 2, 3, 4, 5, 6].filter(n => n >= r.taken && (n <= 4 || r.cost <= (isCity(r) ? cityMax('car', n, r.from, r.to) : MAX_COST.bigCar))).map(n => `<option ${n === r.seats ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`
      : `<label class="check"><input type="checkbox" name="helmet" ${r.helmet ? 'checked' : ''}> <span>I carry a spare helmet</span></label>`}
    ${r.home === 0 && !isCity(r) ? `${field('further', `${furtherLabel(r.dir)} (optional)`, 'text', `maxlength="60" placeholder="Dilsukhnagar, Koti" value="${esc(r.further)}"`, 'The cost covers LB Nagar to Adibatla only. Agree any extra petrol share with your rider before the trip.')}` : ''}
    ${field('note', 'Note (optional)', 'text', `maxlength="120" value="${esc(r.note)}"`)}
    <p class="soft">Someone has asked for a seat, so the time, places and price stay as they are. That way riders never get a different deal from the one they asked for. To change those, cancel this ride and offer a new one.</p>
    ${error}<button class="btn wide">Save changes</button></form>`;
}
const usesPassword = () => user.providerData.some(p => p.providerId === 'password');
const row = (href, ic, title, value = '') => `<a href="${href}">${icon(ic)}<span>${title}</span>${value ? `<span class="value">${value}</span>` : ''}${icon('next')}</a>`;
// Real steps only: signing up needs the first two, and only drivers need a UPI ID.
function setUp(shared) {
  const steps = [[true], [true], ...(profile.role === 'rider' ? [] : [[!!profile.upi, 'Add a UPI ID so riders can pay you', '#/details', 'Add it']]), [shared, 'Share your first ride', profile.role === 'driver' ? '#/post' : '#/find', profile.role === 'driver' ? 'Offer a ride' : 'Find a ride']], left = steps.filter(x => !x[0]);
  return left.length ? `<div class="panel setup"><h2>Get set up</h2><p class="soft">Next: ${left[0][1]}</p><div class="meter" aria-hidden="true">${steps.sort((a, b) => b[0] - a[0]).map(x => `<i class="${x[0] ? 'on' : ''}"></i>`).join('')}</div>
    <div class="sign-row"><span class="soft">${left.length} ${left.length === 1 ? 'step' : 'steps'} left</span><a class="linkish" href="${left[0][2]}">${left[0][3]}</a></div></div>` : '';
}
const accountPage = () => { const sum = total(greens()); return `<h1>Profile</h1>
  <a class="profile" href="#/details">${avatar(profile.name, true)}<span><strong>${esc(profile.name)}</strong>${rating(user.uid)}<span class="soft">View and edit profile</span></span></a>
  ${setUp(sum.count > 0)}
  <h2 class="group">Your account</h2><div class="menu">${row('#/score', 'star', 'My rating', scores.get(user.uid)?.count >= 3 ? rating(user.uid) : 'After 3 ratings')}${row('#/details', 'rupee', 'UPI ID', profile.upi ? esc(profile.upi) : 'Not added')}${row('#/green', 'leaf', 'Green savings', `<b>${show(sum.co2)} kg CO₂</b>`)}${row('#/privacy', 'shield', 'Privacy and safety')}</div>
  <h2 class="group">Community</h2><div class="menu"><button type="button" data-act="invite">${icon('share')}<span>Invite friends</span><span class="value">Fill empty seats</span>${icon('next')}</button>${installer ? `<button type="button" data-act="install">${icon('down')}<span>Put the app on my home screen</span></button>` : ''}${row('#/help', 'help', 'Help')}${admin ? row('#/stats', 'road', 'Weekly count and reports') : ''}<button type="button" data-act="signout">${icon('out')}<span>Sign out</span></button></div>
  ${blocks.length ? `<section><h2>People you blocked</h2>${blocks.map(b => `<div class="panel sign-row"><span>${esc([...asked, ...incoming].flatMap(q => [[q.driver, q.driverName], [q.rider, q.riderName]]).find(x => x[0] === b.who)?.[1] || 'Member')}</span><button type="button" class="btn plain" data-act="unblock" data-id="${b.id}">Unblock</button></div>`).join('')}</section>` : ''}
  <details class="panel"><summary>Delete my account</summary><form data-form="delete" novalidate>
    <p>This cancels your upcoming rides and seats, then deletes your profile, rides, requests and green savings. It can't be undone.</p>
    ${usesPassword() ? field('delpass', 'Your password', 'password', 'autocomplete="current-password"') : '<p>Google will ask you to confirm it\'s you.</p>'}
    ${error}<button class="btn danger">Delete my account</button></form></details>`; };
// Chrome tells us when the site can be installed; keep that until the member taps the button.
let installer = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; if (drawn === 'account') refresh(); });
addEventListener('appinstalled', () => { installer = null; if (drawn === 'account') refresh(); });
const online = () => { $('#offline').hidden = navigator.onLine; };
addEventListener('online', online); addEventListener('offline', online); online();
const toAccount = '<a class="back" href="#/account">Back to Profile</a>';
// Personal mail services, the same list as in firestore.rules.
const PERSONAL = /^(gmail|googlemail|yahoo|ymail|rocketmail|outlook|hotmail|live|msn|icloud|me|mac|aol|rediffmail|rediff|proton|protonmail|pm|zohomail|gmx|mail|yandex|tutanota|fastmail|hey)[.]/, workDomain = () => { const d = (user.email || '').toLowerCase().split('@')[1] || ''; return PERSONAL.test(d) ? '' : d; };
function workPanel() {
  const d = workDomain(), on = works.get(user.uid);
  return `<div class="panel"><h2>Work email badge</h2>${d ? `<p>${on ? `Members see <strong>${esc(on)}</strong> next to your name.` : `Show <strong>${esc(d)}</strong> next to your name, so people from your office know you are a colleague.`}</p><button type="button" class="btn plain" data-act="badge" data-on="${on ? '' : 1}">${on ? 'Hide my badge' : 'Show my badge'}</button><p class="soft">Only the part after the @ shows, never your full email. It says you opened a link sent to that email, not that we checked your ID.</p>`
    : '<p>You signed in with a personal email. If you join with your office email instead, you can show your company\'s name next to yours, so colleagues trust the ride more.</p>'}</div>`;
}
const detailsPage = () => `${toAccount}<h1>Your details</h1><p class="soft">${esc(user.email)}. Member since ${fmtDay(profile.createdAt?.toDate?.() ?? new Date(), { month: 'long', year: 'numeric' })}.</p>${profileForm(profile, false)}${workPanel()}`;
const scorePage = () => `${toAccount}<h1>My rating</h1><div class="panel score">${rating(user.uid)}${scores.get(user.uid)?.count >= 3 ? '' : '<p class="soft">Your stars show after 3 ratings.</p>'}</div>
  <div class="prose"><h2>How it is worked out</h2><p>After a ride, drivers and riders can rate each other from 1 to 5 stars. Your rating is the average of all of them. You never see who gave which rating, and nor does anyone else in the app.</p>
  <h2>How to keep it high</h2><ul><li>Be at the pickup a few minutes early.</li><li>Use the ride chat if you are late or can't find the place.</li><li>Cancel early if your plan changes, so the seat isn't wasted.</li><li>Settle the cost share before you get down.</li><li>Drivers: drive calmly and keep to the route you posted.</li></ul></div>`;

/* ---------- green savings ---------- */
// Only trips the driver marked as dropped off count, and that needs the rider's pickup code first.
// Worked out on this phone from the member's own trips. The rider and the driver each see the same trip.
function greens() {
  return [...asked, ...incoming].filter(q => q.step === 'done' && statusOf(q) === 'accepted').flatMap(q => {
    const r = rideBy(q.rideId); if (!r) return [];
    const [a, b] = legOf(q, r), way = isCity(r) ? cityKm(a, b) : Math.abs(STOP_KM[a] - STOP_KM[b]);
    const km = Math.max(0, way - (q.come || 0) / 10 * 2); // coming to the rider's pin and back is extra driving
    return [{ id: q.id, km, co2: km * PER_KM[r.vehicle], vehicle: r.vehicle, date: start(q), who: other(q)[1], route: `${spot(r, a)} to ${spot(r, b)}` }];
  }).sort((a, b) => b.date - a.date);
}
const greenLine = q => { const t = q.step === 'done' && greens().find(x => x.id === q.id); return t ? `<p class="saved">${icon('leaf')}<a href="#/green">${show(t.co2)} kg CO₂ saved by sharing</a></p>` : ''; };
function greenPage() {
  const trips = greens(), sum = total(trips), how = `<div class="prose"><h2>How we count</h2><p>Each shared seat counts as one vehicle trip that didn't happen: a car trip if you shared a car, a two-wheeler trip if you shared a bike. A driver with 3 riders saves 3.</p>
    <p>We use ${PER_KM.car} kg of CO₂ per km for a petrol car and ${PER_KM.bike} kg for a two-wheeler, from the <a href="https://indiaghgp.org/transport-emission-factors" target="_blank" rel="noopener">India GHG Program</a>. If the driver came to a pin, that extra distance is taken off.</p>
    <p class="soft">This is an estimate. If the rider would have taken a bus or the metro, the real saving is smaller. The same trip shows for both the driver and the rider, so don't add two members together. It isn't an official carbon credit and has no money value.</p></div>`;
  if (!trips.length) return `${toAccount}<h1>My green savings</h1><div class="empty">${icon('leaf')}<h2>Nothing saved yet</h2><p>Every ride you share keeps a vehicle off the road. Finish one shared trip and your certificate starts here.</p>
    <p class="soft">A trip counts when the driver enters the rider's pickup code and taps Dropped off on the Live trip page.</p><a class="btn" href="#/find">Find a ride</a></div>${how}`;
  return `${toAccount}<h1>My green savings</h1>
  <div class="green big"><strong>${show(sum.co2)} kg <span>CO₂ saved</span></strong><span>Level: ${sum.level}</span><progress max="1" value="${sum.part}" aria-label="Progress to the next level"></progress>${sum.next ? `<span>${show(Math.max(.1, sum.next.left))} kg to ${sum.next.name}</span>` : ''}
    <ul><li><b>${sum.count}</b>${sum.count === 1 ? 'vehicle trip' : 'vehicle trips'} off the road</li><li><b>${show(sum.km)}</b>km shared</li><li><b>${show(sum.litres)}</b>litres of petrol saved</li></ul></div>
  <section><h2>Your certificate</h2><canvas id="cert" width="1200" height="850" role="img" aria-label="Green certificate for ${esc(profile.name)}: about ${show(sum.co2)} kg of CO₂ saved"></canvas>
    <div class="actions"><button type="button" class="btn" data-act="shareCert">${icon('share')}Share</button><button type="button" class="btn plain" data-act="saveCert">Download picture</button></div></section>
  <section><h2>Trips that counted</h2><ul class="counted">${trips.slice(0, 30).map(t => `<li>${icon(t.vehicle)}<span>${esc(t.route)}<span class="soft">${fmtDay(t.date)} with ${esc(t.who)}, ${show(t.km)} km</span></span><b>${show(t.co2)} kg</b></li>`).join('')}</ul>${trips.length > 30 ? `<p class="soft after">And ${trips.length - 30} older trips.</p>` : ''}</section>${how}`;
}
function drawCert() {
  const canvas = $('#cert'); if (!canvas) return;
  const trips = greens(), day = d => fmtDay(d, { day: 'numeric', month: 'long', year: 'numeric' }); if (!trips.length) return;
  drawCertificate(canvas, { name: profile.name, sum: total(trips), from: day(trips.at(-1).date), to: day(trips[0].date), dots: PLACES.map(p => [(p[2] - 78.25) / .45, (17.59 - p[1]) / .405]) }).catch(console.error);
}
const certFile = () => new Promise((ok, no) => $('#cert').toBlob(b => b ? ok(new File([b], 'green-certificate.png', { type: 'image/png' })) : no(Error('No picture')), 'image/png'));
function saveFile(file) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); toast('Certificate downloaded');
}

/* ---------- weekly count, organisers only ---------- */
// Weeks run Monday to Sunday in India time, and a ride counts in the week it runs.
async function loadStats() {
  stats = { loading: true };
  try {
    const today = dayKey(new Date()), DAY = 24 * HOUR, monday = +new Date(`${today}T00:00:00+05:30`) - (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7 * DAY;
    const between = name => D.getDocs(D.query(col(name), D.where('startsAt', '>=', D.Timestamp.fromMillis(monday - 28 * DAY)), D.where('startsAt', '<', D.Timestamp.fromMillis(monday + 7 * DAY)))).then(s => s.docs.map(d => ({ id: d.id, ...d.data() })));
    const [allRides, allReqs, reports] = await Promise.all([between('rides'), between('requests'), D.getDocs(D.query(col('reports'), D.orderBy('createdAt', 'desc'), D.limit(50))).then(s => s.docs.map(d => ({ id: d.id, ...d.data() })))]);
    const names = new Map([...allRides.map(r => [r.driver, r.driverName]), ...allReqs.flatMap(q => [[q.driver, q.driverName], [q.rider, q.riderName]])]);
    stats = { reports, names, weeks: [0, 1, 2, 3, 4].map(n => {
      const from = monday - n * 7 * DAY, inWeek = x => +start(x) >= from && +start(x) < from + 7 * DAY;
      const r = allRides.filter(x => inWeek(x) && x.status === 'open'), q = allReqs.filter(inWeek);
      return { from: new Date(from), offered: r.length, accepted: q.filter(x => x.status === 'accepted').length,
        shared: r.filter(x => gone(x) && (x.taken > 0 || q.some(y => y.rideId === x.id && y.status === 'accepted'))).length, active: new Set([...r.map(x => x.driver), ...q.map(x => x.rider)]).size };
    }) };
  } catch (e) { console.error(e); stats = { failed: true }; }
  if (location.hash.startsWith('#/stats')) render();
}
function statsPage() {
  const back = '<a class="back" href="#/account">Back to Profile</a><h1>Weekly count and reports</h1>';
  if (!admin) return `${back}<div class="empty"><p>Only the organiser can see this page.</p><p class="soft">Your member ID: <code>${esc(user.uid)}</code></p></div>`;
  if (!stats) loadStats();
  if (stats.loading) return `${back}<p class="soft">Counting…</p>`;
  if (stats.failed) return `${back}<div class="empty"><p>Could not load the count.</p><button type="button" class="btn plain" data-act="recount">Try again</button></div>`;
  const d = x => fmtDay(x, { day: 'numeric', month: 'short' });
  return `${back}<div class="panel"><table class="counts"><thead><tr><th scope="col">Week from</th><th scope="col">Rides offered</th><th scope="col">Seats accepted</th><th scope="col">Rides shared</th><th scope="col">Active members</th></tr></thead>
    <tbody>${stats.weeks.map((w, i) => `<tr><th scope="row">${i ? d(w.from) : 'This week'}</th><td>${w.offered}</td><td>${w.accepted}</td><td>${w.shared}</td><td>${w.active}</td></tr>`).join('')}</tbody></table>
    <button type="button" class="btn plain" data-act="recount">Count again</button></div>
  <div class="panel"><h2>Reports</h2>${stats.reports.length ? `<ul class="reports">${stats.reports.map(x => { const who = id => stats.names.get(id) ? esc(stats.names.get(id)) : 'Member'; return `<li><strong>${x.why === 'lost' ? 'Lost or found item' : WHY[x.why] || esc(x.why)}</strong><p>${x.why === 'lost' ? `From ${who(x.by)}, about the ride with ${who(x.who)}` : `${who(x.by)} reported ${who(x.who)}`}, ${fmtDay(x.createdAt.toDate())}</p>${x.note ? `<p>${esc(x.note)}</p>` : ''}<p class="soft">Reported member ID: <code>${esc(x.who)}</code><br>Ride ID: <code>${esc(x.rideId)}</code></p></li>`; }).join('')}</ul><p class="soft">The latest 50. To stop a member from signing in, find their ID in the Firebase console under Authentication and disable the account.</p>` : '<p class="soft">No reports.</p>'}</div>
  <div class="panel"><h2>Trips riders need now</h2><p>Open requests: ${needs.filter(needOn).length}. Drivers see them on Offer a ride.</p></div>
  <div class="prose"><p class="soft">Weeks run Monday to Sunday. Cancelled rides are left out. This week includes rides still to come.</p>
  <p class="soft"><strong>Rides shared</strong> left with at least one accepted rider. The app can't confirm that people actually travelled.</p>
  <p class="soft"><strong>Active members</strong> offered a ride or asked for a seat that week. Deleted accounts drop out of past weeks.</p></div>`;
}
const privacyPage = () => `<div class="prose"><a class="back" href="#/${user ? 'find' : ''}">Back</a><h1>Privacy and safety</h1>
  <p>This is a small trial for people sharing rides in Hyderabad, including the LB Nagar to Adibatla road. It is not a taxi service and is not connected to any employer.</p>
  <h2>What we store</h2><ul><li>Your email, name, mobile number, optional UPI ID and usual stop</li><li>Rides you offer, seats you ask for, and "I need a ride" posts</li><li>Chat messages, ratings, people you block, and reports you send</li></ul>
  <h2>Who can see it</h2><ul><li><strong>All signed-in members:</strong> your name, your average rating and the details of rides you offer, including the stops and time of a live ride. If you pick a building or drop a pin as your start or end of an All Hyderabad ride, they see its name and where it is to about 100 metres, unless you untick it.</li><li><strong>If you tap Tell drivers I need a ride:</strong> every signed-in member can see your name and the two places you chose for 30 minutes, including someone you blocked. They can't offer you a seat or message you. It uses the places you choose, not your phone's location.</li><li><strong>If you tap Ask drivers for this trip:</strong> every signed-in member can see the two places, the days and the time for up to 4 weeks, but not your name or number. You can remove it on Home at any time.</li><li><strong>Work email badge:</strong> off until you turn it on. Members then see the part of your email after the @, never the full address.</li><li><strong>A driver and a rider they accept:</strong> the rider sees the driver's UPI ID. Each sees the other's mobile number only if its owner taps Share my number. The app hides both again two days after the ride, or if the seat is cancelled. Someone may still have saved them.</li><li><strong>Live location:</strong> off until a driver taps Share my location on a ride. Then only that ride's accepted riders see it, until they are dropped off or 1 hour after the expected arrival. We keep only the latest position. It is deleted when sharing stops, or when the driver next opens the app if the page was closed. </li><li><strong>Your pins:</strong> an exact spot you search for, tap on the map or set with Use my location stays on your phone. When you look for a ride, others see only the closest place in our list. When you offer one, they see the name of the place you picked and where it is to about 100 metres, and you can turn that off. If you tick Ask the driver to come to my pin, drivers see roughly how far it is from that place, and only the driver who has accepted you sees the exact spot, until you are dropped off or 4 hours after the start. We delete it when the seat is cancelled, or when you next open the app after the ride.</li><li><strong>Pickup code:</strong> only the rider sees it, until the driver enters it.</li><li><strong>Ride chat:</strong> the driver and every accepted rider on that ride, including messages sent before they joined. It closes 1 hour after the expected arrival.</li><li><strong>Lost item chat:</strong> only that rider and driver, until 2 days after the ride started.</li><li><strong>The organiser:</strong> can see stored data, including chats, to run the trial and look into reports. If you report a lost item, we may call or email you about it.</li></ul>
  <p>Data is stored with Google Firebase, with the database in Mumbai. We don't sell it or use it for ads. The map pictures come from OpenStreetMap, which sees your internet address and the area shown, but not your name or account. Building search and street names come from Photon, a free service by komoot in Germany. It sees your internet address and the words you type in a place box, or the position of a pin you drop, but not your name or account. The road a driver takes comes from OSRM, a free route service. It sees your internet address, the start and end that driver shows to members (or is about to, while filling in the offer), to about 100 metres, and the pickup and drop from our list, but never your own pin or who anyone is. If you tap a Google Maps button, Google Maps opens with the pickup and drop places of that trip. If you tap Add to Google Calendar, Google gets the time, the places and, for riders, the driver's name and vehicle. If you tap Pay by UPI, your own UPI app opens with the driver's UPI ID and the amount. The last 5 places you searched stay on your phone until you sign out.</p>
  <h2>Green savings</h2><p>Your phone works these out from your own finished trips. Other members can't see your total. Your certificate shows your name, so only people you send it to will see it. If someone you travelled with deletes their account, that trip goes away and your total drops.</p>
  <h2>Deleting your data</h2><p>Open Profile, then Delete my account. This removes your login, profile, rides, requests, "I need a ride" post, trips you asked for, badge, messages and block list. Until then, closed chats are hidden from members but stay stored. An old "I need a ride" post stays stored until you next open the app. Ratings you gave others stay, without your name. Reports are kept so the organiser can act on them.</p>
  <h2>Stay safe</h2><ul><li>We check email addresses, not identity, driving licences or insurance. Check these yourself.</li><li>Match the vehicle and the person before you get in, and tell someone your trip.</li><li>Always wear a helmet on a bike and a seat belt in a car.</li><li>Pay only your share of the cost, and never share an OTP or UPI PIN.</li><li>In an emergency, call 112.</li></ul>
  <h2>Contact us</h2><p><a href="https://docs.google.com/forms/d/e/1FAIpQLSf5XH9nvq8C1sdfW0qli-xMZK4OIeT_RVnFNqsGV2Gc1DRPIA/viewform?usp=pp_url&amp;entry.1445519483=Question+or+problem:+" target="_blank" rel="noopener">Send a message with our Google Form</a>. Write it in the box that starts with "Question or problem". The form also asks a few short questions about your travel.</p><p>For a reply, add your WhatsApp number at the end of the form. Only the organiser sees it.</p></div>`;

/* ---------- drawing ---------- */
const helpPage = () => `<div class="prose"><a class="back" href="#/${user ? 'account' : ''}">Back</a><h1>Help</h1>
  <h2>If you need a ride</h2><ol><li>On Home, tap <a href="#/find">Find a ride</a> and type your two places or tap the map.</li><li>Choose Now to leave in the next 30 minutes, or a day. Swipe through the rides, then ask for a seat.</li><li>When the driver accepts, use the ride chat to agree where to meet.</li><li>Open the Live trip page before pickup. Check the vehicle and the person, then tell the driver your 4-digit code.</li><li>Pay your share straight to the driver, then rate the ride in My rides.</li></ol>
  <h2>No ride on your way yet?</h2><p>Tap Ask drivers for this trip and choose the days and time. Drivers see it when they offer a ride, without your name. When a ride fits, it shows at the top of Home the next time you open the app.</p>
  <h2>If you are driving</h2><ol><li>On Home, tap <a href="#/post">Offer a ride</a> and post a trip you are already making. Choose Now if you leave in the next 30 minutes.</li><li>Accept riders in <a href="#/trips">My rides</a>.</li><li>From an hour before you leave, open Live trip. Share your location and tap I'm on the way.</li><li>At pickup, type the rider's code. At the end, tap Dropped off.</li></ol>
  <h2>Why isn't my trip in my green savings?</h2><p>It counts only after the driver types the rider's code and taps Dropped off on the Live trip page.</p>
  <h2>Will my phone alert me?</h2><p>Only while this site is open with the screen on. You then get a message when a driver accepts, sets off, comes within about 500 metres, or arrives. With the site closed you get nothing, so check My rides. For a reminder before the ride, tap Add to Google Calendar on its card.</p>
  <h2>How much can a driver ask for?</h2><p>The app sets the highest share by distance, so a trip shares its running cost and isn't a taxi. Drivers can ask for less. We take nothing and never handle the money.</p>
  <h2>Who are the other members?</h2><p>We check email addresses only, not identity, licences or insurance. Check for yourself, share your trip with someone at home, and call 112 in an emergency. You can report or block a member from the ride page or chat.</p>
  <h2>Put it on your home screen</h2><p>Android: open the Chrome menu, then Add to Home screen. iPhone: in Safari tap Share, then Add to Home Screen.</p></div>`;
const OPEN = { privacy: privacyPage, help: helpPage }; // pages anyone can read
const TITLES = { find: 'Find a ride', now: 'Leaving now', ride: 'Ride', post: 'Offer a ride', edit: 'Edit ride', need: 'Ask drivers for a trip', trips: 'My rides', chats: 'Chats', chat: 'Ride chat', live: 'Live trip', lost: 'Lost item', account: 'Profile', details: 'Your details', score: 'My rating', green: 'My green savings', stats: 'Weekly count and reports', privacy: 'Privacy and safety', help: 'Help' };
const PAGES = { find: findPage, now: nowPage, ride: ridePage, post: postPage, edit: editPage, need: needPage, trips: tripsPage, chats: chatsPage, chat: chatPage, live: livePage, lost: lostPage, account: accountPage, details: detailsPage, score: scorePage, green: greenPage, stats: statsPage };
let ready = false, drawn = '';
function render(moved) {
  const [name, ...args] = location.hash.replace(/^#\//, '').split('/').filter(Boolean);
  const signedUp = user && user.emailVerified && profile;
  const page = PAGES[name] ? name : 'find', keep = document.activeElement?.id;
  if (moved && page !== 'post') N.day = N.pre = null;
  if (moved && drawn === 'edit') C.from = C.to = P.from = P.to = null; // the edited ride's places are not a search
  let html;
  if (Object.hasOwn(OPEN, name)) html = OPEN[name]();
  else if (!ready) html = '<p class="soft">Loading…</p>';
  else if (!user) html = signInPage();
  else if (!user.emailVerified) html = verifyPage();
  else if (profile === undefined) html = '<p class="soft">Loading…</p>';
  else if (!profile) html = `<h1>Set up your profile</h1>${profileForm({}, true)}<button type="button" class="linkish" data-act="signout">Sign out</button>`;
  else html = PAGES[page](...args);
  if (moved) $('#app').innerHTML = html; else keepPlace(() => $('#app').innerHTML = html);
  drawn = signedUp && !Object.hasOwn(OPEN, name) ? page : '';
  document.title = Object.hasOwn(OPEN, name) || drawn ? `${TITLES[drawn || name]}, Hyderabad Pool` : 'Hyderabad Pool';
  drawToggle(['now', 'find', 'post'].includes(drawn)); $('.tabs').hidden = !signedUp; document.body.dataset.page = Object.hasOwn(OPEN, name) ? 'privacy' : drawn || (ready && !user ? 'welcome' : 'setup');
  const tab = { need: 'find', now: 'find', post: 'find', ride: 'find', edit: 'trips', chat: 'chats', live: 'trips', lost: 'chats', stats: 'account', details: 'account', score: 'account', green: 'account' }[page] || page;
  document.querySelectorAll('.tabs a').forEach(a => drawn && a.getAttribute('href') === '#/' + tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (map && !map.box.isConnected) { map.close(); map = null; }
  drawMessages(); drawTrip(); badge(); drawPick(); drawCert();
  const form = $('[data-form=post]'); if (form) syncPost(form);
  const cityForm = $('[data-form=postCity]'); if (cityForm) syncCity(cityForm, true);
  if (moved) { scrollTo(0, 0); $('#app').focus({ preventScroll: true }); }
  else if (keep) document.getElementById(keep)?.focus({ preventScroll: true });
}
// New data arrived: redraw, unless that would wipe something being typed.
function refresh() {
  syncFeeds(); if (profile) { nearAlert(); tidyNow(); tidyTrack(); tidyPins(); }
  if (drawn === 'live' && $('#trip') && inTrip($('#live-trip').dataset.id)) { drawTrip(); badge(); return; }
  if (drawn === 'now' && $('#now')?.dataset.key === nowKey()) { drawLive(); badge(); return; }
  if (drawn === 'chats' && $('#chatlist')) { const html = chatList(), box = $('#chatlist'); if (box.drawn !== html) box.innerHTML = box.drawn = html; badge(); return; }
  if (drawn === 'post' && $('#demand')) { const box = $('#demand'), html = demand(); if (box.drawn !== html) box.innerHTML = box.drawn = html; badge(); return; }
  const k = $('#msgs')?.dataset.key;
  if (k && feeds.has(k)) { drawMessages(); badge(); return; }
  if ((['post', 'edit', 'details', 'need'].includes(drawn) && $('#app form')) || $('#app details[open]') || $('#app .stars input:checked') || document.activeElement?.matches('#rstop, #k-from, #k-to') || $('.picker input[aria-expanded=true]')) {
    badge(); return;
  }
  render();
}
function syncPost(f) {
  const bike = f.vehicle.value === 'bike', back = f.dir.value === 'back';
  $('#f-seats').hidden = bike; $('#f-helmet').hidden = !bike;
  $('#l-home').textContent = back ? 'You finish at' : 'You start at';
  $('#l-further').textContent = furtherLabel(f.dir.value);
  const max = maxCost(f.vehicle.value, +f.seats.value);
  $('#h-cost').textContent = `Up to ₹${max}${!bike && +f.seats.value > 4 ? ' with 5 or 6 seats' : ''}`;
  f.cost.max = max; sumUp(f);
}
let timer;
function toast(msg, time = 4000) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), time); }
function go(hash) { if (location.hash === hash) render(true); else location.hash = hash; }

class Say extends Error {}
const SAYS = {
  'auth/invalid-credential': 'Email or password is wrong.', 'auth/wrong-password': 'That password is wrong.', 'auth/user-not-found': 'Email or password is wrong.',
  'auth/email-already-in-use': 'That email already has an account. Sign in instead.', 'auth/invalid-email': 'Enter a full email address.',
  'auth/weak-password': 'Choose a longer password.', 'auth/password-does-not-meet-requirements': 'Choose a stronger password.', 'auth/too-many-requests': 'Too many tries. Wait a few minutes, then try again.',
  'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups, then try again.', 'auth/popup-closed-by-user': 'The Google window was closed before finishing.', 'auth/cancelled-popup-request': '',
  'auth/user-mismatch': 'Choose the same Google account you signed in with.', 'auth/network-request-failed': 'No internet connection. Try again.', 'unavailable': 'No internet connection. Try again.',
  'permission-denied': 'That didn\'t go through. The ride may have changed, so check it and try again.',
};
async function run(el, fn) {
  const btn = el.matches('form') ? $('button:not([type=button])', el) : el, box = el.matches('form') && $('.error', el);
  if (btn.disabled) return;
  if (box) box.textContent = '';
  btn.disabled = true;
  try {
    if (!navigator.onLine) throw new Say('No internet connection. Try again.');
    await fn();
  } catch (e) {
    const msg = e instanceof Say ? e.message : SAYS[e.code] ?? 'Something went wrong. Please try again.';
    if (!(e instanceof Say)) console.error(e);
    if (box && box.isConnected) box.textContent = msg; else if (msg) toast(msg);
  } finally { btn.disabled = false; }
}

/* ---------- actions that change data ---------- */
const reqRef = id => ref('requests', id);
const move = status => ({ status, updatedAt: now() });
async function requestSeat(id, stop, drop) {
  const r = rideBy(id), come = isCity(r) ? comeFor(stop, r) : 0, qid = `${id}_${user.uid}`, old = asked.find(q => q.id === qid), b = D.writeBatch(db);
  if (old) b.update(reqRef(qid), { ...move('pending'), stop, step: D.deleteField(), code: D.deleteField(), come: come || D.deleteField(), ...(drop != null && { drop }) });
  else b.set(reqRef(qid), { rideId: id, rider: user.uid, riderName: profile.name, driver: r.driver, driverName: r.driverName, stop, ...(drop != null && { drop }), ...(come && { come }), startsAt: r.startsAt, createdAt: now(), ...move('pending') });
  b.set(D.doc(reqRef(qid), 'private', 'rider'), { phone: '' }); // shared later, only if they choose to
  if (come) b.set(pinRef(qid), pinDoc(P.from));
  await b.commit();
}
// firestore.rules is published by hand, so the site can be ahead of it. Place names and seats by stretch need the rules of 29 December 2026.
// Until those are live, the same change is saved without them, and everything works as it did before.
let olderRules = false;
async function newer(save) {
  if (olderRules) return save(false);
  try { return await save(true); } catch (e) {
    if (e.code !== 'permission-denied') throw e;
    const done = await save(false); olderRules = true; return done;
  }
}
// What a ride looks like after one rider's stretch is added (1) or freed (-1).
function seatChange(r, q, step, extra) {
  if (q.drop == null || !(r.legs || (extra && !r.taken))) return { taken: Math.max(0, r.taken + step) };
  const legs = [...r.legs || []], mine = `${q.stop}-${q.drop}`, i = legs.indexOf(mine);
  if (step > 0) legs.push(mine); else if (i >= 0) legs.splice(i, 1);
  return { legs, taken: peak(r, legs) };
}
// Changes a request and the ride's seats together, so seats can't be double-booked.
const settle = (q, status, step, pin) => newer(extra => settleOnce(q, status, step, pin, extra));
function settleOnce(q, status, step, pin, extra) {
  return D.runTransaction(db, async t => {
    const [rs, qs] = await Promise.all([t.get(ref('rides', q.rideId)), t.get(reqRef(q.id))]);
    if (!live(qs.data())) throw new Say('This request was already closed.');
    const was = qs.data().status, r = rs.data(), seats = seatChange(r, qs.data(), step, extra);
    if (status === 'accepted') {
      if (was === 'accepted') return;
      if (r.status !== 'open' || seats.taken > r.seats) throw new Say(r.legs?.length ? 'No seat is free on that part of the way.' : 'No seats left on this ride.');
      if (q.driver === user.uid) t.set(D.doc(reqRef(q.id), 'private', 'driver'), { phone: '', upi: profile.upi });
      else t.set(D.doc(reqRef(q.id), 'private', 'rider'), { phone: '' });
      if (pin) t.set(pinRef(q.id), pin);
    } else if (q.come) t.delete(pinRef(q.id));
    t.update(reqRef(q.id), move(status));
    if (status === 'accepted' || was === 'accepted') t.update(rs.ref, seats);
  });
}
// Dropping someone off frees their seat for the rest of the way.
const dropOff = q => newer(extra => D.runTransaction(db, async t => {
  const [rs, qs] = await Promise.all([t.get(ref('rides', q.rideId)), t.get(reqRef(q.id))]);
  if (qs.data().step === 'done') return;
  t.update(reqRef(q.id), { step: 'done', updatedAt: now() });
  if (isNow(rs.data())) t.update(rs.ref, seatChange(rs.data(), qs.data(), -1, extra));
}));
async function cancelRide(id) {
  await D.updateDoc(ref('rides', id), { status: 'cancelled' });
  await Promise.all(incoming.filter(q => q.rideId === id && live(q)).map(q => D.updateDoc(reqRef(q.id), move('ridecancelled'))));
}
async function block(who) {
  await D.setDoc(ref('blocks', `${user.uid}_${who}`), { by: user.uid, who, createdAt: now() });
  for (const q of asked.filter(q => q.driver === who && live(q) && !gone(q) && statusOf(q) === q.status)) await settle(q, 'cancelled', -1);
  for (const q of incoming.filter(q => q.rider === who && live(q) && !gone(q))) await settle(q, 'declined', -1);
}
async function deleteAccount(password) {
  if (usesPassword()) await A.reauthenticateWithCredential(user, A.EmailAuthProvider.credential(user.email, password));
  else await A.reauthenticateWithPopup(user, new A.GoogleAuthProvider());
  await stopTrack();
  const mine = async (name, f) => (await D.getDocs(D.query(col(name), D.where(f, '==', user.uid)))).docs;
  const clear = async q => Promise.all((await D.getDocs(q)).docs.map(m => D.deleteDoc(m.ref)));
  const wipe = async q => { await clear(D.collection(q.ref, 'lost')); const b = D.writeBatch(db); b.delete(D.doc(q.ref, 'private', 'rider')); b.delete(D.doc(q.ref, 'private', 'driver')); b.delete(D.doc(q.ref, 'private', 'code')); b.delete(D.doc(q.ref, 'private', 'pin')); b.delete(q.ref); return b.commit(); };
  for (const q of await mine('requests', 'rider')) {
    const gone = !(await D.getDoc(ref('rides', q.data().rideId))).exists();
    if (live(q.data()) && !gone) await settle({ id: q.id, ...q.data() }, 'cancelled', -1);
    await clear(D.query(D.collection(db, 'rides', q.data().rideId, 'messages'), D.where('by', '==', user.uid)));
    await wipe(q);
  }
  const rides = await mine('rides', 'driver');
  for (const r of rides) if (r.data().status === 'open') await D.updateDoc(r.ref, { status: 'cancelled' });
  for (const q of await mine('requests', 'driver')) await wipe(q);
  for (const r of rides) { await clear(D.collection(r.ref, 'messages')); await D.deleteDoc(D.doc(r.ref, 'live', 'driver')); await D.deleteDoc(r.ref); }
  for (const b of await mine('blocks', 'by')) await D.deleteDoc(b.ref);
  await D.deleteDoc(ref('wanted', user.uid)); await D.deleteDoc(ref('badges', user.uid));
  const trips = await D.getDoc(ref('mytrips', user.uid));
  if (trips.exists()) { for (const id of trips.data().ids) await dropNeed(id); await D.deleteDoc(trips.ref); }
  for (const k of [recentKey(), matchKey()]) localStorage.removeItem(k);
  const last = D.writeBatch(db); last.delete(ref('users', user.uid)); last.delete(ref('scores', user.uid)); await last.commit();
  await A.deleteUser(user);
}

const acts = {
  searchAgain(d, el) { const input = $('input', el.closest('.picker')); input.focus(); lookUp(input); openList(input); },
  recount() { stats = null; render(); },
  mode() { joining = !joining; render(); },
  swap() { F.dir = F.dir === 'out' ? 'back' : 'out'; F.date = null; render(); },
  date(d) { F.date = d.val; if (drawn === 'now') go('#/find'); else render(); },
  goNow(d) { goNow(d.val); },
  vehicle(d) { F.vehicle = d.val; render(); },
  nowMode(d) { N.mode = d.val; render(); },
  nowSwap() { [N.road.from, N.road.to] = [N.to, N.from]; render(); },
  area(d) { area = d.val; localStorage.setItem('area', area); F.date = null; render(); },
  citySwap() {
    [C.from, C.to] = [C.to, C.from]; [P.from, P.to] = [P.to, P.from];
    for (const k of ['from', 'to']) $(`#c-${k}`).value = inBox(k);
    cityChanged();
  },
};
// Stops at the limits, then tells the form like typing would.
acts.bump = d => {
  const i = document.getElementById(d.for), by = +d.by, n = +i.value, to = by > 0 ? Math.floor(n / by) * by + by : Math.ceil(n / -by) * -by + by;
  i.value = Math.min(+i.max, Math.max(+i.min, to)); i.dispatchEvent(new Event('change', { bubbles: true }));
};
acts.unfold = () => { look.open = !look.open; fold(); drawPick(); scrollTo(0, 0); $('#tripline button').focus({ preventScroll: true }); };
acts.seeWalk = d => { look.id = d.id; look.zoom = look.zoom === d.k ? '' : d.k; look.open = false; fold(); drawPick(); scrollTo(0, 0); };
acts.side = d => { side = d.val; drawPick(); toast(`Tap the map to set your ${$('#p-' + side).textContent.toLowerCase()}`); };
// Shows the rides for a trip this member asked for, on the first day that has one.
acts.seeNeed = d => {
  const n = needs.find(x => x.id === d.id); if (!n) return;
  const list = ridesFor(n), old = matched(), first = d.fresh && list.find(r => !old.includes(r.id)) || list[0];
  localStorage.setItem(matchKey(), [...new Set([...old, ...list.map(r => r.id)])].filter(Boolean).slice(-200).join());
  area = isCity(n) ? 'city' : 'road'; localStorage.setItem('area', area); F.vehicle = 'all';
  if (isCity(n)) { Object.assign(C, { from: n.from, to: n.to }); P.from = P.to = null; look.open = false; } else Object.assign(F, n.to === LAST ? { dir: 'out', stop: n.from } : { dir: 'back', stop: n.to });
  F.date = first ? dayKey(start(first)) : null; look.id = first?.id ?? null; go('#/find');
};
// Fills the offer form from a trip riders need, or from the way back of a ride.
function fillOffer(x, pre) {
  area = isCity(x) ? 'city' : 'road'; localStorage.setItem('area', area); N.day = null;
  if (isCity(x)) Object.assign(C, { from: x.from, to: x.to }); else Object.assign(pre, x.to === LAST ? { dir: 'out', home: x.from } : { dir: 'back', home: x.to });
  N.pre = pre; go('#/post');
}
acts.offerNeed = d => {
  const n = needs.find(x => x.id === d.id); if (!n) return;
  P.from = P.to = null; fillOffer(n, { time: n.time, days: week().filter(x => n.days.includes(weekday(x)) && new Date(`${dayKey(x)}T${n.time}:00+05:30`) > new Date()).map(dayKey) });
};
acts.wayBack = d => {
  const r = myRides.find(x => x.id === d.id), late = minuteOf(clock(start(r))) >= 14 * 60, { vehicle, model, helmet } = r;
  const ends = isNow(r) ? { from: r.to, to: r.from } : r.dir === 'out' ? { from: LAST, to: r.home } : { from: r.home, to: LAST };
  P.from = own(r, r.to) ? { at: spotAt(r, r.to), name: r.toName } : null; P.to = own(r, r.from) ? { at: spotAt(r, r.from), name: r.fromName } : null;
  fillOffer({ ...ends, area: r.area }, { vehicle, model, helmet, seats: vehicle === 'car' ? r.seats : 3, time: late ? '08:30' : '18:00', days: [dayKey(new Date(+start(r) + (late ? 24 * HOUR : 0)))] });
};
const wantPin = () => 'pin:' + user.uid;
const slow = {
  google: () => A.signInWithPopup(auth, new A.GoogleAuthProvider()),
  async dropNeed(d) { await dropNeed(d.id); toast('Removed. Drivers don\'t see it any more.'); },
  async badge(d) {
    if (d.on) await D.setDoc(ref('badges', user.uid), { work: workDomain() }); else await D.deleteDoc(ref('badges', user.uid));
    works.set(user.uid, d.on ? workDomain() : ''); render(); toast(d.on ? 'Members can see your badge' : 'Your badge is hidden');
  },
  async copyUpi(d) { await navigator.clipboard.writeText(d.val); toast('UPI ID copied'); },
  async shareRide(d) {
    const r = rideBy(d.id), [a, b] = ends(r), left = seatsLeft(r), url = `${location.origin}/app/#/ride/${r.id}`;
    const text = `${r.driver === user.uid ? 'I\'m driving' : 'Shared ride'} ${a} to ${b}, ${fmtDay(start(r))} at ${fmtTime(start(r))}. ${kind(r)}, ${left} ${left === 1 ? 'seat' : 'seats'} free, ₹${r.cost} a seat. Ask for a seat here:`;
    try { if (navigator.share) await navigator.share({ title: 'Hyderabad Pool', text, url }); else { await navigator.clipboard.writeText(`${text} ${url}`); toast('Ride copied. Paste it in your group.'); } } catch (e) { if (e.name !== 'AbortError') throw e; }
  },
  async signout() { localStorage.removeItem(wantPin()); localStorage.removeItem(recentKey()); await stopTrack().catch(console.error); await A.signOut(auth); go('#/find'); },
  async forgot() {
    const email = $('#email').value.trim();
    if (!email) { $('#email').focus(); throw new Say('Type your email first, then tap this again.'); }
    await A.sendPasswordResetEmail(auth, email); toast('If that email has an account, a reset link is on its way.');
  },
  async resend() { await A.sendEmailVerification(user); toast('Sent. Check your inbox and spam folder.'); },
  async verified() {
    await user.reload();
    if (!auth.currentUser.emailVerified) throw new Say('Not confirmed yet. Open the link in the email first.');
    await user.getIdToken(true); await loadProfile(); render(true);
  },
  // From a card on Home. The place comes from what is being looked for.
  async askSeat(d) {
    const r = rideBy(d.id); if (isCity(r) && soon(r)) return slow.askNow(d);
    await requestSeat(d.id, +d.from, d.to === '' ? null : +d.to); toast(`Request sent to ${r.driverName}`);
  },
  async request(d) { await requestSeat(d.id, +$('#rstop').value); document.activeElement?.blur(); render(); toast(`Request sent to ${rideBy(d.id).driverName}`); },
  async cancel(d) { await settle(asked.find(q => q.id === d.id), 'cancelled', -1); toast('Cancelled'); },
  async want() {
    if (N.from == null || N.to == null || N.from === N.to) throw new Say(area === 'city' ? 'Choose where from and where to from the list.' : 'Choose two different stops.');
    const come = area === 'city' ? comeFor(N.from) : 0;
    if (come) localStorage.setItem(wantPin(), JSON.stringify(pinDoc(P.from))); else localStorage.removeItem(wantPin()); // sent only if they take a seat
    await D.setDoc(ref('wanted', user.uid), { rider: user.uid, riderName: profile.name, from: N.from, to: N.to, ...(area === 'city' && { area }), ...(come && { come }), createdAt: now() });
    toast('Drivers can see you for 30 minutes');
  },
  async unwant() { await D.deleteDoc(ref('wanted', user.uid)); toast('Drivers can\'t see you any more'); },
  // One live request at a time, so two drivers never both stop for the same person.
  async askCity(d) {
    const r = rideBy(d.id), a = +$('#k-from').value, b = +$('#k-to').value;
    if (!covers(r, a, b)) throw new Say('Those two places don\'t fit this trip. Choose a drop further along the way.');
    if (seatsLeft(r, a, b) < 1) throw new Say('No seat is free on that part of the way. Choose other places.');
    if (soon(r)) return slow.askNow({ id: d.id, from: a, to: b }).then(() => { document.activeElement?.blur(); render(); });
    await requestSeat(d.id, a, b); document.activeElement?.blur(); render(); toast(`Request sent to ${r.driverName}`);
  },
  // Drops the pickup pin where the phone is. Only looking up the street name leaves this phone.
  async nearMe() {
    if (!navigator.geolocation) throw new Say('This browser can\'t find your location.');
    const p = await askSpot().catch(e => { throw new Say(e.code === 1 ? 'Location is blocked. Allow it for this site in your browser settings, or type your area.' : 'Could not find your location. Type your area instead.'); });
    if (!$('#c-from')) return;
    dropPin('from', [p.coords.latitude, p.coords.longitude]); drawPick(); if (P.from && C.to == null) pick.map?.setView(P.from.at, 16);
  },
  async askNow(d) {
    if (asked.some(q => q.drop != null && soon(q) && q.status === 'pending' && statusOf(q) === 'pending' && !gone(q))) throw new Say('You are waiting for another driver. Cancel that request first.');
    await requestSeat(d.id, +d.from, +d.to); toast(`Request sent to ${rideBy(d.id).driverName}`);
  },
  async take(d) {
    if (onTrip()) throw new Say('You already have a ride. Give up that seat first.');
    const q = asked.find(x => x.id === d.id);
    const pin = q.come ? JSON.parse(localStorage.getItem(wantPin()) || 'null') : null;
    await settle(q, 'accepted', 1, pin); localStorage.removeItem(wantPin());
    toast(q.come && !pin ? 'Seat taken. Tell the driver your exact pickup in the chat.' : 'Seat taken. You can now chat.');
    for (const x of asked.filter(x => x.id !== q.id && x.drop != null && soon(x) && ['pending', 'invited'].includes(x.status) && statusOf(x) === x.status)) await settle(x, 'cancelled', -1);
  },
  async offerSeat(d) {
    const r = d.ride ? myRides.find(x => x.id === d.ride && x.status === 'open' && !gone(x)) : myNow(), w = wanted.find(x => x.id === d.id), id = `${r?.id}_${w?.id}`;
    if (!r || !w) throw new Say('That post has just ended.');
    const b = D.writeBatch(db);
    b.set(reqRef(id), { rideId: r.id, rider: w.id, riderName: w.riderName, driver: user.uid, driverName: profile.name, stop: w.from, drop: w.to, ...(w.come && { come: w.come }), startsAt: r.startsAt, createdAt: now(), ...move('invited') });
    b.set(D.doc(reqRef(id), 'private', 'driver'), { phone: '', upi: profile.upi });
    await b.commit(); toast(`Seat offered to ${w.riderName}`);
  },
  async accept(d) { await settle(incoming.find(q => q.id === d.id), 'accepted', 1); toast('Accepted. You can now chat.'); },
  async setOff(d) {
    const b = D.writeBatch(db);
    incoming.filter(q => q.rideId === d.id && q.status === 'accepted' && !q.step).forEach(q => b.update(reqRef(q.id), { step: 'coming', updatedAt: now() }));
    await b.commit(); toast('Your riders can see you are on the way');
  },
  async step(d) {
    if (d.to !== 'done') { await D.updateDoc(reqRef(d.id), { step: d.to, updatedAt: now() }); return toast('They can see you have arrived'); }
    const q = incoming.find(x => x.id === d.id), r = rideBy(q.rideId); await dropOff(q);
    toast(isNow(r) && !gone(r) && q.drop !== r.to ? 'Dropped off. That seat is free for the rest of your way.' : 'Dropped off');
  },
  async track(d) {
    if (!navigator.geolocation) throw new Say('This browser can\'t share a location.');
    const p = await askSpot().catch(e => { throw new Say(e.code === 1 ? 'Location is blocked. Allow it for this site in your browser settings, then try again.' : 'Could not find your location. Try again outdoors.'); });
    await stopTrack();
    track.id = d.id; localStorage.setItem(shareKey(), d.id);
    try { await sendSpot(p); } catch (e) { track.id = null; track.last = null; localStorage.removeItem(shareKey()); throw e; }
    track.watch = navigator.geolocation.watchPosition(x => sendSpot(x).catch(console.error), () => {}, { enableHighAccuracy: true });
    keepAwake(); drawTrip(); toast('Your riders can see where you are');
  },
  async untrack() { await stopTrack(); drawTrip(); toast('Location sharing is off'); },
  async share(d) {
    const q = accepted().find(x => x.id === d.id), phone = d.on ? profile.phone : '', driving = q.driver === user.uid;
    await D.setDoc(D.doc(reqRef(q.id), 'private', driving ? 'driver' : 'rider'), driving ? { phone, upi: profile.upi } : { phone });
    toast(d.on ? `${other(q)[1]} can now see your number` : 'Your number is hidden');
  },
  async install() { const e = installer; installer = null; await e?.prompt(); refresh(); },
  async invite() {
    const url = 'https://adibatla-pool.web.app/', text = 'Going my way? Share car and bike rides across Hyderabad and split the petrol. It\'s free:';
    try { if (navigator.share) await navigator.share({ title: 'Hyderabad Pool', text, url }); else { await navigator.clipboard.writeText(`${text} ${url}`); toast('Invite copied. Paste it to a friend.'); } } catch (e) { if (e.name !== 'AbortError') throw e; }
  },
  async saveCert() { saveFile(await certFile()); },
  async shareCert() {
    const file = await certFile();
    if (!navigator.canShare?.({ files: [file] })) return saveFile(file);
    try { await navigator.share({ files: [file], text: 'My green certificate from Hyderabad Pool: https://adibatla-pool.web.app' }); } catch (e) { if (e.name !== 'AbortError') throw e; }
  },
  async shareTrip(d) {
    const q = asked.find(x => x.id === d.id), r = rideBy(q.rideId), out = r.dir === 'out', stop = spot(r, q.stop);
    const text = `I'm on a shared ride to ${q.drop != null ? spot(r, q.drop) : ends(r)[1]} on ${fmtDay(start(r))}. ${q.drop != null ? `Pickup at ${stop}, ${fmtTime(at(r, q.stop))}. Reaching ${spot(r, q.drop)}` : out ? `Pickup at ${stop}, ${fmtTime(at(r, q.stop))}. Reaching Adibatla` : `Leaving Adibatla at ${fmtTime(start(r))}. Reaching ${stop}`} about ${fmtTime(q.drop != null ? at(r, q.drop) : out ? arrives(r) : at(r, q.stop))}. Driver: ${r.driverName}. ${kind(r)}: ${r.model}.`;
    if (navigator.share) await navigator.share({ text }).catch(e => { if (e.name !== 'AbortError') throw e; });
    else { await navigator.clipboard.writeText(text); toast('Trip details copied. Paste them in a message.'); }
  },
  async repeat(d) {
    const { model, dir, vehicle, home, seats, cost, helmet, note, further = '', from, to, fromName, toName, fromAt, toAt, area: city, mins: time, ...r } = myRides.find(x => x.id === d.id), when = nextWeek(r);
    await newer(extra => D.setDoc(D.doc(col('rides')), { driver: user.uid, driverName: profile.name, dir, vehicle, model, home, startsAt: D.Timestamp.fromDate(when), seats, taken: 0, cost: city ? cost : Math.min(cost, maxCost(vehicle, seats)), helmet, note, ...(city ? { area: city, from, to, mins: time, ...(extra && fromName && { fromName, ...(fromAt && { fromAt }) }), ...(extra && toName && { toName, ...(toAt && { toAt }) }) } : { further }), status: 'open', createdAt: now() }));
    toast(`Offered again for ${fmtDay(when)}`);
  },
  async decline(d) { await settle(incoming.find(q => q.id === d.id), 'declined', -1); toast('Done'); },
  async cancelRide(d) { if (confirm('Cancel this ride? Everyone who asked for a seat will see that it is cancelled.')) { await cancelRide(d.id); toast('Ride cancelled'); } },
  async block(d) { await block(d.who); render(true); toast('Blocked'); },
  async unblock(d) { await D.deleteDoc(ref('blocks', d.id)); blocks = blocks.filter(b => b.id !== d.id); refresh(); toast('Unblocked'); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  if (acts[b.dataset.act]) acts[b.dataset.act](b.dataset, b); else run(b, () => slow[b.dataset.act](b.dataset));
});
const closeMenus = keep => document.querySelectorAll('.more[open]').forEach(m => { if (m !== keep) m.open = false; });
document.addEventListener('click', e => { const m = e.target.closest('.more'); closeMenus(e.target.closest('.more [data-act]') ? null : m); });
document.addEventListener('keydown', e => { const m = e.key === 'Escape' && $('.more[open]'); if (m) { m.open = false; $('summary', m).focus(); } });
document.addEventListener('toggle', e => { if (!e.target.matches?.('.more')) return; if (e.target.open) $('div', e.target).scrollIntoView({ block: 'nearest' }); else refresh(); }, true);
document.addEventListener('change', e => {
  if (e.target.matches('.showname')) { P[e.target.value].hide = !e.target.checked; drawPick(); }
  if (e.target.name === 'goNow') { if (drawn === 'now') e.target.checked = true; else goNow('drive'); return; }
  if (e.target.name === 'goDay') { N.day = e.target.value; go('#/post'); return; }
  if (e.target.matches('.come')) { P.come = e.target.checked; look.zoom = ''; if (drawn === 'find') { keepPlace(() => $('#cityfound').innerHTML = cityResults()); drawPick(); } if (drawn === 'now') drawLive(); }
  if (e.target.id === 'fstop') { F.stop = +e.target.value; render(); }
  if (['n-from', 'n-to'].includes(e.target.id)) { N.road[e.target.id.slice(2)] = +e.target.value; drawLive(); if ($('#n-cost')) $('#n-cost').textContent = nowCost(); }
  const l = e.target.closest('[data-form=leave]');
  if (l) {
    N.set = { leave: +l.leave.value, vehicle: l.vehicle.value, model: l.model.value, seats: +l.seats.value, helmet: l.helmet.checked };
    $('#n-seats').hidden = l.vehicle.value === 'bike'; $('#n-helmet').hidden = l.vehicle.value !== 'bike'; $('#n-cost').textContent = nowCost(); drawLive();
  }
  if (['k-from', 'k-to'].includes(e.target.id)) $('#k-cost').innerHTML = askCost(rideBy($('#k-cost').dataset.id), +$('#k-from').value, +$('#k-to').value);
  const c = e.target.closest('[data-form=postCity]'); if (c && ['vehicle', 'seats'].includes(e.target.name)) syncCity(c, true);
  const f = e.target.closest('[data-form=post]'); if (!f) return;
  if (e.target.name === 'dir' && !f.dataset.id) f.time.value = f.dir.value === 'back' ? '18:00' : '08:30';
  if (e.target.name === 'vehicle' && !f.dataset.id) f.cost.value = f.vehicle.value === 'bike' ? 30 : maxCost('car', +f.seats.value);
  if (['seats', 'vehicle'].includes(e.target.name)) f.cost.value = Math.min(f.cost.value, maxCost(f.vehicle.value, +f.seats.value));
  syncPost(f);
});

for (const type of ['input', 'change']) document.addEventListener(type, e => { const f = e.target.closest?.('.offer'); if (f && !e.target.matches('.picker input')) sumUp(f); });
// A message about a mistake goes away as soon as something in that form changes.
for (const type of ['input', 'change']) document.addEventListener(type, e => { const box = e.target.closest?.('form')?.querySelector('.error'); if (box) box.textContent = ''; });
const need = (ok, msg, el) => { if (!ok) { el?.focus(); throw new Say(msg); } };
// Saves what the offer form says: new rides, or the one being changed.
async function saveRides(f, days, time, ride) {
  const id = f.dataset.id, old = id && rideBy(id), starts = days.map(d => new Date(`${d}T${time}:00+05:30`)), min = d => Math.floor(+d / 6e4);
  const { model, seats, helmet, note, further } = ride;
  need(!old || canEdit(old), joined(old || {}) ? 'A rider has just joined, so this ride can\'t be edited any more.' : 'This ride can\'t be edited any more.');
  if (old && min(start(old)) === min(starts[0]) && ['dir', 'home', 'from', 'to', 'fromName', 'toName', 'fromAt', 'toAt', 'vehicle', 'cost'].every(k => JSON.stringify(ride[k]) === JSON.stringify(old[k]))) {
    await D.updateDoc(ref('rides', id), { model, seats, helmet, note, ...(further != null && { further }) });
    go('#/trips'); return toast('Saved');
  }
  need(!old || isFree(old), 'Someone has just asked for a seat, so the time, places and price can\'t change now.');
  need(starts.every(d => d > new Date()), old ? 'That time has already passed. Choose a later one.' : 'That time has already passed today. Untick today or change the time.', f.time);
  need(!starts.some(d => myRides.some(r => r.id !== id && r.status === 'open' && +start(r) === +d)), 'You already offer a ride at that time.', f.time);
  // A different time, place or price makes a new ride and closes the old one, in one step. A rider who asks at that very moment sees a cancelled ride, never a changed deal.
  const { fromName, toName, fromAt, toAt, ...plain } = ride;
  await newer(extra => {
    const b = D.writeBatch(db);
    if (old) b.update(ref('rides', id), { status: 'cancelled' });
    for (const d of starts) b.set(D.doc(col('rides')), { driver: user.uid, driverName: profile.name, ...(extra ? ride : plain), startsAt: D.Timestamp.fromDate(d), taken: 0, status: 'open', createdAt: now() });
    return b.commit();
  });
  go('#/trips'); toast(old ? 'Saved' : days.length > 1 ? `${days.length} rides offered` : 'Ride offered');
  if (old) dropOld(id).catch(console.error);
}
// The old copy is deleted if nobody ever asked for it. Otherwise it stays, so those riders can still see what happened.
async function dropOld(id) {
  const { docs } = await D.getDocs(D.query(col('requests'), D.where('driver', '==', user.uid), D.where('rideId', '==', id)));
  if (!docs.length) return D.deleteDoc(ref('rides', id));
  await Promise.all(docs.filter(q => live(q.data())).map(q => D.updateDoc(q.ref, move('ridecancelled'))));
}
const forms = {
  async signin(f, v) { await A.signInWithEmailAndPassword(auth, v.email.trim(), v.password); },
  async join(f, v) {
    need(v.password.length >= 8, 'Use at least 8 characters for your password.', f.password);
    const c = await A.createUserWithEmailAndPassword(auth, v.email.trim(), v.password);
    await A.sendEmailVerification(c.user);
  },
  async profile(f, v) {
    const phone = v.phone.replace(/[\s-]/g, '').replace(/^(\+91|0)(?=\d{10}$)/, ''), name = v.name.trim(), upi = v.upi.trim();
    need(name.length >= 2, 'Add your name.', f.elements.name);
    need(/^[6-9]\d{9}$/.test(phone), 'Enter a 10-digit Indian mobile number.', f.phone);
    need(!upi || /^[\w.-]+@[A-Za-z0-9.-]+$/.test(upi), 'That UPI ID doesn\'t look right. It should look like name@bank.', f.upi);
    need(profile || v.adult, 'Please confirm you are 18 or older.', f.adult);
    const isNew = !profile, p = { name, phone, upi, stop: +v.stop, role: v.role, adult: true, createdAt: isNew ? now() : profile.createdAt };
    await D.setDoc(ref('users', user.uid), p);
    if (isNew) { await loadProfile(); go(sharedLink() ? location.hash : '#/find'); toast(`Welcome, ${name}`); } else { profile = p; toast('Saved'); }
  },
  async post(f, v) {
    const days = new FormData(f).getAll('days'), cost = Number(v.cost), max = maxCost(v.vehicle, +v.seats), bike = v.vehicle === 'bike';
    need(v.model.trim(), 'Add the colour and model so riders can spot you.', f.model);
    need(v.time, 'Add the time you leave.', f.time);
    need(days.length, 'Pick at least one day.', $('[name=days]', f));
    need(v.cost !== '' && Number.isInteger(cost) && cost >= 0 && cost <= max, `Cost per seat must be a whole number from ₹0 to ₹${max}.`, f.cost);
    const further = v.further.trim();
    need(!further || v.home === '0', `To add a place beyond LB Nagar, choose LB Nagar Metro as where you ${v.dir === 'back' ? 'finish' : 'start'}.`, f.elements.home);
    await saveRides(f, days, v.time, { dir: v.dir, vehicle: v.vehicle, model: v.model.trim(), home: +v.home, seats: bike ? 1 : +v.seats, cost, helmet: bike && !!v.helmet, note: v.note.trim(), further });
  },
  async postCity(f, v) {
    const days = new FormData(f).getAll('days'), cost = Number(v.cost), bike = v.vehicle === 'bike', seats = bike ? 1 : +v.seats, { from, to } = C, max = cityMax(v.vehicle, seats, from, to);
    need(from != null, 'Choose where you start from the list.', $('#c-from'));
    need(to != null && to !== from, 'Choose where you are going from the list.', $('#c-to'));
    need(v.model.trim(), 'Add the colour and model so riders can spot you.', f.model);
    need(v.time, 'Add the time you leave.', f.time);
    need(days.length, 'Pick at least one day.', $('[name=days]', f));
    need(v.cost !== '' && Number.isInteger(cost) && cost >= 0 && cost <= max, `Cost per seat must be a whole number from ₹0 to ₹${max} for this trip.`, f.cost);
    await saveRides(f, days, v.time, { dir: 'out', home: 0, area: 'city', from, to, mins: cityMin(from, to), ...placeNames(), vehicle: v.vehicle, model: v.model.trim(), seats, cost, helmet: bike && !!v.helmet, note: v.note.trim() });
  },
  async need(f, v) {
    const days = new FormData(f).getAll('days').map(Number), t = needTrip(), id = D.doc(col('needs')).id;
    need(days.length, 'Pick at least one day.', $('[name=days]', f)); need(v.time, 'Add a time.', f.time);
    const ids = (await D.getDoc(ref('mytrips', user.uid))).data()?.ids || [];
    need(ids.length < 5, 'You can ask for 5 trips at a time. Remove one on Home first.');
    need(!myNeeds().some(n => n.from === t.from && n.to === t.to && isCity(n) === isCity(t) && n.time === v.time && daysText(n.days) === daysText(days)), 'You already asked for this trip.');
    const b = D.writeBatch(db);
    b.set(ref('needs', id), { ...t, days, time: v.time, until: D.Timestamp.fromMillis(Date.now() + +v.weeks * 7 * 24 * HOUR) }); b.set(ref('mytrips', user.uid), { ids: [...ids, id], last: id });
    await b.commit(); go('#/find'); toast('Drivers can see this trip now');
  },
  async otp(f, v) {
    const code = v.otp.trim();
    need(/^\d{4}$/.test(code), 'Enter the 4 digits your rider tells you.', f.otp);
    try { await D.runTransaction(db, async t => { t.update(reqRef(f.dataset.id), { step: 'riding', code, updatedAt: now() }); }); } // nothing shows until the server agrees
    catch (e) { throw e.code === 'permission-denied' ? new Say('That code is not right. Ask your rider to read it again.') : e; }
    toast('Ride started');
  },
  async leave(f, v) {
    const bike = v.vehicle === 'bike', seats = bike ? 1 : +v.seats, { from, to } = N;
    const city = area === 'city';
    need(from !== to && from != null && to != null, city ? 'Choose where from and where to from the list.' : 'Choose two different stops.', $(city ? '#c-to' : '#n-to'));
    need(v.model.trim(), 'Add the colour and model so riders can spot you.', f.model);
    need(!myNow(), 'You are already live.');
    await newer(extra => D.setDoc(D.doc(col('rides')), { driver: user.uid, driverName: profile.name, ...(city ? { dir: 'out', home: 0, area: 'city', mins: cityMin(from, to), ...(extra && placeNames()) } : { dir: from < to ? 'out' : 'back', home: Math.min(from, to) }), vehicle: v.vehicle, model: v.model.trim(), from, to, startsAt: D.Timestamp.fromMillis(Date.now() + v.leave * 6e4), seats, taken: 0, cost: city ? cityMax(v.vehicle, seats, from, to) : maxCost(v.vehicle, seats), helmet: bike && !!v.helmet, note: '', status: 'open', createdAt: now() }));
    N.set = {}; toast('You are live. Riders on your way can see you.');
  },
  async edit(f, v) {
    need(v.model.trim(), 'Add the colour and model.', f.model);
    const r = rideBy(f.dataset.id); need(canEdit(r), 'A rider has just joined, so this ride can\'t be edited any more.');
    await D.updateDoc(ref('rides', r.id), { model: v.model.trim(), note: v.note.trim(), ...(v.further != null && { further: v.further.trim() }), seats: v.seats ? +v.seats : r.seats, helmet: r.vehicle === 'bike' && !!v.helmet });
    go('#/trips'); toast('Saved');
  },
  async message(f, v) {
    const text = v.text.trim(), [type, id] = f.dataset.key.split('/');
    need(text, 'Type a message first.', f.elements.text);
    const box = f.elements.text; box.value = ''; box.focus();
    try { await D.addDoc(type === 'chat' ? D.collection(db, 'rides', id, 'messages') : D.collection(db, 'requests', id, 'lost'), { by: user.uid, name: profile.name, text, createdAt: now() }); }
    catch (e) { box.value ||= text; throw e; }
  },
  // The rating and the member's running total are saved together, or not at all.
  async rate(f, v) {
    need(v.stars, 'Pick 1 to 5 stars.', $('input', f));
    const q = accepted().find(x => x.id === f.dataset.id), [to, name] = other(q), id = q.id + (q.driver === user.uid ? '_d' : '_r'), stars = +v.stars;
    await D.runTransaction(db, async t => {
      const old = (await t.get(ref('scores', to))).data() || { sum: 0, count: 0 };
      t.set(ref('ratings', id), { request: q.id, by: user.uid, to, stars, createdAt: now() });
      t.set(ref('scores', to), { sum: old.sum + stars, count: old.count + 1, last: id });
    });
    scores.delete(to); f.reset(); render(); toast(`Thanks. You rated ${name}`);
  },
  async lost(f, v) {
    need(v.note.trim(), 'Say what you lost or found.', f.elements.note);
    await D.setDoc(D.doc(col('reports')), { by: user.uid, who: f.dataset.who, rideId: f.dataset.ride, why: 'lost', note: v.note.trim(), createdAt: now() });
    render(true); toast('Sent to the organiser');
  },
  async report(f, v) {
    await D.setDoc(D.doc(col('reports')), { by: user.uid, who: f.dataset.who, rideId: f.dataset.ride, why: v.why, createdAt: now() });
    await block(f.dataset.who); render(true); toast('Reported and blocked');
  },
  async delete(f, v) {
    need(!usesPassword() || v.delpass, 'Enter your password.', f.delpass);
    if (!confirm('Delete your account for good?')) return;
    stops.forEach(s => s()); stops = [];
    try { await deleteAccount(v.delpass); } catch (e) { stopListening(); await loadProfile(); throw e; }
    go('#/find'); toast('Your account is deleted');
  },
};
document.addEventListener('submit', e => { e.preventDefault(); const f = e.target; run(f, () => forms[f.dataset.form](f, Object.fromEntries(new FormData(f)))); });
addEventListener('hashchange', () => render(true));
setInterval(refresh, 60e3); // drop rides that have just left, close chats on time
addEventListener('visibilitychange', () => { if (!document.hidden && missed) { toast(missed, 12e3); missed = ''; } if (!document.hidden && user) { drawMessages(); badge(); if (track.id) keepAwake(); } });

A.onAuthStateChanged(auth, async u => {
  stopListening(); user = u; ready = true; joining = false; render(true);
  if (!u?.emailVerified) return;
  try { await loadProfile(); render(true); } catch (e) { console.error(e); $('#app').innerHTML = '<div class="empty"><p>Could not load your account. Check your connection and refresh the page.</p></div>'; }
});
$('#local').hidden = !LOCAL;
