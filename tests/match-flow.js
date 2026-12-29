// Swiping through rides that pass your way, with each one on the map, against the local test tools only.
// Run node tests/seed.mjs first, open /app/ on 127.0.0.1 in a phone-sized window, then in the console:
//   (await import('/tests/match-flow.js')).default()
import { PLACES } from '/app/city.js?v=1';
export default async function flow() {
  if (location.hostname !== '127.0.0.1') throw Error('Local test copy only');
  const log = [], $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], text = () => $('#app').innerText, pause = ms => new Promise(r => setTimeout(r, ms));
  const ck = (name, ok) => log.push((ok ? 'ok   ' : 'FAIL ') + name);
  const wait = async (what, fn) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await pause(60); } throw Error(`waited for ${what}; page says: ${text().slice(0, 500)} | ${$('#toast').innerText}`); };
  const click = async s => { await wait(s, () => $(s) && !$(s).disabled); $(s).click(); };
  const mode = m => click(`#c-nowMode-${m}`);
  const nav = async h => { location.hash = h; await pause(150); };
  const signOut = async () => { await nav('#/account'); await click('[data-act=signout]'); await wait('sign-in page', () => $('[data-form=signin]')); };
  const signIn = async (n, page) => { $('#email').value = n + '@example.com'; $('#password').value = 'local-test-only'; $('[data-form=signin]').requestSubmit(); await wait('signed in', () => !$('.tabs').hidden); await nav(page); };
  const type = (side, words) => { const i = $('#c-' + side); i.dispatchEvent(new Event('focusin', { bubbles: true })); i.value = words; i.dispatchEvent(new Event('input', { bubbles: true })); };
  const place = (side, words) => { type(side, words); $(`#c-${side}-list [data-place]`).click(); };
  const DB = 'http://127.0.0.1:8080/v1/projects/demo-pool/databases/(default)/documents/', boss = { headers: { Authorization: 'Bearer owner' } }, at = n => PLACES.findIndex(p => p[0] === n);
  const real = window.fetch, asked = [], LB = PLACES[at('LB Nagar Metro')], home = [LB[1] + .0041, LB[2] + .0032];
  let routesWork = true;
  // A made-up building search and route service instead of the real ones.
  window.fetch = (u, o) => {
    if (String(u).includes('photon')) return Promise.resolve(new Response(JSON.stringify({ features: /secret/i.test(u) ? [{ properties: { name: 'Secret Villa', district: 'Test Colony' }, geometry: { coordinates: [home[1], home[0]] } }] : [] })));
    if (!String(u).includes('router.project-osrm.org')) return real(u, o);
    asked.push(String(u)); if (!routesWork) return Promise.reject(Error('offline'));
    const pts = String(u).split('driving/')[1].split('?')[0].split(';').map(p => p.split(',').map(Number));
    return Promise.resolve(new Response(JSON.stringify({ code: 'Ok', routes: [{ geometry: { coordinates: pts.flatMap(([x, y]) => [[x, y], [x + .001, y]]) } }] })));
  };
  const v = x => Array.isArray(x) ? { arrayValue: { values: x.map(v) } } : x instanceof Date ? { timestampValue: x.toISOString() } : typeof x === 'string' ? { stringValue: x } : typeof x === 'boolean' ? { booleanValue: x } : Number.isInteger(x) ? { integerValue: '' + x } : { doubleValue: x };
  const tomorrow = new Date(Date.now() + 864e5); tomorrow.setHours(18, 0, 0, 0);
  const put = (id, driver, driverName, from, to, min, x = {}) => real(DB + 'rides/' + id, { ...boss, method: 'PATCH', body: JSON.stringify({ fields: Object.fromEntries(Object.entries({ driver, driverName, dir: 'out', home: 0, area: 'city', from: at(from), to: at(to), mins: 50, vehicle: 'car', model: 'Grey Swift', seats: 3, taken: 0, cost: 60, helmet: false, note: '', status: 'open', createdAt: new Date(), startsAt: new Date(+tomorrow + min * 6e4), ...x }).map(([k, y]) => [k, v(y)])) }) });
  const pins = () => $$('#pickmap .tag-at span').map(x => x.textContent.replace(/(Pickup|Drop)/, '$1 ')).join('|'), line = () => $$('#pickmap path').length;
  localStorage.removeItem('area');
  try {
    await wait('page', () => $('[data-form=signin]') || !$('.tabs').hidden); if (!$('.tabs').hidden) await signOut();
    const who = Object.fromEntries((await (await real(DB + 'users', boss)).json()).documents.map(d => [d.fields.name.stringValue, d.name.split('/').pop()]));
    await put('match1', who.Dana, 'Dana', 'LB Nagar Metro', 'HITEC City Metro', 0, { fromName: 'Dana Works', fromAt: [+(LB[1] + .001).toFixed(3), +LB[2].toFixed(3)] });
    await put('match2', who.Omar, 'Omar', 'Dilsukhnagar Metro', 'HITEC City Metro', 30, { vehicle: 'bike', seats: 1 });

    // 1. Two places fold the search, and the first ride is on the map.
    await signIn('rider', '#/find'); await click('#c-area-city'); ck('before two places are chosen, the search is open', !$('.folded') && !$('#pickbar').hidden);
    type('from', 'secret villa'); await wait('the pin', () => $('#c-from-list [data-hit]')); $('#c-from-list [data-hit]').click(); place('to', 'khairatabad'); await wait('a ride', () => $('.match'));
    ck('then it folds into one line', !!$('.folded') && $('.tripline').innerText.includes('Secret Villa') && $('.tripline').innerText.includes('Khairatabad') && $('#pickbar').hidden && getComputedStyle($('.fromto')).display === 'none');
    await wait('the ride on the map', () => pins().includes('Your start')); ck('the map shows where to get on and how far to walk', /Pickup \d+ m/.test(pins()) && pins().includes('Drop no walk')); ck('the card says the same', $('.match .hops').innerText.includes('Dana Works') && pins().includes($('.match .walkto').innerText.replace(' walk', '')));
    ck('the line is called rough until the road arrives', !$('#picknote').hidden); await wait('the road', () => $('#picknote').hidden && line()); ck('the road is asked for once', asked.length === 1);
    ck('the rider\'s own pin is never sent to the route service', !asked.some(u => u.includes(String(home[0].toFixed(4))) || u.includes(String(home[1].toFixed(4)))));

    // 2. Swiping to the next ride moves the map with it.
    place('from', 'dilsukh'); await wait('two rides', () => $$('.match').length === 2); await wait('the first of them', () => pins().includes('Pickup')); await pause(700); const before = asked.length, box = $('#cityfound .swipe'), lines = $$('#pickmap path').map(p => p.getAttribute('d')).join();
    box.scrollTo({ left: box.children[1].offsetLeft - box.children[0].offsetLeft, behavior: 'instant' }); await wait('the second ride', () => $$('#pickmap path').map(p => p.getAttribute('d')).join() !== lines); await wait('its road', () => asked.length === before + 1); ck('swiping moves the map to the next ride', asked.at(-1).includes(`${PLACES[at('Dilsukhnagar Metro')][2]},`));
    box.scrollTo({ left: 0, behavior: 'instant' }); await pause(800); ck('a road already seen is not asked for again', asked.length === before + 1);

    // 3. The walk, changing the search, and asking the driver to come.
    await click('.tripline'); ck('Change opens the search again', !$('.folded') && !$('#pickbar').hidden && !!$('.pills').offsetHeight && !pins()); await click('.walkto'); await wait('back on the map', () => $('.folded') && pins()); ck('tapping a walk shows it on the map', true);
    await click('.tripline'); type('from', 'secret villa'); await wait('the pin', () => $('#c-from-list [data-hit]')); $('#c-from-list [data-hit]').click(); const come = $('.come'); come.checked = true; come.dispatchEvent(new Event('change', { bubbles: true })); await wait('no walk', () => pins().includes('at your pin')); ck('asking the driver to come removes the walk', $('.match .walkto').innerText === 'Comes to you' && !pins().includes('Your start'));
    ck('the card names the rider\'s own place, not the listed one', $('.match .hops li').innerText.includes('Secret Villa')); const inView = () => { const m = $('#pickmap').getBoundingClientRect(), end = $('main').getBoundingClientRect().top; return $$('#pickmap .tag-at.meet span').every(x => { const b = x.getBoundingClientRect(); return b.top >= m.top && b.bottom <= end && b.left >= m.left && b.right <= m.right; }); };
    scrollTo(0, 0); await pause(300); ck('a new search shows the whole trip, not the walk looked at before', $$('#pickmap .tag-at.meet').length === 2 && inView());
    $('.match .walkto').click(); await pause(80); $('.match .walkto').click(); await pause(700); ck('so do two quick taps on a walk', inView());
    routesWork = false; const tries = asked.length; place('to', 'begumpet'); if ($('.match')) { await wait('a new road is tried', () => asked.length > tries); await pause(200); } ck('without the route service the rough line stays, and says so', !$('#picknote').hidden && line() > 0 && pins().includes('Drop'));
    await click('.match [data-act=askSeat]'); await wait('asked', () => $('.match .tag')?.innerText === 'Waiting'); ck('a seat can be asked for from the card', true);

    // 4. The seat is accepted and the driver shares a live location: My rides says how far they are.
    const id = $('.match .tag').closest('.match').dataset.ride, soon = new Date(Date.now() + 12e5); let q; // the card changes before the request has reached the database
    await wait('the saved request', async () => q = (await (await real(DB + 'requests?pageSize=50', boss)).json()).documents.find(d => d.fields.rideId.stringValue === id));
    const patch = (path, x) => real(`${DB}${path}?${Object.keys(x).map(k => 'updateMask.fieldPaths=' + k).join('&')}`, { ...boss, method: 'PATCH', body: JSON.stringify({ fields: Object.fromEntries(Object.entries(x).map(([k, y]) => [k, v(y)])) }) });
    await patch('rides/' + id, { startsAt: soon, taken: 1 }); await patch('requests/' + q.name.split('/').pop(), { status: 'accepted', startsAt: soon }); await nav('#/trips'); await wait('the seat', () => $('.liveline')); ck('nothing is shown until the driver shares', !$('.liveline').innerText);
    await patch(`rides/${id}/live/driver`, { lat: home[0] + .02, lng: home[1], at: new Date() }); await wait('the live line', () => $('.liveline').innerText); ck('then My rides says when the driver reaches the pickup', /Live At your pickup (in about \d+ min|now)/.test($('.liveline').innerText));
    // The offer form draws the road from the driver's own start when riders will see it, and from the listed place when they won't.
    routesWork = true; const sent = c => decodeURIComponent(asked.at(-1)).includes(`driving/${c.join()};`), about = [+home[1].toFixed(3), +home[0].toFixed(3)], listed = [LB[2], LB[1]];
    await nav('#/post'); ck('the offer page has its own map again', !pins() && !!$('#pickmap .pinmark.from')); await wait('the road from the own start', () => sent(about) && line() === 1); ck('the offer map starts at the own place, to about 100 metres', !asked.at(-1).includes(String(home[1])));
    const bar = $('#pickbar').getBoundingClientRect(), edge = $('main').getBoundingClientRect().top; ck('both pins are below the buttons and above the page', $$('#pickmap .pinmark').length === 2 && $$('#pickmap .pinmark span').every(x => x.getBoundingClientRect().top >= bar.bottom - 2) && $$('#pickmap .pinmark i').every(x => x.getBoundingClientRect().bottom <= edge + 2));
    const hide = $('.showname[value=from]'); hide.click(); await wait('the road from the listed place', () => sent(listed) && line() === 3); ck('unticking moves the road to the listed place, with dots to the pin', true); hide.click(); await wait('back', () => line() === 1);
    await nav('#/find'); await click('#c-area-road'); ck('the Adibatla page is unchanged', !$('.folded') && !!$('.pills').offsetHeight); await click('#c-area-city'); await signOut();

    // 5. The same on Now, for two drivers who just left.
    await patch('rides/' + id, { status: 'cancelled' }); routesWork = true; const live = { cost: 85 }; await put('live1', who.Dana, 'Dana', 'LB Nagar Metro', 'HITEC City Metro', 0, { ...live, startsAt: new Date(Date.now() + 3e5) }); await put('live2', who.Dana, 'Dana', 'Chaitanyapuri Metro', 'HITEC City Metro', 0, { ...live, vehicle: 'bike', seats: 1, startsAt: new Date(Date.now() + 9e5) });
    await signIn('omar', '#/find'); await click('#c-goNow'); await wait('the Now page', () => $('#now')); ck('on Now the search is open until both places are chosen', !$('.folded') && !!$('.pills').offsetHeight);
    place('from', 'dilsukh'); place('to', 'khairatabad'); await wait('two drivers', () => $$('#live .match').length === 2); await wait('the first on the map', () => pins().includes('Pickup'));
    ck('then the search folds and the map shows the first driver', !!$('.folded') && !$('.fromto').offsetHeight && $('#pickbar').hidden && !$('#pickmap .carpin') && $('#pick').classList.contains('tall')); ck('the card says when they reach the pickup', /Pickup in about \d+ min/.test($('.match').innerText));
    ck('the rides come before the button to ask everyone', $('.match').getBoundingClientRect().top < $('[data-act=want]').getBoundingClientRect().top);
    const roads = () => $$('#pickmap path').map(p => p.getAttribute('d')).join(), one = roads(), list = $('#live .swipe'); list.scrollTo({ left: list.children[1].offsetLeft - list.children[0].offsetLeft, behavior: 'instant' }); await wait('the second driver', () => roads() !== one); ck('swiping moves the map to the next driver', $$('.match')[1].innerText.includes('bring a helmet'));
    await click('.tripline'); ck('Change opens the search', !$('.folded') && !!$('.fromto').offsetHeight && !$('#pickbar').hidden && !pins()); await click('#tripline button'); await wait('folded', () => $('.folded') && pins());
    await click('[data-act=want]'); await wait('posted', () => $('[data-act=unwant]')); await wait('still on the map', () => pins().includes('Pickup')); ck('the map stays while drivers can see you', !!$('.folded') && !$('.tripline') && !!$('.pills').offsetHeight && $$('#live .match').length === 2);
    await click('#live [data-act=askNow]'); await wait('asked', () => $('#live .match .tag')?.innerText === 'Waiting'); ck('a seat can be asked for from the card on Now', !!$('#live .match [data-act=cancel]'));
    await mode('drive'); ck('Offer, Now is not folded', !$('.folded') && !!$('#pickmap .pinmark.from') && !!$('[data-form=leave]')); await signOut();
  } catch (e) { log.push('STOPPED ' + e.message); }
  window.fetch = real;
  return log.join('\n');
}
