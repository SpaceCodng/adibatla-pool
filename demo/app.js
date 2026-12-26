'use strict';
const KEY = 'adibatla-pool-v1';
const LAST = STOPS.length - 1;
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- dates and times ---------- */
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const asDate = (s, mins = 0) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 0, mins); };
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const clock = m => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')}`;
const ampm = m => (Math.floor(m / 60) % 24 < 12 ? 'am' : 'pm');
const fullTime = m => `${clock(m)} ${ampm(m)}`;
const dayName = (s, o = { weekday: 'short', day: 'numeric', month: 'short' }) => asDate(s).toLocaleDateString('en-IN', o);
function workdays(count = 5, step = 1) {
  const out = [], d = new Date();
  if (step < 0) d.setDate(d.getDate() - 1);
  while (out.length < count) {
    if (d.getDay() % 6) out.push(iso(d));
    d.setDate(d.getDate() + step);
  }
  return out;
}

/* ---------- saved state ---------- */
function fresh() {
  const past = workdays(1, -1)[0];
  const next = workdays(6).find(d => asDate(d, toMin('08:15')) > new Date());
  return {
    me: 'kiran',
    rides: structuredClone(SAMPLE_RIDES),
    reqs: [
      { id: 'q1', ride: 'r1', date: past, rider: 'kiran', stop: 0, status: 'accepted' },
      { id: 'q2', ride: 'r3', date: next, rider: 'divya', stop: 2, status: 'accepted' },
      { id: 'q3', ride: 'r3', date: next, rider: 'joseph', stop: 3, status: 'pending' },
    ],
    blocks: [], reports: [], ratings: [],
  };
}
let S;
try { S = JSON.parse(localStorage.getItem(KEY)); } catch { /* unreadable: start fresh */ }
if (!S || !S.rides) S = fresh();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* still works until reload */ } };

const F = { dir: new Date().getHours() < 12 ? 'out' : 'back', stop: 0, vehicle: 'all', women: false, date: null };

/* ---------- rules ---------- */
const P = id => PEOPLE[id];
const rideBy = id => S.rides.find(r => r.id === id);
const isActive = q => q.status === 'pending' || q.status === 'accepted';
const startMin = r => toMin(r.time);
// Minute of the day the ride reaches a stop.
const minAt = (r, stop) => startMin(r) + (r.dir === 'out' ? STOPS[stop].min - STOPS[r.home].min : STOPS[LAST].min - STOPS[stop].min);
const hasLeft = (r, date) => asDate(date, startMin(r)) <= new Date();
const runsOn = (r, date) => !r.removed && r.days.includes(asDate(date).getDay());
const seatsLeft = (r, date) => r.seats - S.reqs.filter(q => q.ride === r.id && q.date === date && q.status === 'accepted').length;
const blocked = (a, b) => S.blocks.some(x => (x.by === a && x.who === b) || (x.by === b && x.who === a));
const canSee = r => r.driver === S.me || (!blocked(r.driver, S.me) && (!r.women || P(S.me).woman));
const myReq = (r, date) => S.reqs.find(q => q.ride === r.id && q.date === date && q.rider === S.me && isActive(q));
const upcoming = q => !hasLeft(rideBy(q.ride), q.date);
const ends = dir => dir === 'out' ? ['LB Nagar', 'Adibatla'] : ['Adibatla', 'LB Nagar'];
const vehicle = r => (r.vehicle === 'car' ? 'Car' : 'Bike');

function matches(date, dir = F.dir) {
  return S.rides
    .filter(r => r.dir === dir && runsOn(r, date) && !hasLeft(r, date) && canSee(r) && r.home <= F.stop
      && (F.vehicle === 'all' || r.vehicle === F.vehicle) && (!F.women || r.women))
    .sort((a, b) => minAt(a, F.stop) - minAt(b, F.stop));
}
function rating(id) {
  const mine = S.ratings.filter(x => x.who === id), p = P(id), n = p.n + mine.length;
  if (!n) return 'New, no ratings yet';
  return `${((p.stars * p.n + mine.reduce((a, x) => a + x.stars, 0)) / n).toFixed(1)} ★ from ${n} trips`;
}

/* ---------- pages ---------- */
const chip = (act, val, on, label) => `<button type="button" class="chip" id="c-${act}-${val}" data-act="${act}" data-val="${val}" aria-pressed="${on}">${label}</button>`;

