import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import * as A from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import * as D from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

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
const fmtTime = d => d.toLocaleTimeString('en-IN', { timeZone: IST, hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
const week = () => Array.from({ length: 7 }, (_, i) => new Date(Date.now() + i * 24 * HOUR));
const start = r => r.startsAt.toDate();
// "Ride now" posts run between any two stops; planned rides always start or end at Adibatla.
const isNow = r => r.from != null;
const mins = (a, b) => Math.abs(STOPS[a].min - STOPS[b].min);
const at = (r, stop) => new Date(start(r).getTime() + 6e4 * (isNow(r) ? mins(r.from, stop) : r.dir === 'out' ? STOPS[stop].min - STOPS[r.home].min : STOPS[LAST].min - STOPS[stop].min));
// When a ride (or a request on it) stops taking riders. firestore.rules has the same times.
const closes = x => { const r = x.rideId ? rideBy(x.rideId) : x; return x.drop != null || isNow(x) ? new Date(Math.min(+start(x) + HOUR / 2, r ? +arrives(r) : Infinity)) : start(x); };
const gone = x => closes(x) <= new Date();
// Chat times. firestore.rules enforces the same ones.
const arrives = r => new Date(start(r).getTime() + 6e4 * (isNow(r) ? mins(r.from, r.to) : mins(r.home, LAST)));
const chatEnds = r => new Date(arrives(r).getTime() + HOUR);
const chatOn = r => r?.status === 'open' && new Date() < chatEnds(r);
const lostEnds = r => new Date(start(r).getTime() + 48 * HOUR);
const lostOn = r => r?.status === 'open' && new Date() > arrives(r) && new Date() < lostEnds(r);
const ends = r => isNow(r) ? [STOPS[r.from].name, STOPS[r.to].name] : r.dir === 'out' ? ['LB Nagar', 'Adibatla'] : ['Adibatla', 'LB Nagar'];
// A rider's share. On "Ride now" it is their part of the full-road cost, rounded up to ₹5.
const fare = (r, a, b) => isNow(r) && b != null ? Math.ceil(r.cost * mins(a, b) / mins(0, LAST) / 5) * 5 : r.cost;
// The place beyond LB Nagar: after it on the way back, before it on the way out.
const furtherLabel = dir => dir === 'back' ? 'Going further to' : 'Coming from';
const kind = r => r.vehicle === 'car' ? 'Car' : 'Bike';
const col = name => D.collection(db, name), ref = (...p) => D.doc(db, ...p);
const maxCost = (vehicle, seats) => vehicle === 'bike' ? MAX_COST.bike : seats > 4 ? MAX_COST.bigCar : MAX_COST.car;
const icon = name => `<svg class="ic" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const avatar = (name, big) => `<span class="face f${[...name].reduce((n, c) => n + c.codePointAt(0), 0) % 5}${big ? ' big' : ''}" aria-hidden="true">${esc(name.trim().split(/\s+/).slice(0, 2).map(w => [...w].find(c => /[\p{L}\p{N}]/u.test(c)) || '').join('').toUpperCase() || '?')}</span>`;
const live = q => ['pending', 'accepted', 'invited'].includes(q.status);

/* ---------- live data ---------- */
let user = null, profile, rides = [], myRides = [], asked = [], incoming = [], blocks = [];
const oldRides = new Map(), feeds = new Map(), feed = new Map(); // feeds: open listeners, feed: what they last sent
const scores = new Map(); // member id to { sum, count }
let given = []; // ratings this member has sent
let wanted = []; // people asking for a ride right now
// Choices on the Ride now page. The vehicle starts as the one last offered.
const N = { mode: 'ride', from: 0, to: LAST, set: {}, form() { const r = [...myRides].sort((a, b) => a.createdAt - b.createdAt).at(-1); return { leave: 0, vehicle: r?.vehicle || 'car', model: r?.model || '', seats: r?.vehicle === 'car' ? r.seats : 3, helmet: !!r?.helmet, ...N.set }; } };
let stops = [], admin = false, stats = null;
const F = { dir: new Date().getHours() < 12 ? 'out' : 'back', stop: 0, vehicle: 'all', date: null };
const rideBy = id => rides.find(r => r.id === id) || myRides.find(r => r.id === id) || oldRides.get(id);
const isBlocked = who => blocks.some(b => b.who === who);

function stopListening() {
  stops.forEach(f => f()); stops = [];
  profile = undefined; rides = []; myRides = []; asked = []; incoming = []; blocks = []; given = []; wanted = []; N.set = {}; scores.clear(); F.date = null; admin = false; stats = null;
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
  Object.assign(N, { mode: profile.role === 'driver' ? 'drive' : 'ride', ...(new Date().getHours() < 12 ? { from: profile.stop, to: LAST } : { from: LAST, to: profile.stop }) });
  D.getDoc(ref('admins', user.uid)).then(s => { admin = s.exists(); if (admin) refresh(); }).catch(console.error);
  const mine = field => [D.where(field, '==', user.uid)];
  listen(D.query(col('rides'), D.where('status', '==', 'open'), D.where('startsAt', '>', D.Timestamp.fromMillis(Date.now() - HOUR / 2)), D.orderBy('startsAt'), D.limit(200)), x => rides = x);
  listen(D.query(col('rides'), ...mine('driver')), x => myRides = x);
  listen(D.query(col('requests'), ...mine('rider')), x => { asked = x; needRides(x); });
  listen(D.query(col('requests'), ...mine('driver')), x => incoming = x);
  listen(D.query(col('blocks'), ...mine('by')), x => blocks = x);
  listen(D.query(col('wanted'), D.where('createdAt', '>', D.Timestamp.fromMillis(Date.now() - HOUR / 2)), D.limit(200)), x => wanted = x);
  D.getDoc(ref('wanted', user.uid)).then(w => { if (w.exists() && !fresh(w.data())) return D.deleteDoc(w.ref); }).catch(console.error);
  listen(D.query(col('ratings'), ...mine('by')), x => given = x);
  rating(user.uid);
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
  for (const r of myRides) if (r.taken > 0 && chatOn(r)) want.set('chat/' + r.id, chat('rides', r.id, 'messages'));
  for (const q of accepted()) {
    if (q.rider === user.uid && chatOn(rideBy(q.rideId))) want.set('chat/' + q.rideId, chat('rides', q.rideId, 'messages'));
    if (canLost(q)) want.set('lost/' + q.id, chat('requests', q.id, 'lost'));
    if (start(q) > Date.now() - 47 * HOUR) for (const who of ['rider', 'driver']) want.set(`${who}/${q.id}`, ref('requests', q.id, 'private', who));
  }
  feeds.forEach((stop, k) => { if (!want.has(k)) { stop(); feeds.delete(k); feed.delete(k); } });
  want.forEach((q, k) => {
    if (feeds.has(k)) return;
    feeds.set(k, D.onSnapshot(q, { includeMetadataChanges: true }, s => {
      if (!s.docs && s.metadata.fromCache) return; // contact cards: never show an old copy, wait for the server
      feed.set(k, s.docs ? s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })).reverse() : s.data() || {}); refresh();
    }, e => { console.error(e); feeds.delete(k); feed.delete(k); }));
  });
}
// Stars show after 3 ratings, so nobody can tell who gave which one.
function rating(who) {
  if (!scores.has(who)) {
    scores.set(who, null);
    D.getDoc(ref('scores', who)).then(d => { if (d.exists()) { scores.set(who, d.data()); refresh(); } }).catch(console.error);
  }
  const x = scores.get(who);
  return x?.count >= 3 ? `<span class="rated">${icon('star')}<span class="sr">Rated </span>${(x.sum / x.count).toFixed(1)} <span class="soft">(${x.count})</span></span>` : '<span class="rated soft">New member</span>';
}
const person = (who, name, sub = '') => `<div class="person">${avatar(name)}<div><h3>${esc(name)}</h3><p>${rating(who)}${sub}</p></div></div>`;

// Unread counts live in this browser only.
const seenKey = k => `seen:${user.uid}:${k}`;
const shown = k => (feed.get(k) || []).filter(m => !isBlocked(m.by));
const unread = k => { const t = +localStorage.getItem(seenKey(k)) || 0; return shown(k).filter(m => m.by !== user.uid && m.createdAt.toMillis() > t).length; };
const markSeen = k => { const m = shown(k).at(-1); if (m && !document.hidden) localStorage.setItem(seenKey(k), m.createdAt.toMillis()); };
function badge() {
  const n = incoming.filter(q => q.status === 'pending' && !gone(q)).length + asked.filter(q => q.status === 'invited' && statusOf(q) === 'invited' && !gone(q)).length + [...feeds.keys()].filter(k => /^(chat|lost)/.test(k)).reduce((t, k) => t + unread(k), 0);
  $('#badge').hidden = !n; $('#badge').textContent = n;
}

/* ---------- signed-out and setup pages ---------- */
const field = (id, label, type, attrs = '', hint = '') => `<div class="field"><label for="${id}">${label}</label><input id="${id}" name="${id}" type="${type}" ${attrs}>${hint ? `<p class="soft">${hint}</p>` : ''}</div>`;
const error = '<p class="error" role="alert"></p>';
let joining = false;
const signInPage = () => `
  <div class="hero"><div class="pitch"><h1>On the Adibatla road? Share the ride.</h1>
    <p>For office, college, shopping or home. Find someone leaving right now or plan ahead, between LB Nagar and Adibatla. Everyone splits the petrol.</p>
    <ul class="facts"><li><strong>₹${MAX_COST.car}</strong> the most a car seat can cost</li><li><strong>₹${MAX_COST.bike}</strong> the most a bike seat can cost</li><li><strong>₹0</strong> taken by us</li></ul></div>
  <div class="panel login">
    <h2>${joining ? 'Create your account' : 'Sign in'}</h2>
    <button type="button" class="btn plain wide" data-act="google">Continue with Google</button>
    <p class="or">or use email</p>
    <form data-form="${joining ? 'join' : 'signin'}" novalidate>
      ${field('email', 'Email', 'email', 'autocomplete="email" required')}
      ${field('password', 'Password', 'password', `autocomplete="${joining ? 'new' : 'current'}-password" required`, joining ? 'At least 8 characters.' : '')}
      ${error}<button class="btn wide">${joining ? 'Create account' : 'Sign in'}</button>
    </form>
    <div class="links"><button type="button" class="linkish" data-act="mode">${joining ? 'I already have an account' : 'New here? Create an account'}</button>
    ${joining ? '' : '<button type="button" class="linkish" data-act="forgot">I forgot my password</button>'}</div>
  </div></div>
  <section><h2>One road, ${STOPS.length} stops</h2><p class="soft">Minutes are approximate, from LB Nagar Metro.</p>
    <ol class="road">${STOPS.map(x => `<li><strong>${x.name}</strong><span>${x.min ? x.min + ' min' : 'Start'}</span></li>`).join('')}</ol></section>
  <section><h2>How it works</h2><ol class="steps">
    <li><h3>Go now or plan ahead</h3><p>See who is live on the road between any two stops, or pick a day and see planned rides.</p></li>
    <li><h3>Ask for a seat</h3><p>The driver accepts or declines, or offers you one first. Once accepted, a ride chat opens so you can agree where to meet.</p></li>
    <li><h3>Ride, pay, rate</h3><p>Pay your share straight to the driver. Afterwards you rate each other.</p></li></ol></section>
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
    <div class="field"><label for="stop">Your usual stop</label><select id="stop" name="stop">${stopOptions(p.stop ?? 0)}</select></div>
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
  const days = week(), keys = days.map(dayKey);
  const pool = rides.filter(r => !isNow(r) && r.dir === F.dir && !gone(r) && !isBlocked(r.driver) && r.home <= F.stop && (F.vehicle === 'all' || r.vehicle === F.vehicle));
  // Until someone picks a day, show the first day that has rides.
  const day = keys.includes(F.date) ? F.date : keys.find(k => pool.some(r => dayKey(start(r)) === k)) || keys[0];
  const list = pool.filter(r => dayKey(start(r)) === day).sort((a, b) => at(a, F.stop) - at(b, F.stop));
  const [from, to] = ends(F), out = F.dir === 'out', date = days[keys.indexOf(day)];
  const drivers = rides.filter(r => isNow(r) && !gone(r) && !isBlocked(r.driver)).length, riders = wanted.filter(w => fresh(w) && !isBlocked(w.id)).length;
  return `<a class="golive" href="#/now">${icon('bolt')}<span><strong>Going right now?</strong> ${drivers || riders ? `${drivers} ${drivers === 1 ? 'driver' : 'drivers'} and ${riders} ${riders === 1 ? 'rider' : 'riders'} live` : 'Any two stops on this road'}</span></a>
  <div class="find"><div class="search"><div class="sign"><div>
    <div class="sign-row"><h1><span class="from">${from} to</span><span class="to">${to}</span></h1><button type="button" class="swap" id="swap" data-act="swap">${icon('swap')}Swap</button></div>
    <div class="stop-pick"><label for="fstop">${out ? 'Pick me up at' : 'Drop me at'}</label><select id="fstop">${stopOptions(F.stop)}</select></div></div></div>
  <div class="days week" role="group" aria-label="Day">${days.map((d, i) => chip('date', keys[i], keys[i] === day, `${fmtDay(d, { weekday: 'short' })}<small>${fmtDay(d, { day: 'numeric' })}</small>`)).join('')}</div>
  <div class="filters" role="group" aria-label="Vehicle">${chip('vehicle', 'all', F.vehicle === 'all', 'All')}${chip('vehicle', 'car', F.vehicle === 'car', 'Car')}${chip('vehicle', 'bike', F.vehicle === 'bike', 'Bike')}</div>
  </div><div class="results"><h2>${list.length} ${list.length === 1 ? 'ride' : 'rides'} on ${fmtDay(date)}</h2>
  ${list.length ? `<ul class="board">${list.map(r => {
    const q = asked.find(x => x.rideId === r.id && live(x)), left = r.seats - r.taken, here = STOPS[F.stop].name;
    const state = r.driver === user.uid ? '<span class="tag">Your ride</span>' : q ? statusTag(q.status) : left > 0 ? `${left} ${left === 1 ? 'seat' : 'seats'} left` : '<span class="tag no">Full</span>';
    return `<li><a class="ride" href="#/ride/${r.id}">${leg(out ? at(r, F.stop) : start(r), out ? here : 'Adibatla', out ? arrives(r) : at(r, F.stop), out ? 'Adibatla' : here)}
      <span class="right"><span class="cost">₹${r.cost}</span><span class="soft">${state}</span></span>
      <span class="who">${avatar(r.driverName)}<span><strong>${esc(r.driverName)}</strong> ${rating(r.driver)}<br><span class="soft">${icon(r.vehicle)}${kind(r)}, ${esc(r.model)}${r.further ? `<br>${furtherLabel(r.dir)} ${esc(r.further)}` : ''}</span></span></span></a></li>`;
  }).join('')}</ul>` : `<div class="empty">${icon('road')}<h3>No rides here yet</h3><p>Try another day or stop. If you drive this road, offer your empty seats and riders will see them here.</p><a class="btn" href="#/post">Offer a ride</a></div>`}</div></div>`;
}
const leg = (t1, a, t2, b) => `<span class="leg"><span><b>${fmtTime(t1)}</b> <span>${a}</span></span><span><b>${fmtTime(t2)}</b> <span>${b}</span></span></span>`;

function ridePage(id) {
  const r = rideBy(id), back = `<a class="back" href="#/${r && isNow(r) ? 'now' : 'find'}">Back to rides</a>`;
  if (!r || isBlocked(r.driver)) return `${back}<div class="empty"><h1>Ride not available</h1><p>It may have been cancelled or already left.</p></div>`;
  const q = asked.find(x => x.rideId === id), mine = r.driver === user.uid, left = r.seats - r.taken, out = r.dir === 'out';
  const stop = q && live(q) ? q.stop : Math.max(r.home, F.stop), [from, to] = ends(r), name = esc(r.driverName);
  let box;
  if (mine) box = `<p>This is your ride.</p><div class="actions"><a class="btn" href="#/trips">See requests</a>${r.status === 'open' && !gone(r) && !isNow(r) ? `<a class="btn plain" href="#/edit/${id}">Edit</a>` : ''}</div>`;
  else if (r.status === 'cancelled') box = `<p>${name} cancelled this ride.</p>`;
  else if (q && q.status !== 'cancelled') box = `<div class="sign-row"><p>Your request</p>${statusTag(statusOf(q))}</div><a class="btn plain" href="#/trips">Open My trips</a>`;
  else if (gone(r)) box = '<p>This ride has already left.</p>';
  else if (left < 1) box = '<p>This ride is full.</p>';
  else if (isNow(r)) box = `<p>${name} is live now. Choose your stops on Ride now to ask for a seat.</p><a class="btn" href="#/now">Open Ride now</a>`;
  else box = `<p><strong>₹${r.cost}</strong> cost share, paid straight to ${name}. After ${name} accepts, a chat opens so you can agree where to meet. Your phone number stays hidden unless you share it.</p>
    <div class="field"><label for="rstop">${out ? 'Pick me up at' : 'Drop me at'}</label><select id="rstop">${STOPS.slice(0, LAST).map((s, i) => i < r.home ? '' : `<option value="${i}" ${i === stop ? 'selected' : ''}>${s.name}, ${fmtTime(at(r, i))}</option>`).join('')}</select></div>
    <button type="button" class="btn wide" data-act="request" data-id="${id}">Request a seat</button>`;
  let idx = STOPS.map((_, i) => i).filter(i => isNow(r) ? i >= Math.min(r.from, r.to) && i <= Math.max(r.from, r.to) : i >= r.home); if (!out) idx.reverse();
  return `${back}<h1>${from} to ${to}</h1><p>${fmtDay(start(r), { weekday: 'long', day: 'numeric', month: 'long' })}</p>
  <div class="cols"><div><div class="panel">${person(r.driver, r.driverName, mine ? '' : ' <span class="soft">Driver</span>')}</div><div class="panel">${box}</div>
  ${mine ? '' : safety(r.driver, r.driverName, id)}</div>
  <div><div class="panel"><dl><dt>${kind(r)}</dt><dd>${esc(r.model)}</dd><dt>Seats</dt><dd>${left} of ${r.seats} left</dd>
    ${r.vehicle === 'bike' ? `<dt>Helmet</dt><dd>${r.helmet ? 'Spare helmet provided' : 'Bring your own'}</dd>` : ''}
    ${r.further ? `<dt>${furtherLabel(r.dir)}</dt><dd>${esc(r.further)}<br><span class="soft">Not included in the ₹${r.cost}. Agree any extra petrol share before the trip.</span></dd>` : ''}
    ${r.note ? `<dt>Note</dt><dd>${esc(r.note)}</dd>` : ''}</dl></div>
  <div class="panel"><h2>Stops and approximate times</h2><ol class="route">${idx.map(i => `<li class="${!mine && (isNow(r) ? q && live(q) && (i === q.stop || i === q.drop) : i === stop) ? 'mine' : ''}"><span>${STOPS[i].name}</span><span>${fmtTime(at(r, i))}</span></li>`).join('')}</ol></div></div></div>`;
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
  const driving = q.driver === user.uid, theirs = feed.get(`${driving ? 'rider' : 'driver'}/${q.id}`), mine = feed.get(`${driving ? 'driver' : 'rider'}/${q.id}`), name = esc(other(q)[1]);
  return `<dl><dt>Phone</dt><dd>${theirs?.phone ? `<a href="tel:+91${esc(theirs.phone)}">${esc(theirs.phone)}</a>` : `<span class="soft">${name} hasn't shared a number</span>`}</dd>${theirs?.upi ? `<dt>UPI ID</dt><dd>${esc(theirs.upi)}</dd>` : ''}</dl>
    ${mine ? `<div class="share"><span class="soft">${mine.phone ? `${name} can see your number.` : `${name} can't see your number.`}</span><button type="button" class="linkish" data-act="share" data-id="${q.id}" data-on="${mine.phone ? '' : 1}">${mine.phone ? 'Hide my number' : 'Share my number'}</button></div>` : ''}`;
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
function askedPanel(q) {
  const r = rideBy(q.rideId), s = statusOf(q), name = esc(q.driverName), soon = !gone(q);
  let body = '';
  if (s === 'pending') body = soon ? `<p>${name} hasn't answered yet.</p><button type="button" class="btn danger" data-act="cancel" data-id="${q.id}">Cancel request</button>` : `<p>${name} didn't answer in time.</p>`;
  if (s === 'invited') body = soon ? `<p>${name} is on the way and offers you a seat. ${r ? `${kind(r)}, ${esc(r.model)}.` : ''} ${rating(q.driver)}</p><div class="actions"><button type="button" class="btn" data-act="take" data-id="${q.id}">Take the seat</button><button type="button" class="btn plain" data-act="cancel" data-id="${q.id}">No thanks</button></div>${safety(q.driver, q.driverName, q.rideId)}` : '<p>This offer has run out.</p>';
  if (s === 'accepted') body = contactBox(q) + `<div class="actions">${chatOn(r) ? chatLink('chat/' + q.rideId, 'Open chat') : ''}${lostLink(q)}${soon ? `<button type="button" class="btn danger" data-act="cancel" data-id="${q.id}">Give up my seat</button>` : ''}</div>${safeLinks(q, r)}${rateBox(q)}`;
  return `<div class="panel"><div class="sign-row"><h3>${r ? `<a href="#/ride/${q.rideId}">To ${q.drop != null ? STOPS[q.drop].name : ends(r)[1]} with ${name}</a>` : `Ride with ${name}`}</h3>${statusTag(s)}</div>
    <p class="when">${r ? `${fmtDay(start(q))}, ${fmtTime(at(r, q.stop))} at ${STOPS[q.stop].name}${q.drop != null ? ` to ${STOPS[q.drop].name}` : ''}, ₹${fare(r, q.stop, q.drop)}` : fmtDay(start(q))}</p>${body}</div>`;
}
function riderPanel(q, r) {
  const full = r.taken >= r.seats;
  const body = q.status === 'pending' ? `<div class="actions">${full ? '<p>No seats left.</p>' : `<button type="button" class="btn" data-act="accept" data-id="${q.id}">Accept</button>`}<button type="button" class="btn plain" data-act="decline" data-id="${q.id}">Decline</button></div>`
    : q.status === 'invited' ? `<div class="actions"><p>${esc(q.riderName)} hasn't answered yet.</p><button type="button" class="btn plain" data-act="decline" data-id="${q.id}">Take back the offer</button></div>`
    : contactBox(q) + `<div class="actions">${lostLink(q)}${gone(r) ? '' : `<button type="button" class="btn danger" data-act="decline" data-id="${q.id}">Remove from ride</button>`}</div>${rateBox(q)}`;
  return `<div class="panel"><div class="sign-row">${person(q.rider, q.riderName)}${statusTag(q.status)}</div><p>${fmtTime(at(r, q.stop))} at ${STOPS[q.stop].name}${q.drop != null ? ` to ${STOPS[q.drop].name}, ₹${fare(r, q.stop, q.drop)}` : ''}</p>${body}</div>${safety(q.rider, q.riderName, q.rideId)}`;
}

/* ---------- chats ---------- */
function messages(k, driver) {
  const list = shown(k);
  return list.length ? list.map(m => `<li class="${m.by === user.uid ? 'me' : ''}"><span class="soft"><strong>${m.by === user.uid ? 'You' : esc(m.name)}</strong>${m.by === driver ? ' (driver)' : ''}, ${fmtTime(m.createdAt.toDate())}</span><p>${esc(m.text)}</p></li>`).join('')
    : `<li class="none soft">${feed.has(k) ? 'No messages yet. Say hello and agree where to meet.' : 'Loading messages…'}</li>`;
}
const chatBox = (k, driver) => `<div class="panel chat"><ul id="msgs" data-key="${k}" data-driver="${esc(driver)}" role="log" aria-label="Messages" tabindex="0">${messages(k, driver)}</ul>
  <form data-form="message" data-key="${k}" novalidate><label class="sr" for="msg">Message</label><div class="say"><input id="msg" name="text" type="text" maxlength="300" autocomplete="off" placeholder="Type a message"><button class="btn">Send</button></div>${error}</form></div>`;
const toTrips = '<a class="back" href="#/trips">Back to My trips</a>';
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
  const r = rideBy(id), driving = r?.driver === user.uid, on = r && chatOn(r) && (driving ? r.taken > 0 : accepted().some(q => q.rideId === id && q.rider === user.uid));
  if (!on) return closed('Ride chats are for the driver and accepted riders, and close 1 hour after the expected arrival.');
  return `${toTrips}<h1>Ride chat</h1><p>${fmtDay(start(r))}, ${fmtTime(start(r))} to ${ends(r)[1]}, with <span id="with">${withNames(id)}</span></p>
    <p class="soft">${r.vehicle === 'car' ? 'The driver and everyone with a seat can read this. ' : ''}It closes at ${fmtTime(chatEnds(r))}. There are no phone alerts, so check back before you leave.</p>
    ${chatBox('chat/' + id, r.driver)}<div id="others">${reportAll(id)}</div>`;
}
function lostPage(id) {
  const q = accepted().find(x => x.id === id), r = q && rideBy(q.rideId);
  if (!q || !canLost(q)) return closed('Lost item chats open after the ride and close 2 days after it started.');
  const [who, name] = other(q);
  return `${toTrips}<h1>Lost something?</h1><p>Private chat with ${esc(name)} about ${fmtDay(start(q))}, ${fmtTime(start(q))} to ${ends(r)[1]}.</p>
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
  const list = reportAll(id);
  if (others.drawn !== list && !$('details[open]', others)) others.innerHTML = others.drawn = list;
}
const nextWeek = r => new Date(+start(r) + 7 * 24 * HOUR);
const canRepeat = r => !isNow(r) && nextWeek(r) > new Date() && +nextWeek(r) < Date.now() + 9 * 24 * HOUR && !myRides.some(x => x.status === 'open' && +start(x) === +nextWeek(r));
function tripsPage() {
  const soonFirst = (a, b) => gone(a) - gone(b) || (gone(a) ? start(b) - start(a) : start(a) - start(b));
  const recent = x => start(x) > Date.now() - 14 * 24 * HOUR;
  const mine = myRides.filter(r => r.status === 'open' && recent(r)).sort(soonFirst), my = asked.filter(recent).sort(soonFirst);
  return `<h1>My trips</h1>
  <div class="cols even"><section><h2>Seats you asked for</h2>${my.length ? my.map(askedPanel).join('') : '<div class="empty"><p>You haven\'t asked for a seat yet.</p><a class="btn" href="#/find">Find a ride</a></div>'}</section>
  <section><h2>Rides you offer</h2>${mine.length ? mine.map(r => {
    const reqs = incoming.filter(q => q.rideId === r.id && (q.status === 'accepted' || (['pending', 'invited'].includes(q.status) && !gone(r))));
    return `<section class="mine"><h3><a href="#/ride/${r.id}">${fmtDay(start(r))}, ${fmtTime(start(r))} to ${ends(r)[1]}</a></h3><p class="soft">${kind(r)}, ${r.taken} of ${r.seats} seats taken${isNow(r) ? '' : `, ₹${r.cost}`}</p>${r.taken > 0 && chatOn(r) ? `<p>${chatLink('chat/' + r.id, 'Open ride chat')}</p>` : ''}
      ${reqs.map(q => riderPanel(q, r)).join('') || `<p>${gone(r) ? 'Nobody joined.' : 'No requests yet.'}</p>`}
      ${gone(r) ? '' : `<div class="actions">${isNow(r) ? '' : `<a class="btn plain" href="#/edit/${r.id}">Edit</a>`}<button type="button" class="btn danger" data-act="cancelRide" data-id="${r.id}">Cancel ride</button></div>`}${canRepeat(r) ? `<p><button type="button" class="linkish" data-act="repeat" data-id="${r.id}">${icon('repeat')}Offer again on ${fmtDay(nextWeek(r))}</button></p>` : ''}</section>`;
  }).join('') : '<div class="empty"><p>You aren\'t offering any rides.</p><a class="btn plain" href="#/post">Offer a ride</a></div>'}</section></div>`;
}
/* ---------- Ride now ---------- */
const onTrip = () => asked.find(q => q.drop != null && q.status === 'accepted' && statusOf(q) === 'accepted' && !gone(q));
const myNow = () => myRides.find(r => isNow(r) && r.status === 'open' && !gone(r));
const fresh = w => w.createdAt.toMillis() > Date.now() - HOUR / 2;
const myWant = () => wanted.find(w => w.id === user.uid && fresh(w));
const covers = (r, a, b) => r.from < r.to ? r.from <= a && a < b && b <= r.to : r.from >= a && a > b && b >= r.to;
const inMin = d => { const m = Math.round((d - Date.now()) / 6e4); return m < 1 ? 'now' : `in about ${m} min`; };
const allStops = sel => STOPS.map((s, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${s.name}</option>`).join('');
// The form is only redrawn when one of these changes, so live updates never wipe what someone is choosing.
const nowKey = () => [N.mode, myNow()?.id, myWant()?.id, onTrip()?.id].join();

function nowPage() {
  const drive = N.mode === 'drive', busy = drive ? myNow() : onTrip() || myWant(), f = N.form();
  return `<div class="find" id="now" data-key="${nowKey()}"><div class="search"><div class="sign"><div><h1><span class="to">Ride now</span></h1>
    <div class="modes" role="group" aria-label="What do you need?">${chip('nowMode', 'ride', !drive, 'I need a ride')}${chip('nowMode', 'drive', drive, 'I\'m driving')}</div>
    ${busy ? '' : `<div class="fromto"><div class="stop-pick"><label for="n-from">${drive ? 'Starting at' : 'Pick me up at'}</label><select id="n-from">${allStops(N.from)}</select></div>
    <div class="stop-pick"><label for="n-to">${drive ? 'Going to' : 'Drop me at'}</label><select id="n-to">${allStops(N.to)}</select></div>
    <button type="button" class="swap" data-act="nowSwap" aria-label="Swap the two stops">${icon('swap')}</button></div>`}</div></div>
    ${busy ? '' : drive ? `<form class="panel" data-form="leave" novalidate>
      <fieldset><legend>Leaving</legend><div class="choice four">${[[0, 'Now'], [10, '10 min'], [20, '20 min'], [30, '30 min']].map(([v, l]) => radio('leave', v, l, v === f.leave)).join('')}</div></fieldset>
      <fieldset><legend>Vehicle</legend><div class="choice">${radio('vehicle', 'car', 'Car', f.vehicle === 'car')}${radio('vehicle', 'bike', 'Bike', f.vehicle === 'bike')}</div></fieldset>
      ${field('model', 'Colour and model', 'text', `maxlength="40" placeholder="Grey Swift" value="${esc(f.model)}"`)}
      <div class="field" id="n-seats" ${f.vehicle === 'bike' ? 'hidden' : ''}><label for="seats">Free seats</label><select id="seats" name="seats">${[1, 2, 3, 4, 5, 6].map(n => `<option ${n === f.seats ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <label class="check" id="n-helmet" ${f.vehicle === 'bike' ? '' : 'hidden'}><input type="checkbox" name="helmet" ${f.helmet ? 'checked' : ''}> <span>I carry a spare helmet</span></label>
      <p class="soft" id="n-cost">${nowCost()}</p>
      ${error}<button class="btn wide">I'm leaving</button><p class="soft">Only for a trip you are already making. Don't use your phone while driving. Stop somewhere safe to answer riders.</p></form>`
    : `<div class="panel"><button type="button" class="btn wide" data-act="want">Tell drivers I need a ride</button><p class="soft">Signed-in members see your name and these two stops for 30 minutes, never your number. Wait somewhere safe and public.</p></div>`}
    </div><div class="results" id="live">${liveList()}</div></div>`;
}
function nowCost() {
  const f = N.form(), share = N.from === N.to ? 0 : fare({ cost: maxCost(f.vehicle, f.seats), from: 0 }, N.from, N.to);
  return share ? `A rider pays you ₹${share} for this whole trip, less for a shorter part. It is worked out from the distance in travel minutes, so it stays cost sharing.` : 'Choose two different stops.';
}
function liveList() {
  const drive = N.mode === 'drive', going = rides.filter(r => isNow(r) && !gone(r) && !isBlocked(r.driver) && r.driver !== user.uid), waiting = wanted.filter(w => fresh(w) && w.id !== user.uid && !isBlocked(w.id));
  if (drive) {
    const my = myNow(), way = my || N, reqs = my ? incoming.filter(q => q.rideId === my.id && ['pending', 'accepted', 'invited'].includes(q.status)) : [];
    const near = waiting.filter(w => covers(way, w.from, w.to) && !reqs.some(q => q.rider === w.id) && (!my || at(my, w.from) > new Date()));
    return `${my ? `<section class="mine first"><h2>You are live</h2><p>${STOPS[my.from].name} to ${STOPS[my.to].name}, ${start(my) > new Date() ? 'leaving' : 'left'} ${fmtTime(start(my))}. ${my.taken} of ${my.seats} ${my.seats === 1 ? 'seat' : 'seats'} taken.</p><p class="soft">Riders can join until ${fmtTime(closes(my))}. Keep this page open, as there are no phone alerts. Don't use your phone while driving.</p>
        ${my.taken > 0 ? `<p>${chatLink('chat/' + my.id, 'Open ride chat')}</p>` : ''}${reqs.map(q => riderPanel(q, my)).join('')}
        <div class="actions"><button type="button" class="btn danger" data-act="cancelRide" data-id="${my.id}">Cancel this ride</button></div></section>` : ''}
      <h2>${near.length} ${near.length === 1 ? 'person needs' : 'people need'} a ride on your way</h2>
      ${near.length ? `<ul class="board">${near.map(w => `<li class="ride">${person(w.id, w.riderName)}<span class="right"><span class="cost">₹${fare(my || { cost: maxCost(N.form().vehicle, N.form().seats), from: 0 }, w.from, w.to)}</span></span>
        <div class="wide"><p>${STOPS[w.from].name} to ${STOPS[w.to].name}</p><p class="soft">Asked at ${fmtTime(w.createdAt.toDate())}${my ? `. You reach the pickup ${inMin(at(my, w.from))}` : ''}</p></div>
        ${my ? (my.taken < my.seats ? `<button type="button" class="btn wide" data-act="offerSeat" data-id="${w.id}">Offer a seat</button>` : '<p class="soft wide">Your seats are full.</p>') : ''}</li>`).join('')}</ul>${my ? '' : '<p class="soft after">Tap "I\'m leaving" first, then you can offer them a seat.</p>'}`
      : `<div class="empty">${icon('person')}<h3>Nobody is waiting on this way yet</h3><p>${my ? 'Riders who need this trip can see you now and ask for a seat.' : 'Say you are leaving, and riders on your way will see you.'}</p></div>`}${elsewhere(waiting.length - near.length, 'rider is waiting', 'riders are waiting')}`;
  }
  const trip = onTrip(), want = myWant(), from = want?.from ?? N.from, to = want?.to ?? N.to;
  if (trip) return `<h2>Your ride</h2>${askedPanel(trip)}`;
  const offers = asked.filter(q => q.status === 'invited' && statusOf(q) === 'invited' && !gone(q) && !isBlocked(q.driver));
  const list = from === to ? [] : going.filter(r => covers(r, from, to) && at(r, from) > new Date() && !offers.some(q => q.rideId === r.id)).sort((a, b) => at(a, from) - at(b, from));
  return `${want ? `<section class="mine first"><h2>Drivers can see you</h2><p>${STOPS[from].name} to ${STOPS[to].name}, until ${fmtTime(new Date(want.createdAt.toMillis() + HOUR / 2))}.</p><p class="soft">Keep this page open, as there are no phone alerts.</p><div class="actions"><button type="button" class="btn danger" data-act="unwant">Stop asking</button></div></section>` : ''}
    ${offers.map(askedPanel).join('')}
    <h2>${from === to ? 'Choose two different stops' : `${list.length} ${list.length === 1 ? 'driver' : 'drivers'} going your way`}</h2>
    ${list.length ? `<ul class="board">${list.map(r => {
      const q = asked.find(x => x.rideId === r.id), left = r.seats - r.taken;
      return `<li class="ride">${leg(at(r, from), STOPS[from].name, at(r, to), STOPS[to].name)}<span class="right"><span class="cost">₹${fare(r, from, to)}</span><span class="soft">${left > 0 ? `${left} ${left === 1 ? 'seat' : 'seats'} left` : 'Full'}</span></span>
        <span class="who">${avatar(r.driverName)}<span><a href="#/ride/${r.id}"><strong>${esc(r.driverName)}</strong></a> ${rating(r.driver)}<br><span class="soft">${icon(r.vehicle)}${kind(r)}, ${esc(r.model)}${r.vehicle === 'bike' ? r.helmet ? ', spare helmet' : ', bring a helmet' : ''}</span><br>At your stop ${inMin(at(r, from))}</span></span>
        ${q && q.status !== 'cancelled' ? `<div class="wide sign-row">${statusTag(statusOf(q))}${q.status === 'pending' ? `<button type="button" class="btn danger" data-act="cancel" data-id="${q.id}">Cancel request</button>` : ''}</div>`
        : left > 0 ? `<button type="button" class="btn wide" data-act="askNow" data-id="${r.id}" data-from="${from}" data-to="${to}">Ask for a seat</button>` : ''}</li>`;
    }).join('')}</ul>` : from === to ? '' : `<div class="empty">${icon('road')}<h3>No driver is going your way right now</h3><p>${want ? 'We will show a driver here as soon as one starts.' : 'Tell drivers you need a ride, and anyone starting in the next 30 minutes will see you.'}</p><a href="#/find">See planned rides</a></div>`}${elsewhere(going.length - list.length - offers.length, 'driver is live', 'drivers are live')}`;
}
const elsewhere = (n, one, many) => n > 0 ? `<p class="soft after">${n} other ${n === 1 ? one : many} on this road, but not on this way.</p>` : '';
function drawLive() {
  const box = $('#live'); if (!box) return;
  const html = liveList();
  if (box.drawn !== html && !$('details[open]', box)) box.innerHTML = box.drawn = html;
}
// A post that has run out, or that got its ride, is taken down by its owner's app.
function tidyNow() {
  const mine = wanted.find(w => w.id === user?.uid);
  if (mine && !tidyNow.busy && (!fresh(mine) || onTrip())) { tidyNow.busy = true; D.deleteDoc(ref('wanted', user.uid)).catch(console.error).finally(() => tidyNow.busy = false); }
}

function postPage() {
  return `<div class="slim"><h1>Offer a ride</h1><p class="soft">Share a seat on a trip you are already making. Leaving in the next 30 minutes? <a href="#/now">Use Ride now</a>.</p>
  <form class="panel" data-form="post" novalidate>
    <fieldset><legend>Going to</legend><div class="choice">${radio('dir', 'out', 'Adibatla', true)}${radio('dir', 'back', 'LB Nagar')}</div></fieldset>
    <fieldset><legend>Vehicle</legend><div class="choice">${radio('vehicle', 'car', 'Car', true)}${radio('vehicle', 'bike', 'Bike')}</div></fieldset>
    ${field('model', 'Colour and model', 'text', 'maxlength="40" placeholder="Grey Swift"')}
    <div class="two"><div class="field"><label for="p-home" id="l-home">You start at</label><select id="p-home" name="home">${stopOptions(profile.stop)}</select></div>${field('time', 'You leave at', 'time', 'value="08:30"')}</div>
    <fieldset><legend>Days</legend><div class="choice week">${week().map(d => radio('days', dayKey(d), `${fmtDay(d, { weekday: 'short' })}<small>${fmtDay(d, { day: 'numeric' })}</small>`, false, 'checkbox')).join('')}</div></fieldset>
    <div class="two"><div class="field" id="f-seats"><label for="seats">Free seats</label><select id="seats" name="seats"><option>1</option><option>2</option><option selected>3</option><option>4</option><option>5</option><option>6</option></select></div>${field('cost', 'Cost per seat (₹)', 'number', 'inputmode="numeric" min="0" step="1" value="50"')}</div>
    <p class="soft" id="h-cost"></p>
    <label class="check" id="f-helmet"><input type="checkbox" name="helmet"> <span>I carry a spare helmet</span></label>
    ${field('further', '<span id="l-further">Going further to</span> (optional)', 'text', `maxlength="60" placeholder="Dilsukhnagar, Koti" value="${esc('')}"`, 'The cost covers LB Nagar to Adibatla only. Agree any extra petrol share with your rider before the trip.')}
    ${field('note', 'Note (optional)', 'text', 'maxlength="120" placeholder="Where to meet"', 'All members can read this, so leave out your phone number.')}
    ${error}<button class="btn wide">Offer this ride</button></form></div>`;
}
function editPage(id) {
  const r = myRides.find(x => x.id === id);
  if (!r || r.status !== 'open' || gone(r) || isNow(r)) return '<a class="back" href="#/trips">Back to My trips</a><div class="empty"><h1>This ride can\'t be edited</h1></div>';
  return `<a class="back" href="#/trips">Back to My trips</a><h1>Edit ride</h1><p>${fmtDay(start(r))}, ${fmtTime(start(r))} to ${ends(r)[1]}, ₹${r.cost}</p>
  <form class="panel" data-form="edit" data-id="${id}" novalidate>${field('model', 'Colour and model', 'text', `maxlength="40" value="${esc(r.model)}"`)}
    ${r.vehicle === 'car' ? `<div class="field"><label for="seats">Total seats offered</label><select id="seats" name="seats">${[1, 2, 3, 4, 5, 6].filter(n => n >= r.taken && (n <= 4 || r.cost <= MAX_COST.bigCar)).map(n => `<option ${n === r.seats ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`
      : `<label class="check"><input type="checkbox" name="helmet" ${r.helmet ? 'checked' : ''}> <span>I carry a spare helmet</span></label>`}
    ${r.home === 0 ? `${field('further', `${furtherLabel(r.dir)} (optional)`, 'text', `maxlength="60" placeholder="Dilsukhnagar, Koti" value="${esc(r.further)}"`, 'The cost covers LB Nagar to Adibatla only. Agree any extra petrol share with your rider before the trip.')}` : ''}
    ${field('note', 'Note (optional)', 'text', `maxlength="120" value="${esc(r.note)}"`)}
    <p class="soft">To change the time, stop or cost, cancel this ride and offer a new one. That way riders never get a different deal from the one they asked for.</p>
    ${error}<button class="btn wide">Save changes</button></form>`;
}
const usesPassword = () => user.providerData.some(p => p.providerId === 'password');
const accountPage = () => `<h1 class="sr">Account</h1>
  <div class="profile">${avatar(profile.name, true)}<div><h2>${esc(profile.name)}</h2><p>${rating(user.uid)}</p><p class="soft">${esc(user.email)}<br>Member since ${fmtDay(profile.createdAt?.toDate?.() ?? new Date(), { month: 'long', year: 'numeric' })}</p></div></div>
  <div class="cols"><div><h2>Your details</h2>${profileForm(profile, false)}</div>
  <div><section><h2>More</h2><div class="menu">${admin ? `<a href="#/stats">${icon('road')}Weekly count</a>` : ''}<a href="#/privacy">${icon('shield')}Privacy and safety</a><button type="button" data-act="signout">${icon('out')}Sign out</button></div></section>
  ${blocks.length ? `<section><h2>People you blocked</h2>${blocks.map(b => `<div class="panel sign-row"><span>${esc([...asked, ...incoming].flatMap(q => [[q.driver, q.driverName], [q.rider, q.riderName]]).find(x => x[0] === b.who)?.[1] || 'Member')}</span><button type="button" class="btn plain" data-act="unblock" data-id="${b.id}">Unblock</button></div>`).join('')}</section>` : ''}
  <details class="panel"><summary>Delete my account</summary><form data-form="delete" novalidate>
    <p>This cancels your upcoming rides and seats, then deletes your profile, rides and requests. It can't be undone.</p>
    ${usesPassword() ? field('delpass', 'Your password', 'password', 'autocomplete="current-password"') : '<p>Google will ask you to confirm it\'s you.</p>'}
    ${error}<button class="btn danger">Delete my account</button></form></details></div></div>`;

/* ---------- weekly count, organisers only ---------- */
// Weeks run Monday to Sunday in India time, and a ride counts in the week it runs.
async function loadStats() {
  stats = { loading: true };
  try {
    const today = dayKey(new Date()), DAY = 24 * HOUR, monday = +new Date(`${today}T00:00:00+05:30`) - (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7 * DAY;
    const between = name => D.getDocs(D.query(col(name), D.where('startsAt', '>=', D.Timestamp.fromMillis(monday - 28 * DAY)), D.where('startsAt', '<', D.Timestamp.fromMillis(monday + 7 * DAY)))).then(s => s.docs.map(d => d.data()));
    const [allRides, allReqs] = await Promise.all([between('rides'), between('requests')]);
    stats = { weeks: [0, 1, 2, 3, 4].map(n => {
      const from = monday - n * 7 * DAY, inWeek = x => +start(x) >= from && +start(x) < from + 7 * DAY;
      const r = allRides.filter(x => inWeek(x) && x.status === 'open'), q = allReqs.filter(inWeek);
      return { from: new Date(from), offered: r.length, accepted: q.filter(x => x.status === 'accepted').length,
        shared: r.filter(x => gone(x) && x.taken > 0).length, active: new Set([...r.map(x => x.driver), ...q.map(x => x.rider)]).size };
    }) };
  } catch (e) { console.error(e); stats = { failed: true }; }
  if (location.hash.startsWith('#/stats')) render();
}
function statsPage() {
  const back = '<a class="back" href="#/account">Back to Account</a><h1>Weekly count</h1>';
  if (!admin) return `${back}<div class="empty"><p>Only the organiser can see this page.</p><p class="soft">Your member ID: <code>${esc(user.uid)}</code></p></div>`;
  if (!stats) loadStats();
  if (stats.loading) return `${back}<p class="soft">Counting…</p>`;
  if (stats.failed) return `${back}<div class="empty"><p>Could not load the count.</p><button type="button" class="btn plain" data-act="recount">Try again</button></div>`;
  const d = x => fmtDay(x, { day: 'numeric', month: 'short' });
  return `${back}<div class="panel"><table class="counts"><thead><tr><th scope="col">Week from</th><th scope="col">Rides offered</th><th scope="col">Seats accepted</th><th scope="col">Rides shared</th><th scope="col">Active members</th></tr></thead>
    <tbody>${stats.weeks.map((w, i) => `<tr><th scope="row">${i ? d(w.from) : 'This week'}</th><td>${w.offered}</td><td>${w.accepted}</td><td>${w.shared}</td><td>${w.active}</td></tr>`).join('')}</tbody></table>
    <button type="button" class="btn plain" data-act="recount">Count again</button></div>
  <div class="prose"><p class="soft">Weeks run Monday to Sunday. Cancelled rides are left out. This week includes rides still to come.</p>
  <p class="soft"><strong>Rides shared</strong> left with at least one accepted rider. The app can't confirm that people actually travelled.</p>
  <p class="soft"><strong>Active members</strong> offered a ride or asked for a seat that week. Deleted accounts drop out of past weeks.</p></div>`;
}
const privacyPage = () => `<div class="prose"><a class="back" href="#/${user ? 'find' : ''}">Back</a><h1>Privacy and safety</h1>
  <p>This is a small trial for people travelling on the road between LB Nagar and Adibatla. It is not a taxi service and is not connected to any employer.</p>
  <h2>What we store</h2><ul><li>Your email, name, mobile number, optional UPI ID and usual stop</li><li>Rides you offer, seats you ask for, and "I need a ride" posts</li><li>Chat messages, ratings, people you block, and reports you send</li></ul>
  <h2>Who can see it</h2><ul><li><strong>All signed-in members:</strong> your name, your average rating and the details of rides you offer, including the stops and time of a live ride.</li><li><strong>If you tap Tell drivers I need a ride:</strong> every signed-in member can see your name and the two stops you chose for 30 minutes, including someone you blocked. They can't offer you a seat or message you. We use the stops you choose, not your phone's location.</li><li><strong>A driver and a rider they accept:</strong> the rider sees the driver's UPI ID. Each sees the other's mobile number only if its owner taps Share my number. The app hides both again two days after the ride, or if the seat is cancelled. Someone may still have saved them.</li><li><strong>Ride chat:</strong> the driver and every accepted rider on that ride, including messages sent before they joined. It closes 1 hour after the expected arrival.</li><li><strong>Lost item chat:</strong> only that rider and driver, until 2 days after the ride started.</li><li><strong>The organiser:</strong> can see stored data, including chats, to run the trial and look into reports. If you report a lost item, we may call or email you about it.</li></ul>
  <p>Data is stored with Google Firebase, with the database in Mumbai. We don't sell it or use it for ads.</p>
  <h2>Deleting your data</h2><p>Open Account, then Delete my account. This removes your login, profile, rides, requests, "I need a ride" post, messages and block list. Until then, closed chats are hidden from members but stay stored. An old "I need a ride" post stays stored until you next open the app. Ratings you gave others stay, without your name. Reports are kept so the organiser can act on them.</p>
  <h2>Stay safe</h2><ul><li>We check email addresses, not identity, driving licences or insurance. Check these yourself.</li><li>Match the vehicle and the person before you get in, and tell someone your trip.</li><li>Always wear a helmet on a bike and a seat belt in a car.</li><li>Pay only your share of the cost, and never share an OTP or UPI PIN.</li><li>In an emergency, call 112.</li></ul>
  <h2>Contact us</h2><p><a href="https://docs.google.com/forms/d/e/1FAIpQLSf5XH9nvq8C1sdfW0qli-xMZK4OIeT_RVnFNqsGV2Gc1DRPIA/viewform?usp=pp_url&amp;entry.1445519483=Question+or+problem:+" target="_blank" rel="noopener">Send a message with our Google Form</a>. Write it in the box that starts with "Question or problem". The form also asks a few short questions about your travel.</p><p>For a reply, add your WhatsApp number at the end of the form. Only the organiser sees it.</p></div>`;

/* ---------- drawing ---------- */
const PAGES = { find: findPage, now: nowPage, ride: ridePage, post: postPage, edit: editPage, trips: tripsPage, chat: chatPage, lost: lostPage, account: accountPage, stats: statsPage };
let ready = false, drawn = '';
function render(moved) {
  const [name, ...args] = location.hash.replace(/^#\//, '').split('/').filter(Boolean);
  const signedUp = user && user.emailVerified && profile;
  const page = PAGES[name] ? name : 'find', keep = document.activeElement?.id;
  let html;
  if (name === 'privacy') html = privacyPage();
  else if (!ready) html = '<p class="soft">Loading…</p>';
  else if (!user) html = signInPage();
  else if (!user.emailVerified) html = verifyPage();
  else if (profile === undefined) html = '<p class="soft">Loading…</p>';
  else if (!profile) html = `<h1>Set up your profile</h1>${profileForm({}, true)}<button type="button" class="linkish" data-act="signout">Sign out</button>`;
  else html = PAGES[page](...args);
  $('#app').innerHTML = html; drawn = signedUp && name !== 'privacy' ? page : '';
  $('.tabs').hidden = !signedUp; document.body.dataset.page = name === 'privacy' ? 'privacy' : drawn || (ready && !user ? 'welcome' : 'setup');
  const tab = { ride: 'find', edit: 'trips', chat: 'trips', lost: 'trips', stats: 'account' }[page] || page;
  document.querySelectorAll('.tabs a').forEach(a => signedUp && name !== 'privacy' && a.getAttribute('href') === '#/' + tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  drawMessages(); badge();
  const form = $('[data-form=post]'); if (form) syncPost(form);
  if (moved) { scrollTo(0, 0); $('#app').focus({ preventScroll: true }); }
  else if (keep) document.getElementById(keep)?.focus({ preventScroll: true });
}
// New data arrived: redraw, unless that would wipe something being typed.
function refresh() {
  syncFeeds(); if (profile) tidyNow();
  if (drawn === 'now' && $('#now')?.dataset.key === nowKey()) { drawLive(); badge(); return; }
  const k = $('#msgs')?.dataset.key;
  if (k && feeds.has(k)) { drawMessages(); badge(); return; }
  if (['post', 'edit', 'account'].includes(drawn) || $('#app details[open]') || $('#app .stars input:checked') || document.activeElement?.id === 'rstop') {
    badge(); return;
  }
  render();
}
function syncPost(f) {
  const bike = f.vehicle.value === 'bike', back = f.dir.value === 'back';
  $('#f-seats').hidden = bike; $('#f-helmet').hidden = !bike;
  $('#l-home').textContent = back ? 'You finish at' : 'You start at';
  $('#l-further').textContent = furtherLabel(f.dir.value);
  const big = !bike && +f.seats.value > 4;
  $('#h-cost').textContent = `Up to ₹${maxCost(f.vehicle.value, +f.seats.value)} for a ${big ? 'car with 5 or 6 free seats' : f.vehicle.value}, so it stays cost sharing.`;
}
let timer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 4000); }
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
  const r = rideBy(id), qid = `${id}_${user.uid}`, old = asked.find(q => q.id === qid), b = D.writeBatch(db);
  if (old) b.update(reqRef(qid), { ...move('pending'), stop, ...(drop != null && { drop }) });
  else b.set(reqRef(qid), { rideId: id, rider: user.uid, riderName: profile.name, driver: r.driver, driverName: r.driverName, stop, ...(drop != null && { drop }), startsAt: r.startsAt, createdAt: now(), ...move('pending') });
  b.set(D.doc(reqRef(qid), 'private', 'rider'), { phone: '' }); // shared later, only if they choose to
  await b.commit();
}
// Changes a request and the ride's seat count together, so seats can't be double-booked.
function settle(q, status, step) {
  return D.runTransaction(db, async t => {
    const [rs, qs] = await Promise.all([t.get(ref('rides', q.rideId)), t.get(reqRef(q.id))]);
    if (!live(qs.data())) throw new Say('This request was already closed.');
    const was = qs.data().status, r = rs.data();
    if (status === 'accepted') {
      if (was === 'accepted') return;
      if (r.status !== 'open' || r.taken >= r.seats) throw new Say('No seats left on this ride.');
      if (q.driver === user.uid) t.set(D.doc(reqRef(q.id), 'private', 'driver'), { phone: '', upi: profile.upi });
      else t.set(D.doc(reqRef(q.id), 'private', 'rider'), { phone: '' });
    }
    t.update(reqRef(q.id), move(status));
    if (status === 'accepted' || was === 'accepted') t.update(rs.ref, { taken: r.taken + step });
  });
}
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
  const mine = async (name, f) => (await D.getDocs(D.query(col(name), D.where(f, '==', user.uid)))).docs;
  const clear = async q => Promise.all((await D.getDocs(q)).docs.map(m => D.deleteDoc(m.ref)));
  const wipe = async q => { await clear(D.collection(q.ref, 'lost')); const b = D.writeBatch(db); b.delete(D.doc(q.ref, 'private', 'rider')); b.delete(D.doc(q.ref, 'private', 'driver')); b.delete(q.ref); return b.commit(); };
  for (const q of await mine('requests', 'rider')) {
    const gone = !(await D.getDoc(ref('rides', q.data().rideId))).exists();
    if (live(q.data()) && !gone) await settle({ id: q.id, ...q.data() }, 'cancelled', -1);
    await clear(D.query(D.collection(db, 'rides', q.data().rideId, 'messages'), D.where('by', '==', user.uid)));
    await wipe(q);
  }
  const rides = await mine('rides', 'driver');
  for (const r of rides) if (r.data().status === 'open') await D.updateDoc(r.ref, { status: 'cancelled' });
  for (const q of await mine('requests', 'driver')) await wipe(q);
  for (const r of rides) { await clear(D.collection(r.ref, 'messages')); await D.deleteDoc(r.ref); }
  for (const b of await mine('blocks', 'by')) await D.deleteDoc(b.ref);
  await D.deleteDoc(ref('wanted', user.uid));
  const last = D.writeBatch(db); last.delete(ref('users', user.uid)); last.delete(ref('scores', user.uid)); await last.commit();
  await A.deleteUser(user);
}

const acts = {
  recount() { stats = null; render(); },
  mode() { joining = !joining; render(); },
  swap() { F.dir = F.dir === 'out' ? 'back' : 'out'; F.date = null; render(); },
  date(d) { F.date = d.val; render(); },
  vehicle(d) { F.vehicle = d.val; render(); },
  nowMode(d) { N.mode = d.val; render(); },
  nowSwap() { [N.from, N.to] = [N.to, N.from]; render(); },
};
const slow = {
  google: () => A.signInWithPopup(auth, new A.GoogleAuthProvider()),
  async signout() { await A.signOut(auth); go('#/find'); },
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
  async request(d) { await requestSeat(d.id, +$('#rstop').value); document.activeElement?.blur(); render(); toast(`Request sent to ${rideBy(d.id).driverName}`); },
  async cancel(d) { await settle(asked.find(q => q.id === d.id), 'cancelled', -1); toast('Cancelled'); },
  async want() {
    if (N.from === N.to) throw new Say('Choose two different stops.');
    await D.setDoc(ref('wanted', user.uid), { rider: user.uid, riderName: profile.name, from: N.from, to: N.to, createdAt: now() });
    toast('Drivers can see you for 30 minutes');
  },
  async unwant() { await D.deleteDoc(ref('wanted', user.uid)); toast('Drivers can\'t see you any more'); },
  // One live request at a time, so two drivers never both stop for the same person.
  async askNow(d) {
    if (asked.some(q => q.drop != null && q.status === 'pending' && statusOf(q) === 'pending' && !gone(q))) throw new Say('You are waiting for another driver. Cancel that request first.');
    await requestSeat(d.id, +d.from, +d.to); toast(`Request sent to ${rideBy(d.id).driverName}`);
  },
  async take(d) {
    if (onTrip()) throw new Say('You already have a ride. Give up that seat first.');
    const q = asked.find(x => x.id === d.id);
    await settle(q, 'accepted', 1);
    toast('Seat taken. You can now chat.');
    for (const x of asked.filter(x => x.id !== q.id && x.drop != null && ['pending', 'invited'].includes(x.status) && statusOf(x) === x.status)) await settle(x, 'cancelled', -1);
  },
  async offerSeat(d) {
    const r = myNow(), w = wanted.find(x => x.id === d.id), id = `${r?.id}_${w?.id}`;
    if (!r || !w) throw new Say('That post has just ended.');
    const b = D.writeBatch(db);
    b.set(reqRef(id), { rideId: r.id, rider: w.id, riderName: w.riderName, driver: user.uid, driverName: profile.name, stop: w.from, drop: w.to, startsAt: r.startsAt, createdAt: now(), ...move('invited') });
    b.set(D.doc(reqRef(id), 'private', 'driver'), { phone: '', upi: profile.upi });
    await b.commit(); toast(`Seat offered to ${w.riderName}`);
  },
  async accept(d) { await settle(incoming.find(q => q.id === d.id), 'accepted', 1); toast('Accepted. You can now chat.'); },
  async share(d) {
    const q = accepted().find(x => x.id === d.id), phone = d.on ? profile.phone : '', driving = q.driver === user.uid;
    await D.setDoc(D.doc(reqRef(q.id), 'private', driving ? 'driver' : 'rider'), driving ? { phone, upi: profile.upi } : { phone });
    toast(d.on ? `${other(q)[1]} can now see your number` : 'Your number is hidden');
  },
  async shareTrip(d) {
    const q = asked.find(x => x.id === d.id), r = rideBy(q.rideId), out = r.dir === 'out', stop = STOPS[q.stop].name;
    const text = `I'm on a shared ride to ${q.drop != null ? STOPS[q.drop].name : ends(r)[1]} on ${fmtDay(start(r))}. ${q.drop != null ? `Pickup at ${stop}, ${fmtTime(at(r, q.stop))}. Reaching ${STOPS[q.drop].name}` : out ? `Pickup at ${stop}, ${fmtTime(at(r, q.stop))}. Reaching Adibatla` : `Leaving Adibatla at ${fmtTime(start(r))}. Reaching ${stop}`} about ${fmtTime(q.drop != null ? at(r, q.drop) : out ? arrives(r) : at(r, q.stop))}. Driver: ${r.driverName}. ${kind(r)}: ${r.model}.`;
    if (navigator.share) await navigator.share({ text }).catch(e => { if (e.name !== 'AbortError') throw e; });
    else { await navigator.clipboard.writeText(text); toast('Trip details copied. Paste them in a message.'); }
  },
  async repeat(d) {
    const { model, dir, vehicle, home, seats, cost, helmet, note, further = '', ...r } = myRides.find(x => x.id === d.id), when = nextWeek(r);
    await D.setDoc(D.doc(col('rides')), { driver: user.uid, driverName: profile.name, dir, vehicle, model, home, startsAt: D.Timestamp.fromDate(when), seats, taken: 0, cost: Math.min(cost, maxCost(vehicle, seats)), helmet, note, further, status: 'open', createdAt: now() });
    toast(`Offered again for ${fmtDay(when)}`);
  },
  async decline(d) { await settle(incoming.find(q => q.id === d.id), 'declined', -1); toast('Done'); },
  async cancelRide(d) { if (confirm('Cancel this ride? Everyone who asked for a seat will see that it is cancelled.')) { await cancelRide(d.id); toast('Ride cancelled'); } },
  async block(d) { await block(d.who); render(true); toast('Blocked'); },
  async unblock(d) { await D.deleteDoc(ref('blocks', d.id)); blocks = blocks.filter(b => b.id !== d.id); render(); toast('Unblocked'); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  if (acts[b.dataset.act]) acts[b.dataset.act](b.dataset); else run(b, () => slow[b.dataset.act](b.dataset));
});
document.addEventListener('change', e => {
  if (e.target.id === 'fstop') { F.stop = +e.target.value; render(); }
  if (['n-from', 'n-to'].includes(e.target.id)) { N[e.target.id.slice(2)] = +e.target.value; drawLive(); if ($('#n-cost')) $('#n-cost').textContent = nowCost(); }
  const l = e.target.closest('[data-form=leave]');
  if (l) {
    N.set = { leave: +l.leave.value, vehicle: l.vehicle.value, model: l.model.value, seats: +l.seats.value, helmet: l.helmet.checked };
    $('#n-seats').hidden = l.vehicle.value === 'bike'; $('#n-helmet').hidden = l.vehicle.value !== 'bike'; $('#n-cost').textContent = nowCost(); drawLive();
  }
  const f = e.target.closest('[data-form=post]'); if (!f) return;
  if (e.target.name === 'dir') f.time.value = f.dir.value === 'back' ? '18:00' : '08:30';
  if (e.target.name === 'vehicle') f.cost.value = f.vehicle.value === 'bike' ? 30 : maxCost('car', +f.seats.value);
  if (e.target.name === 'seats') f.cost.value = Math.min(f.cost.value, maxCost(f.vehicle.value, +f.seats.value));
  syncPost(f);
});

const need = (ok, msg, el) => { if (!ok) { el?.focus(); throw new Say(msg); } };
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
    if (isNew) { await loadProfile(); go('#/find'); toast(`Welcome, ${name}`); } else { profile = p; toast('Saved'); }
  },
  async post(f, v) {
    const days = new FormData(f).getAll('days'), cost = Number(v.cost), max = maxCost(v.vehicle, +v.seats), bike = v.vehicle === 'bike';
    need(v.model.trim(), 'Add the colour and model so riders can spot you.', f.model);
    need(v.time, 'Add the time you leave.', f.time);
    need(days.length, 'Pick at least one day.', $('[name=days]', f));
    need(v.cost !== '' && Number.isInteger(cost) && cost >= 0 && cost <= max, `Cost per seat must be a whole number from ₹0 to ₹${max}.`, f.cost);
    const further = v.further.trim();
    need(!further || v.home === '0', `To add a place beyond LB Nagar, choose LB Nagar Metro as where you ${v.dir === 'back' ? 'finish' : 'start'}.`, f.elements.home);
    const starts = days.map(d => new Date(`${d}T${v.time}:00+05:30`));
    need(starts.every(d => d > new Date()), 'That time has already passed today. Untick today or change the time.', f.time);
    need(!starts.some(d => myRides.some(r => r.status === 'open' && +start(r) === +d)), 'You already offer a ride at that time.', f.time);
    const b = D.writeBatch(db);
    for (const d of starts) b.set(D.doc(col('rides')), { driver: user.uid, driverName: profile.name, dir: v.dir, vehicle: v.vehicle, model: v.model.trim(), home: +v.home, startsAt: D.Timestamp.fromDate(d), seats: bike ? 1 : +v.seats, taken: 0, cost, helmet: bike && !!v.helmet, note: v.note.trim(), further, status: 'open', createdAt: now() });
    await b.commit(); go('#/trips'); toast(days.length > 1 ? `${days.length} rides offered` : 'Ride offered');
  },
  async leave(f, v) {
    const bike = v.vehicle === 'bike', seats = bike ? 1 : +v.seats, { from, to } = N;
    need(from !== to, 'Choose two different stops.', $('#n-to'));
    need(v.model.trim(), 'Add the colour and model so riders can spot you.', f.model);
    need(!myNow(), 'You are already live.');
    await D.setDoc(D.doc(col('rides')), { driver: user.uid, driverName: profile.name, dir: from < to ? 'out' : 'back', vehicle: v.vehicle, model: v.model.trim(), home: Math.min(from, to), from, to, startsAt: D.Timestamp.fromMillis(Date.now() + v.leave * 6e4), seats, taken: 0, cost: maxCost(v.vehicle, seats), helmet: bike && !!v.helmet, note: '', status: 'open', createdAt: now() });
    N.set = {}; toast('You are live. Riders on your way can see you.');
  },
  async edit(f, v) {
    need(v.model.trim(), 'Add the colour and model.', f.model);
    const r = rideBy(f.dataset.id);
    await D.updateDoc(ref('rides', r.id), { model: v.model.trim(), note: v.note.trim(), further: (v.further ?? '').trim(), seats: v.seats ? +v.seats : r.seats, helmet: r.vehicle === 'bike' && !!v.helmet });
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
addEventListener('visibilitychange', () => { if (!document.hidden && user) { drawMessages(); badge(); } });

A.onAuthStateChanged(auth, async u => {
  stopListening(); user = u; ready = true; joining = false; render(true);
  if (!u?.emailVerified) return;
  try { await loadProfile(); render(true); } catch (e) { console.error(e); $('#app').innerHTML = '<div class="empty"><p>Could not load your account. Check your connection and refresh the page.</p></div>'; }
});
$('#local').hidden = !LOCAL;
