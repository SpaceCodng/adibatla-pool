// Run from the project folder (needs Java 21+):
//   npx firebase-tools emulators:exec --only firestore --project demo-pool "node --test tests/rules.test.mjs"
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { initializeTestEnvironment, assertFails as no, assertSucceeds as ok } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, orderBy, query, serverTimestamp as now, setDoc, setLogLevel, Timestamp, updateDoc, where, writeBatch } from 'firebase/firestore';

setLogLevel('silent');
let env;
const db = (uid, verified = true) => env.authenticatedContext(uid, { email: uid + '@example.com', email_verified: verified }).firestore();
const inHours = h => Timestamp.fromMillis(Date.now() + h * 3600e3);
const PHONE = { dan: '9000000001', rita: '9000000002', rob: '9000000003', eve: '9000000004' };
const user = (uid, x = {}) => ({ name: uid, phone: PHONE[uid], upi: uid + '@upi', stop: 0, role: 'both', adult: true, createdAt: now(), ...x });
const ride = (x = {}) => ({ driver: 'dan', driverName: 'dan', dir: 'out', vehicle: 'car', model: 'Grey Swift', home: 0, startsAt: START, seats: 2, taken: 0, cost: 50, helmet: false, note: '', status: 'open', createdAt: now(), ...x });
const req = (uid, x = {}) => ({ rideId: 'r', rider: uid, riderName: uid, driver: 'dan', driverName: 'dan', stop: 0, startsAt: START, status: 'pending', createdAt: now(), updatedAt: now(), ...x });
let START;
const seed = fn => env.withSecurityRulesDisabled(c => fn(c.firestore()));
const R = (d, uid) => doc(d, 'requests/r_' + uid);
function ask(uid, x, d = db(uid)) { const b = writeBatch(d); b.set(R(d, uid), req(uid, x)); b.set(doc(R(d, uid), 'private/rider'), { phone: PHONE[uid] }); return b.commit(); }
function accept(uid, taken, d = db('dan')) { const b = writeBatch(d); b.update(R(d, uid), { status: 'accepted', updatedAt: now() }); b.update(doc(d, 'rides/r'), { taken }); b.set(doc(R(d, uid), 'private/driver'), { phone: PHONE.dan, upi: 'dan@upi' }); return b.commit(); }