function findPage() {
  const days = workdays();
  if (!days.includes(F.date)) F.date = days.find(d => S.rides.some(r => r.dir === F.dir && runsOn(r, d) && !hasLeft(r, d))) || days[0];
  const [from, to] = ends(F.dir), list = matches(F.date), today = iso(new Date());
  const out = F.dir === 'out';
  return `
  <div class="sign"><div>
    <div class="sign-row">
      <h1><span class="from">${from} to</span><span class="to">${to}</span></h1>
      <button type="button" class="swap" id="swap" data-act="swap">Swap</button>
    </div>
    <div class="stop-pick"><label for="stop">${out ? 'Pick me up at' : 'Drop me at'}</label>
      <select id="stop">${STOPS.slice(0, LAST).map((s, i) => `<option value="${i}" ${i === F.stop ? 'selected' : ''}>${s.name}</option>`).join('')}</select>
    </div>
  </div></div>
  <div class="days" role="group" aria-label="Day">${days.map(d => chip('date', d, d === F.date,
    `${d === today ? 'Today' : dayName(d, { weekday: 'short' })}<small>${dayName(d, { day: 'numeric', month: 'short' })}</small>`)).join('')}</div>
  <div class="filters" role="group" aria-label="Filters">
    ${chip('vehicle', 'all', F.vehicle === 'all', 'All')}${chip('vehicle', 'car', F.vehicle === 'car', 'Car')}${chip('vehicle', 'bike', F.vehicle === 'bike', 'Bike')}
    ${P(S.me).woman ? chip('women', 'x', F.women, 'Women only') : ''}
  </div>
  <h2>${list.length} ${list.length === 1 ? 'ride' : 'rides'} on ${dayName(F.date)}</h2>
  ${list.length ? `<ul class="board">${list.map(r => {
    const left = seatsLeft(r, F.date), q = myReq(r, F.date), m = minAt(r, F.stop);
    const state = r.driver === S.me ? '<span class="tag">Your ride</span>' : q ? statusTag(q) : left > 0 ? `${left} ${left === 1 ? 'seat' : 'seats'} left` : '<span class="tag no">Full</span>';
    return `<li><a class="ride" href="#/ride/${r.id}/${F.date}/${F.stop}">
      <span class="time">${clock(m)}<small>${ampm(m)} ${out ? 'pickup' : 'drop'}</small></span>
      <span><strong>${esc(P(r.driver).name)}</strong> ${r.women ? '<span class="tag">Women only</span>' : ''}<br><span class="soft">${vehicle(r)}, ${rating(r.driver)}</span></span>
      <span class="right"><span class="cost">₹${r.cost}</span><br><span class="soft">${state}</span></span></a></li>`;
  }).join('')}</ul>` : `<div class="empty"><p>No rides match this day and stop. Try another day, or remove a filter.</p>
    <a class="btn plain" href="#/post">Offer a ride instead</a></div>`}`;
}

function statusTag(q) {
  const t = { pending: ['wait', 'Waiting'], accepted: ['yes', 'Accepted'], declined: ['no', 'Declined'], cancelled: ['no', 'Cancelled'], removed: ['no', 'Ride cancelled'] }[q.status];
  return `<span class="tag ${t[0]}">${t[1]}</span>`;
}

