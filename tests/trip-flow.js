// The live trip page as two made-up people with a pretend GPS, against the local test tools only.
// Run node tests/seed.mjs first, open /app/ on 127.0.0.1, then in the console:
//   (await import('/tests/trip-flow.js')).default()
import { ROAD, STOP_AT } from '/app/road.js?v=1';
// Road km from LB Nagar to a stop: walk the road in tiny steps and stop where it passes closest.
const flat = p => [p[0] * 110.6, p[1] * 105.6];
const way = i => { const s = flat(STOP_AT[i]); let best = [9, 0], km = 0; for (let n = 1; n < ROAD.length; n++) { const a = flat(ROAD[n - 1]), b = flat(ROAD[n]), len = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let t = 0; t <= 1; t += .02) { const d = Math.hypot(a[0] + t * (b[0] - a[0]) - s[0], a[1] + t * (b[1] - a[1]) - s[1]); if (d < best[0]) best = [d, km + t * len]; } km += len; } return best[1]; };
const PICK = STOP_AT[2];
export default async function flow() {
  if (location.hostname !== '127.0.0.1') throw Error('Local test copy only');
  const log = [], $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], text = () => $('#app').innerText + $$('#app .more:not([open]) > div').map(x => '\n' + x.textContent).join('');
  const ck = (name, ok) => log.push((ok ? 'ok   ' : 'FAIL ') + name);
  const wait = async (what, fn) => { for (let i = 0; i < 90; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 60)); } throw Error(`waited for ${what}; page says: ${text().slice(0, 500)} | ${$('#toast').innerText}`); };
  const click = async s => { await wait(s, () => $(s) && !$(s).disabled); $(s).click(); };
  const nav = async h => { location.hash = h; await new Promise(r => setTimeout(r, 120)); };
  const signOut = async () => { await nav('#/account'); await click('[data-act=signout]'); await wait('sign-in page', () => $('[data-form=signin]')); };
  const signIn = async (n, page) => { $('#email').value = n + '@example.com'; $('#password').value = 'local-test-only'; $('[data-form=signin]').requestSubmit(); await wait('signed in', () => !$('.tabs').hidden); await nav(page); };
  const DB = 'http://127.0.0.1:8080/v1/projects/demo-pool/databases/(default)/documents/', boss = { headers: { Authorization: 'Bearer owner' } };
  const v = x => typeof x === 'boolean' ? { booleanValue: x } : x instanceof Date ? { timestampValue: x.toISOString() } : Number.isInteger(x) ? { integerValue: x } : typeof x === 'number' ? { doubleValue: x } : { stringValue: x };
  const put = (p, o, only) => fetch(DB + p + (only ? '?' + Object.keys(o).map(k => 'updateMask.fieldPaths=' + k).join('&') : ''), { method: 'PATCH', ...boss, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(o).map(([k, x]) => [k, v(x)])) }) });
  const has = p => fetch(DB + p, boss).then(r => r.ok);
  // Pretend phone: counts what would be felt and heard
  let buzz = 0, beeps = 0; Object.defineProperty(navigator, 'vibrate', { configurable: true, value: p => { if (Array.isArray(p)) buzz++; return true; } });
  const start = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (t) { beeps++; return start.call(this, t); }; dispatchEvent(new Event('pointerup'));
  const near = () => $('#toast').innerText.includes('Dana is near');
  // Pretend GPS
  let here = { latitude: 17.34957, longitude: 78.548 }, watcher = null;
  const at = (lat, lng) => { here = { latitude: lat, longitude: lng }; watcher?.({ coords: here }); };
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: ok => setTimeout(() => ok({ coords: here }), 5), watchPosition: ok => { watcher = ok; return 1; }, clearWatch: () => { watcher = null; } } });
  try {
    await wait('page', () => $('[data-form=signin]') || !$('.tabs').hidden); if (!$('.tabs').hidden) await signOut();
    const users = (await (await fetch(DB + 'users', boss)).json()).documents, id = n => users.find(d => d.fields.name.stringValue === n).name.split('/').pop();
    const dana = id('Dana'), riya = id('Riya'), t = new Date(), starts = new Date(+t + 5 * 6e4), q = 'requests/t1_' + riya;
    await put('rides/t1', { driver: dana, driverName: 'Dana', dir: 'out', from: 0, to: 6, home: 0, vehicle: 'car', model: 'Grey Swift', startsAt: starts, seats: 3, taken: 1, cost: 50, helmet: false, note: '', status: 'open', createdAt: t });
    await put(q, { rideId: 't1', rider: riya, riderName: 'Riya', driver: dana, driverName: 'Dana', stop: 2, drop: 4, startsAt: starts, status: 'accepted', createdAt: t, updatedAt: t });
    await put(q + '/private/rider', { phone: '' }); await put(q + '/private/driver', { phone: '9000000001', upi: 'dana@example' });

    await signIn('rider', '#/green'); await wait('no savings', () => text().includes('Nothing saved yet')); ck('an old seat without a drop-off does not count', !$('#cert')); await nav('#/trips'); await click('a[href="#/live/t1"]'); await wait('code', () => /^\d{4}$/.test($('.otp strong')?.innerText)); const code = $('.otp strong').innerText;
    ck('rider gets a 4-digit code and planned times', text().includes('Your seat is confirmed') && text().includes('by the planned time') && text().includes("isn't sharing a location"));
    ck('call button only for a shared number', $('#trip a[href="tel:+919000000001"]')?.innerText.includes('Call Dana'));
    await wait('map', () => $$('#map .leaflet-interactive').length >= 9); ck('map shows the road, stops, pickup and drop', $('#map').innerText.includes('Pickup: Hastinapuram') && $('#map').innerText.includes('Drop: Injapur') && !$('.carpin'));
    await nav('#/chat/t1'); await wait('chat', () => $('#calls a[href^="tel:"]')); ck('call button is at the top of the chat', $('#calls').getBoundingClientRect().top < $('#msgs').getBoundingClientRect().top);

    // The driver's position arrives while the rider's page is open.
    await nav('#/live/t1'); await put('rides/t1/live/driver', { lat: 17.34957, lng: 78.548, at: new Date() }); await wait('car', () => $('.carpin')); await wait('eta', () => text().includes('in about 11 min')); ck('rider sees the car and minutes to pickup', true); ck('no near alert while the driver is far', !near() && !buzz);
    await put('rides/t1/live/driver', { lat: PICK[0] + .0055, lng: PICK[1], at: new Date() }); await new Promise(r => setTimeout(r, 500)); ck('still none at 600 metres', !near() && !buzz);
    await nav('#/find'); await put('rides/t1/live/driver', { lat: PICK[0] + .004, lng: PICK[1], at: new Date() }); await wait('near alert', near); ck('near alert at 450 metres, on any page', buzz === 1); await new Promise(r => setTimeout(r, 300)); log.push(`${beeps || !navigator.userActivation?.hasBeenActive ? 'ok   ' : 'FAIL '}near alert plays a sound${beeps ? '' : ' (not checked: the browser needs a real tap first)'}`);
    await nav('#/live/t1'); await wait('near title', () => $('#trip h2').innerText === 'Dana is near your pickup');
    await put('rides/t1/live/driver', { lat: 17.33, lng: 78.5535, at: new Date() }); await wait('closer', () => /in about [01] min|now\./.test($('#trip p').innerText)); ck('time drops as the driver gets closer', true); ck('near alert comes only once', buzz === 1);
    await put('rides/t1/live/driver', { lat: 17.33, lng: 78.5535, at: new Date(Date.now() - 5 * 6e4) }); await wait('old', () => text().includes('Last location was 5 min ago')); ck('an old position is not shown as live', !$('.carpin') && text().includes('planned time'));
    await put(q, { step: 'coming' }, true); await wait('toast', () => $('#toast').innerText.includes('Dana is on the way')); ck('rider is told the driver is on the way', $('#trip h2').innerText.includes('on the way')); await fetch(DB + 'rides/t1/live/driver', { method: 'DELETE', ...boss }); await signOut();

    await signIn('driver', '#/live/t1'); await wait('driver page', () => $('[data-act=track]')); ck('driver never sees the code', !text().includes(code) && !$('.otp')); ck('location is off at first', !(await has('rides/t1/live/driver')) && text().includes('Off now'));
    await click('[data-act=track]'); await wait('sharing', () => $('[data-act=untrack]')); await wait('saved', () => has('rides/t1/live/driver')); ck('sharing starts only after a tap', text().includes('At pickup in about 11 min'));
    await wait('driver car', () => $('.carpin')); $('#trip [name=otp]').value = '12'; at(17.33, 78.5535); await new Promise(r => setTimeout(r, 200)); ck('updates are spaced out, typed code is kept', $('#trip [name=otp]').value === '12');
    await click('[data-act=step][data-to=here]'); await wait('arrived', () => text().includes('You told them you have arrived'));
    $('#trip [name=otp]').value = code === '0000' ? '1111' : '0000'; $('[data-form=otp]').requestSubmit(); await wait('wrong code', () => $('[data-form=otp] .error').innerText.includes('not right')); ck('wrong code does not start the ride', !$('[data-to=done]'));
    $('#trip [name=otp]').value = code; $('[data-form=otp]').requestSubmit(); await wait('started', () => $('[data-to=done]')); ck('right code starts the ride', text().includes('Ride started') && text().includes('Reaching'));
    await nav('#/trips'); ck('cannot remove a rider mid-ride', $$('section.mine').find(x => x.innerText.includes('Ragannaguda')) && !$$('[data-act=decline]').some(b => b.dataset.id.startsWith('t1_'))); ck('still sharing on other pages', await has('rides/t1/live/driver'));
    await nav('#/live/t1'); await click('[data-to=done]'); await wait('done', () => text().includes('Dropped off.')); await wait('position removed', async () => !(await has('rides/t1/live/driver'))); ck('location stops by itself after the last drop', !!$('[data-act=track]') && !watcher);
    ck('driver sees what the trip saved', /\d\.\d kg CO₂ saved by sharing/.test(text())); await nav('#/green'); ck('trip adds to the driver green savings', text().includes('\n1\nvehicle trip off the road') || text().includes('1\nvehicle trip')); await nav('#/live/t1');
    await click('[data-act=track]'); await wait('position removed again', async () => !(await has('rides/t1/live/driver')) || $('[data-act=untrack]')); await signOut(); await wait('gone', async () => !(await has('rides/t1/live/driver'))); ck('signing out removes the location', true);

    await signIn('rider', '#/live/t1'); await wait('reached', () => text().includes('You have reached Injapur')); ck('rider sees reached, share and UPI, no code', text().includes('Pay ₹15 straight to Dana') && $('.pay').innerText.includes('dana@example') && !$('.otp'));
    const km = way(4) - way(2); await nav('#/green'); await wait('savings', () => $('.green.big')); ck('rider saving matches the distance', $('.green.big').innerText.includes((km * .13).toFixed(1) + ' kg') && $('.green.big').innerText.includes(km.toFixed(1)) && $$('.counted li').length === 1);
    await new Promise(r => setTimeout(r, 400)); const px = $('#cert').getContext('2d').getImageData(10, 840, 1, 1).data; ck('certificate is drawn', px[0] === 12 && px[1] === 138); await nav('#/details'); $('#upi').value = 'riya@example'; $('[data-form=profile]').requestSubmit(); await wait('saved', () => $('#toast').innerText === 'Saved'); await nav('#/account'); ck('details are saved and shown in the menu', text().includes('riya@example')); await signOut();
    await signIn('omar', '#/live/t1'); await wait('closed', () => text().includes('This trip is closed')); ck('others cannot open the trip', !$('#map')); await signOut();
  } catch (e) { log.push('STOPPED ' + e.message); }
  OscillatorNode.prototype.start = start;
  return log.join('\n');
}