before(async () => { env = await initializeTestEnvironment({ projectId: process.env.RULES_PROJECT || 'demo-pool', firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') } }); });
after(() => env.cleanup());
beforeEach(async () => {
  START = inHours(24);
  await env.clearFirestore();
  await seed(async d => { for (const u of Object.keys(PHONE)) await setDoc(doc(d, 'users', u), user(u)); await setDoc(doc(d, 'rides/r'), ride()); });
});

test('strangers and unverified emails see nothing', async () => {
  await no(getDocs(collection(env.unauthenticatedContext().firestore(), 'rides')));
  await no(getDoc(doc(db('rita', false), 'rides/r')));
  await no(getDoc(doc(db('noprofile'), 'rides/r')));
});
test('profiles are private and validated', async () => {
  await ok(getDoc(doc(db('rita'), 'users/rita')));
  await no(getDoc(doc(db('eve'), 'users/rita')));
  await no(getDocs(collection(db('eve'), 'users')));
  await no(setDoc(doc(db('eve'), 'users/other'), user('eve')));
  const mine = doc(db('rita'), 'users/rita');
  await ok(updateDoc(mine, { name: 'Rita K' }));
  for (const bad of [{ phone: '123' }, { phone: 9000000002 }, { name: 'x'.repeat(5000) }, { admin: true }, { stop: 99 }, { adult: false }, { createdAt: inHours(-5) }, { upi: 'a'.repeat(90) }]) await no(updateDoc(mine, bad));
});
test('the app\'s own ride queries work', async () => {
  const d = db('rita');
  await ok(getDocs(query(collection(d, 'rides'), where('status', '==', 'open'), where('startsAt', '>', Timestamp.now()), orderBy('startsAt'))));
  await ok(getDocs(query(collection(d, 'requests'), where('rider', '==', 'rita'))));
  await ok(getDocs(query(collection(db('dan'), 'requests'), where('driver', '==', 'dan'))));
  await no(getDocs(collection(d, 'requests')));
});
test('posting rides', async () => {
  const d = db('dan');
  await ok(setDoc(doc(d, 'rides/new'), ride()));
  await ok(setDoc(doc(d, 'rides/far'), ride({ dir: 'back', further: 'Koti' })));
  await ok(setDoc(doc(d, 'rides/big'), ride({ seats: 6, cost: 35 })));
  await no(updateDoc(doc(d, 'rides/new'), { seats: 5 })); await ok(updateDoc(doc(d, 'rides/big'), { seats: 5 }));
  await ok(setDoc(doc(d, 'rides/bike'), ride({ vehicle: 'bike', seats: 1, cost: 40 })));
  for (const bad of [{ driver: 'rita' }, { driverName: 'Someone else' }, { cost: 51 }, { further: 'x'.repeat(61) }, { further: 5 }, { cost: -1 }, { cost: '50' }, { vehicle: 'bike', seats: 2, cost: 30 }, { vehicle: 'bike', seats: 1, cost: 41 }, { seats: 7 }, { seats: 5, cost: 36 }, { seats: 6 }, { taken: 1 }, { startsAt: inHours(-1) }, { startsAt: inHours(24 * 30) }, { note: 'x'.repeat(121) }, { createdAt: inHours(-9) }, { extra: 1 }, { status: 'cancelled' }]) await no(setDoc(doc(d, 'rides/bad'), ride(bad)));
});
test('only the driver edits, and only safe fields', async () => {
  const r = doc(db('dan'), 'rides/r');
  await ok(updateDoc(r, { model: 'Red i20', seats: 3, note: 'hi' }));
  for (const bad of [{ cost: 10 }, { startsAt: inHours(30) }, { driver: 'eve' }, { model: 'x'.repeat(999) }, { dir: 'back' }]) await no(updateDoc(r, bad));
  await no(updateDoc(doc(db('eve'), 'rides/r'), { note: 'hacked' }));
  await no(updateDoc(doc(db('eve'), 'rides/r'), { status: 'cancelled' }));
  await no(deleteDoc(doc(db('eve'), 'rides/r')));
  await no(deleteDoc(r));
  await ok(updateDoc(r, { status: 'cancelled' }));
  await no(updateDoc(r, { status: 'open' }));
  await ok(deleteDoc(r));
});
test('rides posted before the limit changed still work', async () => {
  await seed(d => setDoc(doc(d, 'rides/r'), ride({ cost: 70 })));
  const r = doc(db('dan'), 'rides/r');
  await ok(updateDoc(r, { further: 'Koti' })); await no(updateDoc(r, { further: 'x'.repeat(61) }));
  await ask('rita'); await ok(accept('rita', 1));
  await ok(updateDoc(r, { status: 'cancelled' }));
});
test('asking for a seat', async () => {
  for (const bad of [{ rider: 'rob' }, { riderName: 'Other' }, { status: 'accepted' }, { driver: 'eve' }, { startsAt: inHours(40) }, { extra: 1 }, { stop: 9 }]) await no(ask('rita', bad));
  await no(ask('dan'));
  const d = db('rita'), b = writeBatch(d);
  b.set(R(d, 'rita'), req('rita')); b.set(doc(R(d, 'rita'), 'private/rider'), { phone: '9999999999' });
  await no(b.commit());
  await ok(ask('rita'));
  await no(updateDoc(R(d, 'rita'), { status: 'accepted', updatedAt: now() }));
  await no(getDoc(R(db('eve'), 'rita')));
});
test('phone numbers stay hidden until accepted', async () => {
  await ask('rita');
  const riderPhone = u => getDoc(doc(R(db(u), 'rita'), 'private/rider')), driverPhone = u => getDoc(doc(R(db(u), 'rita'), 'private/driver'));
  await no(riderPhone('dan')); await no(driverPhone('rita'));
  const dan = db('dan');
  await no(setDoc(doc(R(dan, 'rita'), 'private/driver'), { phone: PHONE.dan, upi: 'dan@upi' }));
  await ok(accept('rita', 1));
  await ok(riderPhone('dan')); await ok(driverPhone('rita'));
  await no(riderPhone('eve')); await no(driverPhone('eve')); await no(driverPhone('rob'));
  const d = db('rita'), b = writeBatch(d);
  b.update(R(d, 'rita'), { status: 'cancelled', updatedAt: now() }); b.update(doc(d, 'rides/r'), { taken: 0 });
  await ok(b.commit());
  await no(riderPhone('dan')); await no(driverPhone('rita'));
});
test('phone numbers are hidden again two days after the ride', async () => {
  await seed(async d => { await setDoc(R(d, 'rita'), req('rita', { status: 'accepted', startsAt: inHours(-49) })); await setDoc(doc(R(d, 'rita'), 'private/driver'), { phone: PHONE.dan, upi: '' }); });
  await no(getDoc(doc(R(db('rita'), 'rita'), 'private/driver')));
});
test('seats cannot be overbooked or tampered with', async () => {
  await ask('rita'); await ask('rob'); await ask('eve');
  await no(updateDoc(R(db('dan'), 'rita'), { status: 'accepted', updatedAt: now() }));
  await no(accept('rita', 2));
  await no(accept('rita', 1, db('eve')));
  await ok(accept('rita', 1)); await ok(accept('rob', 2)); await no(accept('eve', 3));
  await no(updateDoc(doc(db('dan'), 'rides/r'), { seats: 1 }));
  for (const u of ['eve', 'rita']) await no(updateDoc(doc(db(u), 'rides/r'), { taken: 1 }));
  await no(updateDoc(R(db('rita'), 'rita'), { status: 'cancelled', updatedAt: now() }));
});
test('no asking when full, cancelled, already left, or before the driver\'s first stop', async () => {
  for (const x of [{ taken: 2 }, { status: 'cancelled' }, { startsAt: inHours(-1) }, { home: 3 }]) {
    await seed(d => setDoc(doc(d, 'rides/r'), ride(x)));
    await no(ask('rita', x.startsAt ? { startsAt: x.startsAt } : {}));
  }
});
test('declined riders cannot reopen; cancelled riders can ask again', async () => {
  await ask('rita');
  const d = db('rita');
  await ok(updateDoc(R(d, 'rita'), { status: 'cancelled', updatedAt: now() }));
  await ok(updateDoc(R(d, 'rita'), { status: 'pending', stop: 2, updatedAt: now() }));
  await ok(updateDoc(R(db('dan'), 'rita'), { status: 'declined', updatedAt: now() }));
  await no(updateDoc(R(d, 'rita'), { status: 'pending', updatedAt: now() }));
  await no(updateDoc(R(db('dan'), 'rita'), { riderName: 'x', updatedAt: now() }));
});
test('cancelling a ride closes its requests', async () => {
  await ask('rita');
  const d = db('dan');
  await no(updateDoc(R(d, 'rita'), { status: 'ridecancelled', updatedAt: now() }));
  await updateDoc(doc(d, 'rides/r'), { status: 'cancelled' });
  await ok(updateDoc(R(d, 'rita'), { status: 'ridecancelled', updatedAt: now() }));
});
test('blocks stop requests both ways and stay private', async () => {
  const block = (by, who) => setDoc(doc(db(by), `blocks/${by}_${who}`), { by, who, createdAt: now() });
  await ok(block('dan', 'rita')); await no(ask('rita'));
  await no(getDoc(doc(db('rita'), 'blocks/dan_rita')));
  await no(deleteDoc(doc(db('rita'), 'blocks/dan_rita')));
  await ok(block('rob', 'dan')); await no(ask('rob'));
  await no(setDoc(doc(db('eve'), 'blocks/dan_rob'), { by: 'dan', who: 'rob', createdAt: now() }));
  await ok(getDocs(query(collection(db('dan'), 'blocks'), where('by', '==', 'dan'))));
});
const say = (uid, path, x = {}, d = db(uid)) => setDoc(doc(collection(d, path)), { by: uid, name: uid, text: 'hi', createdAt: now(), ...x });
const read = (uid, path) => getDocs(query(collection(db(uid), path), orderBy('createdAt')));
const CHAT = 'rides/r/messages', LOST = 'requests/r_rita/lost';
// Puts the ride this many minutes in the past, with rita and rob accepted.
const rideWas = (min, x = {}) => seed(async d => {
  const startsAt = inHours(-min / 60);
  await setDoc(doc(d, 'rides/r'), ride({ startsAt, taken: 2, ...x }));
  for (const u of ['rita', 'rob']) await setDoc(R(d, u), req(u, { startsAt, status: 'accepted' }));
});
test('ride times in the rules match the stops in data.js', () => {
  const mins = [...readFileSync(new URL('../data.js', import.meta.url), 'utf8').matchAll(/min: (\d+)/g)].map(m => +m[1]);
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8').match(/let m = \[([\d, ]+)\]/)[1].split(',').map(Number);
  assert.deepEqual(rules, mins);
});
test('only the driver and accepted riders use the ride chat', async () => {
  await ask('rita'); await ask('rob');
  await no(say('rita', CHAT)); await no(read('rita', CHAT));
  await accept('rita', 1);
  await ok(say('rita', CHAT)); await ok(say('dan', CHAT)); await ok(read('rita', CHAT)); await ok(read('dan', CHAT));
  for (const u of ['rob', 'eve']) { await no(say(u, CHAT)); await no(read(u, CHAT)); }
  await seed(d => setDoc(doc(d, 'admins/eve'), {})); await no(read('eve', CHAT));
  for (const bad of [{ by: 'dan' }, { name: 'dan' }, { text: '' }, { text: 'x'.repeat(301) }, { text: 5 }, { createdAt: inHours(-1) }, { extra: 1 }]) await no(say('rita', CHAT, bad));
  await accept('rob', 2); await ok(read('rob', CHAT));
  const m = (await read('dan', CHAT)).docs.find(x => x.data().by === 'rita').id;
  await no(updateDoc(doc(db('rita'), CHAT, m), { text: 'changed' })); await no(deleteDoc(doc(db('dan'), CHAT, m)));
});
test('losing the seat or cancelling the ride ends the chat', async () => {
  await ask('rita'); await accept('rita', 1); await say('dan', CHAT);
  const d = db('rita'), b = writeBatch(d);
  b.update(R(d, 'rita'), { status: 'cancelled', updatedAt: now() }); b.update(doc(d, 'rides/r'), { taken: 0 }); await b.commit();
  await no(read('rita', CHAT)); await no(say('rita', CHAT));
  await updateDoc(doc(db('dan'), 'rides/r'), { status: 'cancelled' }); await no(say('dan', CHAT));
});
test('the chat closes one hour after the expected arrival', async () => {
  await rideWas(105); await ok(say('rita', CHAT)); await ok(read('dan', CHAT));
  await rideWas(111); await no(say('rita', CHAT)); await no(read('rita', CHAT)); await no(read('dan', CHAT));
  await rideWas(75, { home: 6 }); await no(say('rita', CHAT));
  await rideWas(70, { home: 6 }); await ok(say('rita', CHAT));
});
test('lost item chat is private, after the ride, for two days', async () => {
  await rideWas(40); await no(say('rita', LOST));
  await rideWas(60); await ok(say('rita', LOST)); await ok(say('dan', LOST)); await ok(read('rita', LOST)); await ok(read('dan', LOST));
  for (const u of ['rob', 'eve']) { await no(say(u, LOST)); await no(read(u, LOST)); }
  await no(say('rita', LOST, { by: 'dan', name: 'dan' })); await no(say('rita', LOST, { text: 'x'.repeat(301) }));
  await setDoc(doc(db('dan'), 'blocks/dan_rita'), { by: 'dan', who: 'rita', createdAt: now() }); await no(say('rita', LOST));
  await rideWas(49 * 60); await no(say('dan', LOST)); await no(read('dan', LOST));
});
test('phone numbers stay blank unless their owner shares them', async () => {
  const d = db('rita'), dan = db('dan'), rp = x => doc(R(x, 'rita'), 'private/rider'), dp = x => doc(R(x, 'rita'), 'private/driver');
  let b = writeBatch(d); b.set(R(d, 'rita'), req('rita')); b.set(rp(d), { phone: '' }); await ok(b.commit());
  b = writeBatch(dan); b.update(R(dan, 'rita'), { status: 'accepted', updatedAt: now() }); b.update(doc(dan, 'rides/r'), { taken: 1 }); b.set(dp(dan), { phone: '', upi: 'dan@upi' }); await ok(b.commit());
  await no(setDoc(rp(dan), { phone: PHONE.rita })); await no(setDoc(dp(d), { phone: PHONE.dan, upi: 'dan@upi' }));
  await no(setDoc(rp(d), { phone: '9999999999' })); await no(setDoc(dp(dan), { phone: '', upi: 'other@upi' })); await no(setDoc(rp(d), {}));
  await ok(setDoc(rp(d), { phone: PHONE.rita })); await ok(getDoc(rp(dan))); await ok(setDoc(rp(d), { phone: '' }));
  await ok(setDoc(dp(dan), { phone: PHONE.dan, upi: 'dan@upi' }));
});
test('account deletion can clear chats', async () => {
  await rideWas(60); await say('rita', CHAT); await say('dan', CHAT); await say('dan', LOST); await say('rita', LOST);
  const d = db('rita'), mine = x => getDocs(query(collection(x, CHAT), where('by', '==', 'rita')));
  await rideWas(200); for (const m of (await ok(mine(d))).docs) await ok(deleteDoc(m.ref));
  await no(mine(db('eve')));
  const b = writeBatch(d); b.update(R(d, 'rita'), { status: 'cancelled', updatedAt: now() }); b.update(doc(d, 'rides/r'), { taken: 1 }); await ok(b.commit());
  for (const m of (await ok(getDocs(collection(d, LOST)))).docs) await ok(deleteDoc(m.ref));
  const dan = db('dan'); await updateDoc(doc(dan, 'rides/r'), { status: 'cancelled' });
  for (const m of (await ok(getDocs(collection(dan, CHAT)))).docs) await ok(deleteDoc(m.ref));
  await ok(getDocs(collection(dan, 'requests/r_rob/lost')));
});
test('ratings: both ways, once, only after a shared ride, and the score cannot be faked', async () => {
  const rate = (by, to, end, stars = 4, score = { sum: stars, count: 1 }, x = {}) => { const d = db(by), id = 'r_rita_' + end, b = writeBatch(d);
    b.set(doc(d, 'ratings', id), { request: 'r_rita', by, to, stars, createdAt: now(), ...x }); if (score) b.set(doc(d, 'scores', to), { last: id, ...score }); return b.commit(); };
  await rideWas(40); await no(rate('rita', 'dan', 'r'));
  await rideWas(60);
  for (const stars of [0, 6, 4.5, '5']) await no(rate('rita', 'dan', 'r', stars));
  await no(rate('rita', 'dan', 'r', 4, null)); await no(rate('rita', 'dan', 'r', 4, { sum: 5, count: 1 })); await no(rate('rita', 'dan', 'r', 4, { sum: 4, count: 2 }));
  await no(rate('rita', 'rita', 'r')); await no(rate('rita', 'rob', 'r')); await no(rate('rita', 'dan', 'd')); await no(rate('eve', 'dan', 'r')); await no(rate('rob', 'dan', 'r'));
  await no(rate('rita', 'dan', 'r', 4, undefined, { extra: 1 }));
  await no(setDoc(doc(db('dan'), 'scores/dan'), { sum: 500, count: 100, last: 'x' }));
  await ok(rate('rita', 'dan', 'r')); await ok(rate('dan', 'rita', 'd', 5));
  await no(rate('rita', 'dan', 'r', 1, { sum: 5, count: 2 })); await no(updateDoc(doc(db('rita'), 'ratings/r_rita_r'), { stars: 1 })); await no(deleteDoc(doc(db('rita'), 'ratings/r_rita_r')));
  await no(updateDoc(doc(db('dan'), 'scores/dan'), { sum: 5 })); await no(deleteDoc(doc(db('dan'), 'scores/dan')));
  { const d = db('rob'), b = writeBatch(d); b.set(doc(d, 'ratings/r_rob_r'), { request: 'r_rob', by: 'rob', to: 'dan', stars: 5, createdAt: now() }); b.set(doc(d, 'scores/dan'), { sum: 9, count: 2, last: 'r_rob_r' }); await ok(b.commit()); }
  await ok(getDoc(doc(db('eve'), 'scores/dan'))); await no(getDoc(doc(env.unauthenticatedContext().firestore(), 'scores/dan')));
  await no(getDoc(doc(db('dan'), 'ratings/r_rita_r'))); await ok(getDocs(query(collection(db('rita'), 'ratings'), where('by', '==', 'rita')))); await no(getDocs(collection(db('dan'), 'ratings')));
  const d = db('dan'), b = writeBatch(d); b.delete(doc(d, 'users/dan')); b.delete(doc(d, 'scores/dan')); await ok(b.commit());
});
test('ratings close after two weeks', async () => {
  await rideWas(15 * 24 * 60); const d = db('rita'), b = writeBatch(d);
  b.set(doc(d, 'ratings/r_rita_r'), { request: 'r_rita', by: 'rita', to: 'dan', stars: 5, createdAt: now() }); b.set(doc(d, 'scores/dan'), { sum: 5, count: 1, last: 'r_rita_r' }); await no(b.commit());
});
test('a full 6-seat car: seven people share one chat', async () => {
  const names = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'];
  await seed(async d => { for (const u of names) await setDoc(doc(d, 'users', u), user(u, { phone: '9000000009' })); await setDoc(doc(d, 'rides/r'), ride({ seats: 6, cost: 35 })); });
  const askAs = u => { const d = db(u), b = writeBatch(d); b.set(R(d, u), req(u)); b.set(doc(R(d, u), 'private/rider'), { phone: '' }); return b.commit(); };
  for (const u of names) await ok(askAs(u));
  for (let i = 0; i < 6; i++) await ok(accept(names[i], i + 1));
  await no(accept('a7', 7));
  for (const u of ['dan', ...names.slice(0, 6)]) await ok(say(u, CHAT));
  for (const u of ['dan', ...names.slice(0, 6)]) assert.equal((await read(u, CHAT)).size, 7);
  await no(read('a7', CHAT)); await no(say('a7', CHAT));
});
test('reports can be sent but never read', async () => {
  const send = (x = {}) => setDoc(doc(collection(db('rita'), 'reports')), { by: 'rita', who: 'dan', rideId: 'r', why: 'unsafe', createdAt: now(), ...x });
  await ok(send()); await ok(send({ why: 'lost', note: 'Blue bag' })); await no(send({ why: 'lost', note: 'x'.repeat(301) })); await no(send({ by: 'eve' })); await no(send({ why: 'x'.repeat(900) }));
  await no(getDocs(collection(db('rita'), 'reports')));
});
test('only organisers read all requests, and never phone numbers', async () => {
  await ask('rita');
  const week = d => getDocs(query(collection(d, 'requests'), where('startsAt', '>=', inHours(-99)), where('startsAt', '<', inHours(99))));
  await no(week(db('eve')));
  await no(setDoc(doc(db('eve'), 'admins/eve'), { ok: true }));
  await seed(d => setDoc(doc(d, 'admins/eve'), {}));
  await ok(week(db('eve'))); await no(week(db('eve', false)));
  await no(getDoc(doc(db('rob'), 'admins/eve'))); await no(getDocs(collection(db('eve'), 'admins')));
  await accept('rita', 1);
  await no(getDoc(doc(R(db('eve'), 'rita'), 'private/rider'))); await no(getDoc(doc(db('eve'), 'users/rita')));
  await no(updateDoc(R(db('eve'), 'rita'), { status: 'declined', updatedAt: now() }));
  await no(setDoc(doc(db('eve'), 'admins/rob'), {})); await no(deleteDoc(doc(db('eve'), 'admins/eve')));
});
test('deleting an account can remove everything it owns', async () => {
  await ask('rita'); await accept('rita', 1); await ask('rob');
  const d = db('rita');
  await no(deleteDoc(R(d, 'rita')));
  let b = writeBatch(d); b.update(R(d, 'rita'), { status: 'cancelled', updatedAt: now() }); b.update(doc(d, 'rides/r'), { taken: 0 }); await b.commit();
  b = writeBatch(d); b.delete(doc(R(d, 'rita'), 'private/rider')); b.delete(doc(R(d, 'rita'), 'private/driver')); b.delete(R(d, 'rita')); await ok(b.commit());
  await ok(deleteDoc(doc(d, 'users/rita')));
  const dan = db('dan');
  await no(deleteDoc(R(dan, 'rob')));
  await updateDoc(doc(dan, 'rides/r'), { status: 'cancelled' });
  b = writeBatch(dan); b.delete(doc(R(dan, 'rob'), 'private/rider')); b.delete(doc(R(dan, 'rob'), 'private/driver')); b.delete(R(dan, 'rob')); await ok(b.commit());
  await ok(deleteDoc(doc(dan, 'rides/r'))); await ok(deleteDoc(doc(dan, 'users/dan')));
});

/* ---------- Ride now ---------- */
const mins = m => inHours(m / 60);
const nowRide = (x = {}) => ride({ startsAt: START, from: 2, to: 5, home: 2, seats: 1, ...x });
const nowReq = (uid, x = {}) => req(uid, { stop: 2, drop: 4, ...x });
const askNow = (uid, x, d = db(uid)) => { const b = writeBatch(d); b.set(R(d, uid), nowReq(uid, x)); b.set(doc(R(d, uid), 'private/rider'), { phone: '' }); return b.commit(); };
const want = (uid, x = {}) => ({ rider: uid, riderName: uid, from: 2, to: 4, createdAt: now(), ...x });
const offer = (uid, x, d = db('dan')) => { const b = writeBatch(d); b.set(R(d, uid), nowReq(uid, { status: 'invited', ...x })); b.set(doc(R(d, uid), 'private/driver'), { phone: '', upi: 'dan@upi' }); return b.commit(); };
const take = (uid, taken, d = db(uid)) => { const b = writeBatch(d); b.update(R(d, uid), { status: 'accepted', updatedAt: now() }); b.update(doc(d, 'rides/r'), { taken }); b.set(doc(R(d, uid), 'private/rider'), { phone: '' }); return b.commit(); };
const startNow = (m = 0, x = {}) => { START = mins(m); return seed(d => setDoc(doc(d, 'rides/r'), nowRide(x))); };

test('now: posting a live ride', async () => {
  const d = db('dan'); START = mins(0);
  await ok(setDoc(doc(d, 'rides/n1'), nowRide()));
  await ok(setDoc(doc(d, 'rides/n2'), nowRide({ dir: 'back', from: 7, to: 1, home: 1, startsAt: mins(30) })));
  for (const bad of [{ startsAt: mins(-9) }, { startsAt: mins(60) }, { to: 2 }, { to: 8 }, { from: 5, to: 2 }, { home: 0 }, { cost: 51 }, { seats: 6, cost: 50 }, { from: '2' }, { driver: 'eve' }]) await no(setDoc(doc(d, 'rides/bad'), nowRide(bad)));
  const { to, ...half } = nowRide(); await no(setDoc(doc(d, 'rides/bad'), half));
  await no(updateDoc(doc(d, 'rides/n1'), { to: 6 })); await no(updateDoc(doc(d, 'rides/n1'), { startsAt: mins(20) }));
});
test('now: asking only for a part of the road still ahead of the driver', async () => {
  await startNow();
  for (const bad of [{ stop: 1 }, { drop: 6 }, { stop: 4, drop: 2 }, { stop: 3, drop: 3 }, { status: 'accepted' }, { status: 'invited' }]) await no(askNow('rita', bad));
  await no(ask('rita', { stop: 2 }));
  await ok(askNow('rita')); await ok(accept('rita', 1));
  await no(askNow('rob')); await no(askNow('eve', { rider: 'rob' }));
  await startNow(-8); await no(askNow('eve', { stop: 2 })); await ok(askNow('eve', { stop: 4, drop: 5 }));
});
test('now: closes on arrival or 30 minutes after leaving', async () => {
  await startNow(-19, { to: 7 }); await ok(askNow('rita', { stop: 6, drop: 7 }));
  await seed(d => updateDoc(doc(d, 'rides/r'), { startsAt: mins(-31) })); await no(accept('rita', 1));
  await startNow(-19); await no(askNow('rob', { stop: 5, drop: 5 })); await no(askNow('rob', { stop: 4, drop: 5 }));
});
test('now: planned rides refuse a drop stop', async () => { await no(askNow('rita', { stop: 0, drop: 3 })); await ok(ask('rita')); });
test('now: "I need a ride" posts', async () => {
  const mine = doc(db('rita'), 'wanted/rita');
  await ok(setDoc(mine, want('rita'))); await ok(setDoc(mine, want('rita', { from: 7, to: 0 })));
  for (const bad of [{ to: 2 }, { to: 9 }, { rider: 'eve' }, { riderName: 'Eve' }, { createdAt: inHours(5) }, { phone: '9000000002' }]) await no(setDoc(mine, want('rita', bad)));
  await ok(getDocs(query(collection(db('dan'), 'wanted'), where('createdAt', '>', mins(-30)))));
  await no(getDocs(collection(db('noprofile'), 'wanted'))); await no(getDocs(collection(env.unauthenticatedContext().firestore(), 'wanted')));
  await no(setDoc(doc(db('eve'), 'wanted/rita'), want('rita'))); await no(deleteDoc(doc(db('eve'), 'wanted/rita'))); await ok(deleteDoc(mine));
});
test('now: a driver offers a seat, the rider accepts', async () => {
  await startNow(); await no(offer('rita'));
  await ok(setDoc(doc(db('rita'), 'wanted/rita'), want('rita')));
  for (const bad of [{ drop: 5 }, { stop: 3 }, { riderName: 'x x' }, { status: 'accepted' }]) await no(offer('rita', bad));
  await no(offer('rita', {}, db('eve'))); await ok(offer('rita'));
  await no(getDoc(doc(R(db('rita'), 'rita'), 'private/driver'))); await no(getDoc(R(db('eve'), 'rita')));
  await no(accept('rita', 1)); await no(updateDoc(doc(db('rita'), 'rides/r'), { taken: 1 }));
  await no(updateDoc(R(db('rita'), 'rita'), { status: 'accepted', updatedAt: now() }));
  await ok(take('rita', 1)); await ok(getDoc(doc(R(db('rita'), 'rita'), 'private/driver'))); await ok(say('rita', CHAT));
  await no(updateDoc(doc(db('rita'), 'rides/r'), { taken: 0 }));
});
test('now: offers respect full cars, refusals, old posts and blocks', async () => {
  await startNow(); for (const u of ['rita', 'rob', 'eve']) await setDoc(doc(db(u), 'wanted/' + u), want(u));
  await ok(offer('rita')); await ok(offer('rob')); await ok(take('rita', 1)); await no(take('rob', 2)); await no(offer('eve'));
  await ok(updateDoc(R(db('rob'), 'rob'), { status: 'cancelled', updatedAt: now() })); await no(offer('rob'));
  await startNow(); await seed(d => setDoc(doc(d, 'wanted/eve'), want('eve', { createdAt: mins(-31) }))); await no(offer('eve'));
  await setDoc(doc(db('eve'), 'wanted/eve'), want('eve')); await setDoc(doc(db('eve'), 'blocks/eve_dan'), { by: 'eve', who: 'dan', createdAt: now() }); await no(offer('eve'));
});
test('now: arrival uses the driver\'s own stops for ratings', async () => {
  await startNow(); await askNow('rita'); await accept('rita', 1);
  const give = () => { const d = db('rita'), b = writeBatch(d); b.set(doc(d, 'ratings/r_rita_r'), { request: 'r_rita', by: 'rita', to: 'dan', stars: 5, createdAt: now() }); b.set(doc(d, 'scores/dan'), { sum: 5, count: 1, last: 'r_rita_r' }); return b.commit(); };
  await no(give()); await seed(d => updateDoc(doc(d, 'rides/r'), { startsAt: mins(-19) })); await ok(give());
});

/* ---------- Trip: code, status, position ---------- */
const CODE = uid => doc(R(db(uid), 'rita'), 'private/code');
const step = (s, x = {}, d = db('dan')) => updateDoc(R(d, 'rita'), { step: s, updatedAt: now(), ...x });
const onRide = async (m = 0) => { await startNow(m, { seats: 2 }); await askNow('rita'); await accept('rita', 1); };
const spot = (x = {}, uid = 'dan') => setDoc(doc(db(uid), 'rides/r/live/driver'), { lat: 17.32, lng: 78.56, at: now(), ...x });
const look = uid => getDoc(doc(db(uid), 'rides/r/live/driver'));

test('trip: only the rider makes and sees the pickup code', async () => {
  await startNow(); await askNow('rita'); await no(setDoc(CODE('rita'), { code: '1234' })); await accept('rita', 1);
  for (const bad of ['123', '12345', 'abcd', 1234]) await no(setDoc(CODE('rita'), { code: bad }));
  await no(setDoc(CODE('dan'), { code: '1234' })); await ok(getDoc(CODE('rita'))); await ok(setDoc(CODE('rita'), { code: '1234' }));
  await ok(getDoc(CODE('rita'))); await no(getDoc(CODE('dan'))); await no(getDoc(CODE('eve'))); await no(setDoc(CODE('rita'), { code: '9999' })); await no(deleteDoc(CODE('dan')));
});
test('trip: status only moves forward, and starting needs the code', async () => {
  await onRide(); await no(step('riding', { code: '1234' })); await setDoc(CODE('rita'), { code: '1234' });
  await no(step('coming', {}, db('rita'))); await no(step('coming', {}, db('eve'))); await no(step('flying')); await no(step('done')); await no(step('coming', { code: '0000' }));
  await ok(step('coming')); await ok(step('here')); await no(step('coming')); await no(step('riding')); await no(step('riding', { code: '1235' })); await no(step('riding', { code: '1234', status: 'declined' }));
  await ok(step('riding', { code: '1234' })); await no(step('done', { code: '0000' })); await ok(step('done')); await no(step('riding', { code: '1234' }));
});
test('trip: status needs an accepted seat, near the ride time', async () => {
  await startNow(); await askNow('rita'); await no(step('coming')); await no(askNow('rob', { step: 'done' })); await no(askNow('rob', { code: '1111' }));
  await ask('rob').catch(() => {}); START = inHours(5); await seed(d => setDoc(doc(d, 'rides/r'), ride())); await seed(d => setDoc(R(d, 'rita'), req('rita', { status: 'accepted' }))); await no(step('coming')); await no(spot());
  await seed(d => updateDoc(doc(d, 'rides/r'), { startsAt: mins(50) })); await ok(step('coming')); await ok(spot());
  await seed(d => updateDoc(doc(d, 'rides/r'), { startsAt: mins(-109) })); await no(step('here')); await no(spot()); await no(look('rita')); await ok(look('dan'));
});
test('trip: asking again starts a fresh trip', async () => {
  await onRide(); await ok(step('coming')); const d = db('rita'), b = writeBatch(d);
  b.update(R(d, 'rita'), { status: 'cancelled', updatedAt: now() }); b.update(doc(d, 'rides/r'), { taken: 0 }); await ok(b.commit());
  await no(updateDoc(R(d, 'rita'), { status: 'pending', updatedAt: now() }));
  await ok(updateDoc(R(d, 'rita'), { status: 'pending', updatedAt: now(), step: deleteField(), code: deleteField() }));
});
test('trip: only riders on board see where the driver is', async () => {
  await onRide(); await askNow('rob'); await ok(spot()); await ok(spot({ lat: 17.3 }));
  for (const bad of [{ lat: 95 }, { lng: '78' }, { at: inHours(-1) }, { speed: 40 }]) await no(spot(bad));
  await no(spot({}, 'rita')); await ok(look('rita')); await no(look('rob')); await no(look('eve')); await no(getDocs(collection(db('rita'), 'rides/r/live')));
  await setDoc(CODE('rita'), { code: '1234' }); await step('riding', { code: '1234' }); await ok(look('rita')); await step('done'); await no(look('rita'));
  await no(deleteDoc(doc(db('rita'), 'rides/r/live/driver'))); await ok(updateDoc(doc(db('dan'), 'rides/r'), { status: 'cancelled' })); await no(spot()); await ok(deleteDoc(doc(db('dan'), 'rides/r/live/driver')));
});

/* ---------- All Hyderabad ---------- */
// Places in app/city.js: 63 LB Nagar, 25 Dilsukhnagar, 52 Khairatabad, 42 HITEC City, 32 Gachibowli, 36 Ghatkesar, 94 airport
const city = (x = {}) => ride({ area: 'city', from: 63, to: 42, mins: 56, cost: 65, startsAt: inHours(20), ...x });
const cityReq = (uid, x = {}) => req(uid, { stop: 25, drop: 52, startsAt: START, ...x });
const cityUp = async (x = {}) => { START = x.startsAt || inHours(20); await seed(d => setDoc(doc(d, 'rides/r'), city({ startsAt: START, ...x }))); };
const cityAsk = (uid, x) => { const d = db(uid), b = writeBatch(d); b.set(R(d, uid), cityReq(uid, x)); b.set(doc(R(d, uid), 'private/rider'), { phone: '' }); return b.commit(); };

test('city: posting rides, with cost capped by distance', async () => {
  const p = (x, uid = 'dan') => setDoc(doc(db(uid), 'rides/new' + Math.random()), city(x));
  await ok(p()); await ok(p({ cost: 85 })); await ok(p({ startsAt: Timestamp.now() })); await ok(p({ vehicle: 'bike', seats: 1, cost: 70 })); await ok(p({ from: 25, to: 63, mins: 15, cost: 15 })); await ok(p({ seats: 6, cost: 45 }));
  for (const bad of [{ cost: 141 }, { cost: 125 }, { from: 25, to: 63, mins: 15, cost: 40 }, { vehicle: 'bike', seats: 1, cost: 110 }, { seats: 6, cost: 95 }, { mins: 241 }, { from: 25, to: 63, mins: 90, cost: 15 }, { mins: '56' }, { from: 116 }, { to: 63 }, { to: -1 }, { area: 'moon' }, { further: 'Koti' }, { dir: 'back' }, { startsAt: inHours(-1) }, { startsAt: inHours(24 * 10) }, { driver: 'rita' }, { taken: 1 }]) await no(p(bad));
  const { mins: _, ...noMins } = city(); await no(setDoc(doc(db('dan'), 'rides/x'), noMins)); await no(setDoc(doc(db('dan'), 'rides/x'), ride({ mins: 20 })));
  await cityUp(); await no(updateDoc(doc(db('dan'), 'rides/r'), { cost: 60 })); await no(updateDoc(doc(db('dan'), 'rides/r'), { to: 32 })); await cityUp({ cost: 95 }); await no(updateDoc(doc(db('dan'), 'rides/r'), { seats: 6 }));
});
test('city: riders ask only for a trip on the way', async () => {
  await cityUp(); await no(cityAsk('rita', { drop: 36 })); await no(cityAsk('rita', { stop: 94 })); await no(cityAsk('rita', { stop: 42, drop: 63 })); await no(cityAsk('rita', { drop: 25 })); await no(cityAsk('rita', { drop: 116 }));
  await no(ask('rob', { stop: 2, startsAt: START })); await ok(cityAsk('rita')); await ok(accept('rita', 1));
});
test('city: seats close at the expected arrival, chat an hour later', async () => {
  await cityUp({ startsAt: mins(-20) }); await ok(cityAsk('rita')); await ok(accept('rita', 1));
  await cityUp({ startsAt: mins(-50) }); await ok(cityAsk('eve')); await cityUp({ startsAt: mins(-57) }); await no(cityAsk('rob'));
  const say = () => setDoc(doc(db('rita'), 'rides/r/messages/m' + Math.random()), { by: 'rita', name: 'rita', text: 'hi', createdAt: now() });
  await ok(say()); await cityUp({ startsAt: mins(-115) }); await ok(say()); await cityUp({ startsAt: mins(-118) }); await no(say());
});
test('city: a wanted post and an offered seat must match', async () => {
  const want = (x = {}) => setDoc(doc(db('rita'), 'wanted/rita'), { rider: 'rita', riderName: 'rita', from: 25, to: 52, area: 'city', createdAt: now(), ...x });
  await ok(want()); for (const bad of [{ from: 116 }, { to: 25 }, { area: 'road' }, { place: 'home' }]) await no(want(bad));
  await no(setDoc(doc(db('rita'), 'wanted/rita'), { rider: 'rita', riderName: 'rita', from: 25, to: 52, createdAt: now() }));
  await cityUp({ startsAt: mins(5) });
  const invite = (x = {}) => { const d = db('dan'), b = writeBatch(d); b.set(R(d, 'rita'), cityReq('rita', { status: 'invited', ...x })); b.set(doc(R(d, 'rita'), 'private/driver'), { phone: '', upi: 'dan@upi' }); return b.commit(); };
  await no(invite({ drop: 42 })); await ok(invite());
  await seed(async d => { await deleteDoc(R(d, 'rita')); await setDoc(doc(d, 'wanted/rita'), { rider: 'rita', riderName: 'rita', from: 2, to: 5, createdAt: now() }); });
  await no(invite({ stop: 2, drop: 5 }));
});
test('city: trip status and position work the same way', async () => {
  await cityUp({ startsAt: mins(10) }); await cityAsk('rita'); await accept('rita', 1); await setDoc(CODE('rita'), { code: '1234' });
  await ok(step('coming')); await ok(spot()); await ok(look('rita')); await no(step('riding', { code: '9999' })); await ok(step('riding', { code: '1234' })); await ok(step('done')); await no(look('rita'));
});
test('city: only the driver who accepted sees the exact pickup pin', async () => {
  const pin = (d, uid = 'rita') => doc(R(d, uid), 'private/pin'), spot = { lat: 17.3985, lng: 78.429, name: 'Blue Towers' };
  const come = (x = {}, p = spot) => { const d = db('rita'), b = writeBatch(d); b.set(R(d, 'rita'), cityReq('rita', { come: 9, ...x })); b.set(pin(d), p); return b.commit(); };
  await cityUp();
  for (const n of [0, 51, 2.5, '9']) await no(come({ come: n }));
  for (const p of [{ ...spot, lat: 28 }, { ...spot, lng: '78' }, { ...spot, name: 'x'.repeat(81) }, { ...spot, name: '' }, { ...spot, extra: 1 }, { lat: 17.4, lng: 78.4 }]) await no(come({}, p));
  await ok(come());
  await ok(getDoc(pin(db('rita')))); await no(getDoc(pin(db('dan')))); await no(getDoc(pin(db('eve')))); await no(setDoc(pin(db('dan')), spot)); await no(setDoc(pin(db('eve')), spot));
  await no(updateDoc(R(db('dan'), 'rita'), { come: 2, updatedAt: now() }));
  await ok(accept('rita', 1)); await ok(getDoc(pin(db('dan')))); await no(getDoc(pin(db('eve')))); await no(getDoc(pin(db('rob'))));
  await seed(d => updateDoc(R(d, 'rita'), { step: 'done' })); await no(getDoc(pin(db('dan'))));
  await seed(d => updateDoc(R(d, 'rita'), { step: deleteField(), startsAt: mins(-241) })); await no(getDoc(pin(db('dan'))));
  await seed(d => updateDoc(R(d, 'rita'), { startsAt: START, status: 'cancelled' })); await no(getDoc(pin(db('dan')))); await no(setDoc(pin(db('rita')), spot)); await ok(deleteDoc(pin(db('rita'))));
});
test('city: a pin needs a request that asks for it', async () => {
  await cityUp(); await ok(cityAsk('rita')); await no(setDoc(doc(R(db('rita'), 'rita'), 'private/pin'), { lat: 17.4, lng: 78.4, name: 'Here' }));
  await seed(d => updateDoc(R(d, 'rita'), { status: 'cancelled' }));
  const d = db('rita'), b = writeBatch(d); b.update(R(d, 'rita'), { status: 'pending', come: 4, updatedAt: now() }); b.set(doc(R(d, 'rita'), 'private/pin'), { lat: 17.4, lng: 78.4, name: 'Here' }); await ok(b.commit());
});
test('city: an offered seat carries the same pickup distance', async () => {
  const want = (x = {}) => setDoc(doc(db('rita'), 'wanted/rita'), { rider: 'rita', riderName: 'rita', from: 25, to: 52, area: 'city', createdAt: now(), ...x });
  await no(want({ come: 51 })); await no(want({ come: 0 })); await ok(want({ come: 7 })); await cityUp({ startsAt: mins(5) });
  const invite = x => { const d = db('dan'), b = writeBatch(d); b.set(R(d, 'rita'), cityReq('rita', { status: 'invited', ...x })); b.set(doc(R(d, 'rita'), 'private/driver'), { phone: '', upi: 'dan@upi' }); return b.commit(); };
  await no(invite({})); await no(invite({ come: 3 })); await ok(invite({ come: 7 }));
  const d = db('rita'), b = writeBatch(d); b.update(R(d, 'rita'), { status: 'accepted', updatedAt: now() }); b.update(doc(d, 'rides/r'), { taken: 1 }); b.set(doc(R(d, 'rita'), 'private/rider'), { phone: '' }); b.set(doc(R(d, 'rita'), 'private/pin'), { lat: 17.4, lng: 78.4, name: 'Here' }); await ok(b.commit());
  await ok(getDoc(doc(R(db('dan'), 'rita'), 'private/pin')));
});

/* ---------- Place names, seats by stretch, no edits once joined ---------- */
// 63 LB Nagar, 25 Dilsukhnagar, 52 Khairatabad, 42 HITEC City
const seat = (uid, status, change, by = 'dan') => { const d = db(by), b = writeBatch(d); b.update(R(d, uid), { status, updatedAt: now() }); b.update(doc(d, 'rides/r'), change); if (status === 'accepted') b.set(doc(R(d, uid), by === 'dan' ? 'private/driver' : 'private/rider'), by === 'dan' ? { phone: '', upi: 'dan@upi' } : { phone: '' }); return b.commit(); };
const bike = x => cityUp({ vehicle: 'bike', seats: 1, cost: 40, ...x });

test('a driver can name the start and end of a city ride', async () => {
  const p = x => setDoc(doc(db('dan'), 'rides/new' + Math.random()), city(x));
  await ok(p({ fromName: 'Green Tower Offices' })); await ok(p({ fromName: 'A', toName: 'x'.repeat(60) }));
  await ok(p({ fromName: 'Office', fromAt: [17.445, 78.389], toName: 'Home', toAt: [17.35, 78.55] }));
  for (const bad of [{ fromName: '' }, { toName: 'x'.repeat(61) }, { fromName: 5 }, { fromAt: [17.4, 78.4] }, ...[[17.4], [17.4, 78.4, 1], ['17.4', 78.4], [28.6, 77.2], 'here'].map(toAt => ({ toName: 'x', toAt }))]) await no(p(bad));
  await no(setDoc(doc(db('dan'), 'rides/road'), ride({ fromName: 'My office' })));
  await cityUp(); for (const u of ['dan', 'rita']) await no(updateDoc(doc(db(u), 'rides/r'), { fromName: 'Somewhere else' }));
});
test('one seat can carry one rider after another', async () => {
  await no(setDoc(doc(db('dan'), 'rides/x'), city({ legs: [] }))); await bike();
  await ok(cityAsk('rita', { stop: 63, drop: 25 })); await ok(seat('rita', 'accepted', { taken: 1, legs: ['63-25'] }));
  await ok(cityAsk('rob', { stop: 25, drop: 42 })); await no(seat('rob', 'accepted', { taken: 1 })); await no(seat('rob', 'accepted', { taken: 2, legs: ['63-25', '25-42'] })); await ok(seat('rob', 'accepted', { taken: 1, legs: ['63-25', '25-42'] }));
  // Dropping the first rider frees only their stretch.
  await ok(updateDoc(doc(db('dan'), 'rides/r'), { taken: 1, legs: ['25-42'] }));
});
test('a full ride without stretches still takes nobody', async () => {
  await bike({ taken: 1 }); await no(cityAsk('rita')); await bike({ taken: 1, legs: ['63-25'] }); await ok(cityAsk('rita'));
  await cityUp({ taken: 1, legs: ['63-25'], startsAt: mins(-57) }); await no(cityAsk('rob'));
});
test('riders move only their own stretch', async () => {
  await cityUp({ seats: 3 }); await cityAsk('rita', { stop: 63, drop: 25 }); await cityAsk('rob', { stop: 25, drop: 42 });
  await seat('rita', 'accepted', { taken: 1, legs: ['63-25'] }); await seat('rob', 'accepted', { taken: 1, legs: ['63-25', '25-42'] });
  const up = (uid, x) => updateDoc(doc(db(uid), 'rides/r'), x);
  for (const x of [{ legs: [] }, { legs: ['25-42'] }, { taken: 0 }, { taken: 0, legs: ['25-42'] }]) { await no(up('rita', x)); await no(up('eve', x)); }
  await no(updateDoc(R(db('rita'), 'rita'), { status: 'cancelled', updatedAt: now() }));
  for (const x of [{ taken: 0 }, { taken: 1, legs: [] }, { taken: 1, legs: ['1-2'] }, { taken: 2, legs: ['25-42'] }, { taken: 1, legs: deleteField() }, { taken: 1, legs: ['25-42'], cost: 1 }]) await no(seat('rita', 'cancelled', x, 'rita'));
  await ok(seat('rita', 'cancelled', { taken: 1, legs: ['25-42'] }, 'rita')); await ok(seat('rob', 'cancelled', { taken: 0, legs: [] }, 'rob'));
});
test('a busy car with many stretches stays within what a rule may compute', async () => {
  const legs = Array.from({ length: 19 }, () => '63-25'), pin = { lat: 17.4, lng: 78.4, name: 'Here' };
  await cityUp({ seats: 6, cost: 45, taken: 5, legs, fromName: 'x'.repeat(60), toName: 'y'.repeat(60), fromAt: [17.445, 78.389], toAt: [17.35, 78.55], startsAt: mins(-15) });
  const d = db('rob'), b = writeBatch(d); b.set(R(d, 'rob'), cityReq('rob', { stop: 25, drop: 42, come: 9 })); b.set(doc(R(d, 'rob'), 'private/rider'), { phone: '' }); b.set(doc(R(d, 'rob'), 'private/pin'), pin); await ok(b.commit());
  await ok(seat('rob', 'accepted', { taken: 5, legs: [...legs, '25-42'] })); await no(seat('rob', 'declined', { taken: 7, legs }));
  const e = db('rob'), c = writeBatch(e); c.update(R(e, 'rob'), { status: 'cancelled', updatedAt: now() }); c.delete(doc(R(e, 'rob'), 'private/pin')); c.update(doc(e, 'rides/r'), { taken: 5, legs }); await ok(c.commit());
});
test('an offered seat on the rest of the way', async () => {
  await bike({ startsAt: mins(-15), taken: 1, legs: ['63-25'] }); await setDoc(doc(db('rita'), 'wanted/rita'), { rider: 'rita', riderName: 'rita', from: 25, to: 52, area: 'city', createdAt: now() });
  const d = db('dan'), b = writeBatch(d); b.set(R(d, 'rita'), cityReq('rita', { status: 'invited' })); b.set(doc(R(d, 'rita'), 'private/driver'), { phone: '', upi: 'dan@upi' }); await ok(b.commit());
  for (const x of [{ taken: 2, legs: ['63-25', '25-52'] }, { taken: 1, legs: ['25-52'] }, { taken: 1 }]) await no(seat('rita', 'accepted', x, 'rita'));
  await ok(seat('rita', 'accepted', { taken: 1, legs: ['63-25', '25-52'] }, 'rita'));
});
test('nothing can be edited once a rider has joined', async () => {
  const change = x => updateDoc(doc(db('dan'), 'rides/r'), x);
  await ok(change({ model: 'Red i20' })); await ask('rita'); await ok(change({ note: 'Blue gate' })); await accept('rita', 1);
  for (const x of [{ model: 'Black Swift' }, { note: 'New place' }, { seats: 4 }, { cost: 40 }, { startsAt: inHours(30) }]) await no(change(x));
  await ok(change({ status: 'cancelled' }));
});
const needIt = (x = {}) => ({ from: 0, to: 7, days: [1, 2, 3], time: '08:30', until: inHours(24 * 28), ...x });
function addNeed(uid, id, ids, x, last = id) { const d = db(uid), b = writeBatch(d); b.set(doc(d, 'needs', id), needIt(x)); b.set(doc(d, 'mytrips', uid), { ids, last }); return b.commit(); }
function dropNeed(uid, id, ids) { const d = db(uid), b = writeBatch(d); b.delete(doc(d, 'needs', id)); b.set(doc(d, 'mytrips', uid), { ids, last: id }); return b.commit(); }
const [N1, N2] = ['needaaaaaaaa1', 'needaaaaaaaa2'];
test('needs: a rider asks for a trip and members see it without a name', async () => {
  await ok(addNeed('rita', N1, [N1])); await ok(addNeed('rita', N2, [N1, N2], { from: 63, to: 25, area: 'city' }));
  await ok(getDocs(query(collection(db('dan'), 'needs'), where('until', '>', Timestamp.now()), orderBy('until', 'desc'))));
  await no(getDocs(collection(db('noprofile'), 'needs'))); await no(getDoc(doc(db('dan'), 'mytrips/rita'))); await no(getDocs(collection(db('dan'), 'mytrips')));
  await ok(getDoc(doc(db('rita'), 'mytrips/rita')));
  await no(updateDoc(doc(db('rita'), 'needs', N1), { time: '09:30' }));
});
test('needs: bad trips are refused', async () => {
  for (const x of [{ rider: 'rita' }, { from: 7 }, { from: 0, to: 3 }, { from: 0, to: 0 }, { area: 'city', from: 63, to: 500 }, { area: 'mars' }, { days: [] }, { days: [7] }, { days: ['1'] }, { days: 3 }, { days: [1, 1, 1, 1, 1, 1, 1, 1] }, { time: '25:00' }, { time: '8:30' }, { time: '08:30 call me' }, { until: inHours(-1) }, { until: inHours(24 * 40) }, { until: 'later' }]) await no(addNeed('rita', N1, [N1], x));
  await no(setDoc(doc(db('rita'), 'needs', N1), needIt()));
  await no(setDoc(doc(db('rita'), 'mytrips/rita'), { ids: [N1], last: N1 }));
  await no(addNeed('rita', N1, [N1, N2])); await no(addNeed('rita', N1, [N1], {}, N2));
});
test('needs: at most 5, and nobody can touch another member\'s', async () => {
  await ok(addNeed('rita', N1, [N1]));
  for (const f of [() => deleteDoc(doc(db('eve'), 'needs', N1)), () => dropNeed('eve', N1, []), () => setDoc(doc(db('eve'), 'mytrips/eve'), { ids: [N1], last: N1 }), () => addNeed('eve', N1, [N1]), () => deleteDoc(doc(db('rita'), 'needs', N1)), () => setDoc(doc(db('rita'), 'mytrips/rita'), { ids: [], last: N1 }), () => deleteDoc(doc(db('rita'), 'mytrips/rita'))]) await no(f());
  const ids = [N1]; for (let i = 0; i < 4; i++) { ids.push('needbbbbbbbb' + i); await ok(addNeed('rita', ids.at(-1), [...ids])); }
  await no(addNeed('rita', 'needcccccccc', [...ids, 'needcccccccc']));
  while (ids.length) { const id = ids.shift(); await ok(dropNeed('rita', id, [...ids])); }
  await ok(deleteDoc(doc(db('rita'), 'mytrips/rita')));
});
test('badges: only the domain of your own confirmed work email', async () => {
  const as = (uid, email) => doc(env.authenticatedContext(uid, { email, email_verified: true }).firestore(), 'badges', uid), rita = as('rita', 'Rita@Work.co.in');
  await ok(setDoc(rita, { work: 'work.co.in' })); await ok(getDoc(doc(db('dan'), 'badges/rita'))); await no(getDoc(doc(db('noprofile'), 'badges/rita')));
  for (const x of [{ work: 'tcs.com' }, { work: 'Rita@Work.co.in' }, { work: 'work.co.in', name: 'x' }, {}]) await no(setDoc(rita, x));
  for (const m of ['gmail.com', 'yahoo.co.in', 'outlook.com', 'rediffmail.com']) await no(setDoc(as('rob', 'rob@' + m), { work: m }));
  await no(setDoc(doc(as('eve', 'eve@work.co.in').firestore, 'badges/rob'), { work: 'work.co.in' })); await no(deleteDoc(doc(db('eve'), 'badges/rita')));
  await ok(deleteDoc(rita));
});
test('only organisers read reports, and nobody changes them', async () => {
  await ok(setDoc(doc(db('rita'), 'reports/x'), { by: 'rita', who: 'dan', rideId: 'r', why: 'unsafe', createdAt: now() }));
  await no(getDoc(doc(db('rita'), 'reports/x'))); await no(getDocs(collection(db('dan'), 'reports')));
  await seed(d => setDoc(doc(d, 'admins/eve'), {})); await ok(getDocs(query(collection(db('eve'), 'reports'), orderBy('createdAt', 'desc'))));
  await no(updateDoc(doc(db('eve'), 'reports/x'), { why: 'fake' })); await no(deleteDoc(doc(db('eve'), 'reports/x')));
});