function ridePage(id, date, stopArg) {
  const r = rideBy(id);
  if (!r || !/^\d{4}-\d\d-\d\d$/.test(date || '') || !canSee(r) || !runsOn(r, date))
    return `<a class="back" href="#/find">Back to rides</a><div class="empty"><h1>Ride not available</h1><p>It may have been cancelled, or it isn't open to this person.</p></div>`;
  const d = P(r.driver), q = myReq(r, date), left = seatsLeft(r, date), mine = r.driver === S.me;
  const stop = q ? q.stop : Math.min(LAST - 1, Math.max(r.home, parseInt(stopArg, 10) || 0));
  let idx = STOPS.map((_, i) => i).slice(r.home);
  if (r.dir === 'back') idx.reverse();
  const [from, to] = ends(r.dir);

  let box;
  if (mine) box = `<div class="panel"><p>This is your ride. See requests in My trips.</p><a class="btn" href="#/trips">Open My trips</a></div>`;
  else if (q) box = reqPanel(q);
  else if (hasLeft(r, date)) box = `<div class="panel"><p>This ride has already left.</p></div>`;
  else if (left < 1) box = `<div class="panel"><p>This ride is full on ${dayName(date)}.</p><a class="btn plain" href="#/find">See other rides</a></div>`;
  else box = `<div class="panel"><p><strong>₹${r.cost}</strong> paid straight to ${esc(d.name)} by UPI. Phone and UPI ID appear after ${esc(d.name)} accepts.</p>
    <button type="button" class="btn wide" data-act="request" data-id="${r.id}" data-date="${date}" data-stop="${stop}">Request a seat</button></div>`;

  return `<a class="back" href="#/find">Back to rides</a>
  <h1>${from} to ${to}</h1><p>${dayName(date, { weekday: 'long', day: 'numeric', month: 'long' })}, with ${esc(d.name)}</p>
  ${box}
  <div class="panel"><dl>
    <dt>${vehicle(r)}</dt><dd>${esc(r.model)}</dd>
    <dt>Seats</dt><dd>${left} of ${r.seats} left</dd>
    <dt>Rating</dt><dd>${rating(r.driver)}</dd>
    ${r.vehicle === 'bike' ? `<dt>Helmet</dt><dd>${r.helmet ? 'Spare helmet provided' : 'Bring your own'}</dd>` : ''}
    ${r.women ? '<dt>Open to</dt><dd>Women only</dd>' : ''}
    ${r.note ? `<dt>Note</dt><dd class="note">${esc(r.note)}</dd>` : ''}
  </dl></div>
  <div class="panel"><h2>Stops and approximate times</h2><ol class="route">${idx.map(i =>
    `<li class="${i === stop ? 'mine' : ''}"><span>${STOPS[i].name}${i === stop && !mine ? (r.dir === 'out' ? ' (your pickup)' : ' (your drop)') : ''}</span><span>${fullTime(minAt(r, i))}</span></li>`).join('')}</ol></div>
  ${mine ? '' : safety(r.driver)}`;
}

const safety = who => `<details class="panel"><summary>Report or block ${esc(P(who).name)}</summary>
  <form data-form="report" data-who="${who}"><div class="field"><label for="why-${who}">What happened?</label>
  <select id="why-${who}" name="why"><option>Unsafe driving or riding</option><option>Harassment or rude behaviour</option><option>Asked for extra money</option><option>Did not turn up</option><option>Fake profile</option></select></div>
  <p class="soft">In an emergency, call 112.</p>
  <div class="actions"><button class="btn danger">Report and block</button><button type="button" class="btn plain" data-act="block" data-who="${who}">Block only</button></div></form></details>`;

const contact = (who, pay) => `<dl><dt>Phone</dt><dd>${P(who).phone} (sample)</dd>${pay ? `<dt>UPI ID</dt><dd>${P(who).upi} (sample)</dd>` : ''}</dl>`;

function rateBox(q, who) {
  if (S.ratings.some(x => x.req === q.id && x.by === S.me)) return '<p class="soft">You rated this trip.</p>';
  return `<p>How was the trip with ${esc(P(who).name)}?</p><div class="stars">${[1, 2, 3, 4, 5].map(n =>
    `<button type="button" data-act="rate" data-id="${q.id}" data-who="${who}" data-val="${n}" aria-label="${n} out of 5 stars">${n} ★</button>`).join('')}</div>`;
}

// A request as the rider sees it.
function reqPanel(q) {
  const r = rideBy(q.ride), name = esc(P(r.driver).name), soon = upcoming(q);
  const [, to] = ends(r.dir);
  let body = '';
  if (q.status === 'pending' && soon) body = `<p>${name} hasn't answered yet.</p>
    <div class="actions"><button type="button" class="btn plain" data-act="as" data-who="${r.driver}">Demo: answer as ${name}</button>
    <button type="button" class="btn danger" data-act="cancel" data-id="${q.id}">Cancel request</button></div>`;
  if (q.status === 'pending' && !soon) body = `<p>${name} didn't answer before the ride left.</p>`;
  if (q.status === 'accepted' && soon) body = `<p>Your seat is confirmed. Pay ₹${r.cost} to ${name} by UPI.</p>${contact(r.driver, true)}
    <button type="button" class="btn danger" data-act="cancel" data-id="${q.id}">Give up my seat</button>`;
  if (q.status === 'accepted' && !soon) body = rateBox(q, r.driver);
  return `<div class="panel"><div class="sign-row"><h3><a href="#/ride/${r.id}/${q.date}/${q.stop}">To ${to} with ${name}</a></h3>${statusTag(q)}</div>
    <p>${dayName(q.date)}, ${fullTime(minAt(r, q.stop))} ${r.dir === 'out' ? 'pickup' : 'drop'} at ${STOPS[q.stop].name}</p>${body}</div>`;
}

