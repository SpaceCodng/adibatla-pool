// Fills the LOCAL test tools with made-up members and rides. It cannot reach the real project.
// Run while the emulators are on: node tests/seed.mjs
// Test logins: driver@example.com and rider@example.com, password: local-test-only
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, Timestamp } from 'firebase/firestore';
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const post = (path, body, owner) => fetch(`${AUTH}/${path}?key=demo`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(owner && { Authorization: 'Bearer owner' }) }, body: JSON.stringify(body) }).then(r => r.json());
await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-pool/accounts', { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
const env = await initializeTestEnvironment({ projectId: 'demo-pool', firestore: { host: '127.0.0.1', port: 8080 } });
await env.clearFirestore();
const now = Timestamp.now();
async function member(name, email, phone, role) {
  const { localId } = await post('accounts:signUp', { email, password: 'local-test-only' });
  await post('accounts:update', { localId, emailVerified: true }, true);
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'users', localId), { name, phone, upi: role === 'rider' ? '' : name.toLowerCase() + '@example', stop: 0, role, adult: true, createdAt: now }));
  return localId;
}
const dana = await member('Dana', 'driver@example.com', '9000000001', 'driver');
const riya = await member('Riya', 'rider@example.com', '9000000002', 'rider');
const omar = await member('Omar', 'omar@example.com', '9000000003', 'both');
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const when = (n, t) => Timestamp.fromDate(new Date(`${day(n)}T${t}:00+05:30`));
await env.withSecurityRulesDisabled(async c => {
  const d = c.firestore();
  const ride = (id, driver, driverName, n, t, x = {}) => setDoc(doc(d, 'rides', id), { driver, driverName, dir: 'out', vehicle: 'car', model: 'Grey Swift', home: 0, startsAt: when(n, t), seats: 3, taken: 0, cost: 50, helmet: false, note: '', status: 'open', createdAt: now, ...x });
  for (const n of [1, 2, 3]) {
    await ride('d-out' + n, dana, 'Dana', n, '08:15', { note: 'Meet near the metro pillar.' });
    await ride('d-back' + n, dana, 'Dana', n, '17:45', { dir: 'back', further: 'Dilsukhnagar, Koti' });
    await ride('o-out' + n, omar, 'Omar', n, '08:40', { vehicle: 'bike', model: 'Black Shine', seats: 1, cost: 30, helmet: true });
    await ride('o-back' + n, omar, 'Omar', n, '18:20', { dir: 'back', vehicle: 'bike', model: 'Black Shine', seats: 1, cost: 30, helmet: true });
  }
  // Dana is the organiser. Last week: 2 rides offered, 1 cancelled, 1 seat accepted.
  await setDoc(doc(d, 'admins', dana), {});
  await ride('old1', dana, 'Dana', -7, '08:15', { taken: 1 });
  await ride('old2', omar, 'Omar', -7, '08:40');
  await ride('old3', omar, 'Omar', -7, '18:20', { status: 'cancelled' });
  await setDoc(doc(d, 'requests', 'old1_' + riya), { rideId: 'old1', rider: riya, riderName: 'Riya', driver: dana, driverName: 'Dana', stop: 0, startsAt: when(-7, '08:15'), status: 'accepted', createdAt: now, updatedAt: now });
  await setDoc(doc(d, 'requests', 'd-out1_' + omar), { rideId: 'd-out1', rider: omar, riderName: 'Omar', driver: dana, driverName: 'Dana', stop: 2, startsAt: when(1, '08:15'), status: 'pending', createdAt: now, updatedAt: now });
  await setDoc(doc(d, 'requests', 'd-out1_' + omar, 'private', 'rider'), { phone: '9000000003' });
});
await env.cleanup();
console.log('Seeded 3 members and 15 rides');