// A request as the driver sees it.
function driverReq(q) {
  const r = rideBy(q.ride), p = P(q.rider), full = seatsLeft(r, q.date) < 1;
  let body = '';
  if (q.status === 'pending') body = `${full ? '<p>No seats left on this day.</p>' : ''}<div class="actions"><button type="button" class="btn" data-act="accept" data-id="${q.id}" ${full ? 'hidden' : ''}>Accept</button>
    <button type="button" class="btn danger" data-act="decline" data-id="${q.id}">Decline</button></div>`;
  else if (upcoming(q)) body = contact(q.rider) + `<button type="button" class="btn danger" data-act="decline" data-id="${q.id}">Remove from ride</button>`;
  else body = rateBox(q, q.rider);
  return `<div class="panel"><div class="sign-row"><h3>${esc(p.name)}</h3>${statusTag(q)}</div>
    <p>${dayName(q.date)}, to ${ends(r.dir)[1]}, ${fullTime(minAt(r, q.stop))} at ${STOPS[q.stop].name}</p><p class="soft">${rating(q.rider)}</p>${body}</div>${safety(q.rider)}`;
}

const incoming = () => S.reqs.filter(q => rideBy(q.ride).driver === S.me && (q.status === 'accepted' || (q.status === 'pending' && upcoming(q))));
function tripsPage() {
  const byDate = (a, b) => a.date.localeCompare(b.date);
  const inc = incoming().sort((a, b) => (a.status === 'accepted') - (b.status === 'accepted') || byDate(a, b));
  const mine = S.reqs.filter(q => q.rider === S.me).sort((a, b) => (upcoming(b) && isActive(b)) - (upcoming(a) && isActive(a)) || byDate(a, b));
  const rides = S.rides.filter(r => r.driver === S.me && !r.removed);
  return `<h1>${esc(P(S.me).name)}'s trips</h1>
  ${rides.length || inc.length ? `<section><h2>People riding with you</h2>${inc.length ? inc.map(driverReq).join('') : '<div class="empty"><p>No requests yet. They show up here for you to accept.</p></div>'}</section>` : ''}
  <section><h2>Seats you asked for</h2>${mine.length ? mine.map(reqPanel).join('') : '<div class="empty"><p>You haven\'t asked for a seat yet.</p><a class="btn" href="#/find">Find a ride</a></div>'}</section>
  ${rides.length ? `<section><h2>Rides you offer</h2>${rides.map(r => `<div class="panel"><h3>${ends(r.dir).join(' to ')}, ${fullTime(startMin(r))}</h3>
    <p>${vehicle(r)}, ₹${r.cost} a seat, ${r.days.map(d => ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'][d]).join(', ')}</p>
    <button type="button" class="btn danger" data-act="remove" data-id="${r.id}">Cancel this ride</button></div>`).join('')}</section>` : ''}
  ${S.blocks.some(b => b.by === S.me) ? `<section><h2>People you blocked</h2>${S.blocks.filter(b => b.by === S.me).map(b =>
    `<div class="panel sign-row"><span>${esc(P(b.who).name)}</span><button type="button" class="btn plain" data-act="unblock" data-who="${b.who}">Unblock</button></div>`).join('')}</section>` : ''}`;
}

const radio = (name, val, label, on, type = 'radio') => `<label><input type="${type}" name="${name}" value="${val}" ${on ? 'checked' : ''}><span>${label}</span></label>`;
function postPage() {
  return `<h1>Offer a ride</h1><p class="soft">Share the seat you already have on your daily trip.</p>
  <form class="panel" data-form="post" novalidate>
    <fieldset><legend>Going to</legend><div class="choice">${radio('dir', 'out', 'Adibatla', true)}${radio('dir', 'back', 'LB Nagar')}</div></fieldset>
    <fieldset><legend>Vehicle</legend><div class="choice">${radio('vehicle', 'car', 'Car', true)}${radio('vehicle', 'bike', 'Bike')}</div></fieldset>
    <div class="field"><label for="p-model">Colour and model</label><input id="p-model" name="model" type="text" maxlength="40" placeholder="Grey Swift"></div>
    <div class="two"><div class="field"><label for="p-home" id="l-home">You start at</label><select id="p-home" name="home">${STOPS.slice(0, LAST).map((s, i) => `<option value="${i}">${s.name}</option>`).join('')}</select></div>
    <div class="field"><label for="p-time">You leave at</label><input id="p-time" name="time" type="time" value="08:30"></div></div>
    <fieldset><legend>Days</legend><div class="choice week">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d, i) => radio('days', i + 1, d, true, 'checkbox')).join('')}</div></fieldset>
    <div class="two"><div class="field" id="f-seats"><label for="p-seats">Free seats</label><select id="p-seats" name="seats"><option>1</option><option>2</option><option selected>3</option><option>4</option></select></div>
    <div class="field"><label for="p-cost">Cost per seat (₹)</label><input id="p-cost" name="cost" type="number" inputmode="numeric" min="0" step="1" value="50" aria-describedby="h-cost"></div></div>
    <p class="soft" id="h-cost"></p>
    <label class="check" id="f-helmet"><input type="checkbox" name="helmet"> I carry a spare helmet</label>
    ${P(S.me).woman ? '<label class="check"><input type="checkbox" name="women"> Women only</label>' : ''}
    <div class="field"><label for="p-note">Note (optional)</label><input id="p-note" name="note" type="text" maxlength="120" placeholder="Where to meet, AC, luggage"></div>
    <p class="error" role="alert"></p>
    <button class="btn wide">Offer this ride</button>
  </form>`;
}
function syncPost(form) {
  const bike = form.vehicle.value === 'bike', back = form.dir.value === 'back';
  $('#f-seats').hidden = bike; $('#f-helmet').hidden = !bike;
  $('#l-home').textContent = back ? 'You finish at' : 'You start at';
  $('#h-cost').textContent = `Up to ₹${MAX_COST[form.vehicle.value]} for a ${form.vehicle.value}, so it stays cost sharing.`;
}

/* ---------- drawing ---------- */
function render(moved) {
  const [page = 'find', ...args] = location.hash.replace(/^#\//, '').split('/').filter(Boolean);
  const keep = document.activeElement?.id;
  const views = { find: findPage, post: postPage, trips: tripsPage, ride: ridePage };
  $('#app').innerHTML = (views[page] || findPage)(...args);
  const tab = page === 'ride' || !views[page] ? 'find' : page;
  document.querySelectorAll('.tabs a').forEach(a => a.getAttribute('href') === '#/' + tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('#who').innerHTML = Object.entries(PEOPLE).map(([id, p]) => {
    const drives = S.rides.some(r => r.driver === id && !r.removed);
    return `<option value="${id}" ${id === S.me ? 'selected' : ''}>${p.name} (${drives ? 'driver' : 'rider'})</option>`;
  }).join('');
  const n = incoming().filter(q => q.status === 'pending').length;
  $('#badge').hidden = !n; $('#badge').textContent = n;
  const form = $('[data-form=post]'); if (form) syncPost(form);
  if (moved) { scrollTo(0, 0); $('#app').focus({ preventScroll: true }); }
  else if (keep) document.getElementById(keep)?.focus({ preventScroll: true });
}
let timer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 3200); }
function done(msg) { save(); render(); if (msg) toast(msg); }
function go(hash) { if (location.hash === hash) render(true); else location.hash = hash; }
function block(who) {
  if (!S.blocks.some(b => b.by === S.me && b.who === who)) S.blocks.push({ by: S.me, who });
  S.reqs.forEach(q => { const d = rideBy(q.ride).driver;
    if (isActive(q) && upcoming(q) && ((q.rider === S.me && d === who) || (q.rider === who && d === S.me))) q.status = 'cancelled'; });
}

/* ---------- actions ---------- */
const acts = {
  swap() { F.dir = F.dir === 'out' ? 'back' : 'out'; F.date = null; render(); },
  date(b) { F.date = b.val; render(); },
  vehicle(b) { F.vehicle = b.val; render(); },
  women() { F.women = !F.women; render(); },
  as(b) { S.me = b.who; F.women = false; save(); go('#/trips'); toast(`Now viewing as ${P(S.me).name}`); },
  request(b) {
    const r = rideBy(b.id);
    if (!r || !canSee(r) || !runsOn(r, b.date) || hasLeft(r, b.date) || seatsLeft(r, b.date) < 1 || myReq(r, b.date)) return done('That seat is no longer available');
    S.reqs.push({ id: uid(), ride: r.id, date: b.date, rider: S.me, stop: +b.stop, status: 'pending' });
    done(`Request sent to ${P(r.driver).name}`); scrollTo(0, 0);
  },
  cancel(b) { S.reqs.find(q => q.id === b.id).status = 'cancelled'; done('Cancelled'); },
  accept(b) {
    const q = S.reqs.find(x => x.id === b.id);
    if (q.status !== 'pending' || seatsLeft(rideBy(q.ride), q.date) < 1) return done('No seats left on this day');
    q.status = 'accepted'; done(`${P(q.rider).name} accepted. You can now see each other's phone number.`);
  },
  decline(b) { const q = S.reqs.find(x => x.id === b.id); const was = q.status; q.status = 'declined'; done(was === 'accepted' ? 'Removed from the ride' : 'Declined'); },
  remove(b) {
    if (!confirm('Cancel this ride on all days? Riders with upcoming seats will lose them.')) return;
    rideBy(b.id).removed = true;
    S.reqs.forEach(q => { if (q.ride === b.id && isActive(q) && upcoming(q)) q.status = 'removed'; });
    done('Ride cancelled');
  },
  rate(b) { S.ratings.push({ req: b.id, by: S.me, who: b.who, stars: +b.val }); done('Thanks for rating'); },
  block(b) { block(b.who); done(`${P(b.who).name} is blocked`); },
  unblock(b) { S.blocks = S.blocks.filter(x => !(x.by === S.me && x.who === b.who)); done('Unblocked'); },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) acts[b.dataset.act](b.dataset); });
document.addEventListener('change', e => {
  if (e.target.id === 'stop') { F.stop = +e.target.value; render(); }
  if (e.target.id === 'who') { S.me = e.target.value; F.women = false; save(); render(); toast(`Now viewing as ${P(S.me).name}`); }
  const form = e.target.closest('[data-form=post]');
  if (form) {
    if (e.target.name === 'dir') form.time.value = form.dir.value === 'back' ? '18:00' : '08:30';
    if (e.target.name === 'vehicle') form.cost.value = form.vehicle.value === 'bike' ? 30 : 50;
    syncPost(form);
  }
});
document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  if (f.dataset.form === 'report') {
    S.reports.push({ by: S.me, who: f.dataset.who, why: f.why.value, at: new Date().toISOString() });
    block(f.dataset.who); return done(`${P(f.dataset.who).name} is reported and blocked`);
  }
  const v = Object.fromEntries(new FormData(f)), days = new FormData(f).getAll('days').map(Number), cost = Number(v.cost), max = MAX_COST[v.vehicle];
  const fail = (msg, el) => { $('.error', f).textContent = msg; el?.focus(); };
  if (!v.model.trim()) return fail('Add the colour and model so riders can spot you.', f.model);
  if (!v.time) return fail('Add the time you leave.', f.time);
  if (!days.length) return fail('Pick at least one day.', f.querySelector('[name=days]'));
  if (v.cost === '' || !Number.isInteger(cost) || cost < 0 || cost > max) return fail(`Cost per seat must be a whole number from ₹0 to ₹${max}.`, f.cost);
  S.rides.push({ id: uid(), driver: S.me, dir: v.dir, vehicle: v.vehicle, model: v.model.trim(), home: +v.home, time: v.time, days,
    seats: v.vehicle === 'bike' ? 1 : +v.seats, cost, women: !!v.women && P(S.me).woman, helmet: !!v.helmet, note: v.note.trim() });
  save(); go('#/trips'); toast('Your ride is live in this demo');
});
$('#reset').addEventListener('click', () => { if (confirm('Clear everything you did and bring back the sample rides?')) { S = fresh(); F.date = null; F.stop = 0; F.vehicle = 'all'; F.women = false; save(); go('#/find'); } });
addEventListener('hashchange', () => render(true));
save(); render();
