// The All Hyderabad section as two made-up people, against the local test tools only.
// Run node tests/seed.mjs first, open /app/ on 127.0.0.1, then in the console:
//   (await import('/tests/city-flow.js')).default()
import { PLACES } from '/app/city.js?v=1';
export default async function flow() {
  if (location.hostname !== '127.0.0.1') throw Error('Local test copy only');
  const log = [], $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], text = () => $('#app').innerText + $$('#app .more:not([open]) > div').map(x => '\n' + x.textContent).join('');
  const ck = (name, ok) => log.push((ok ? 'ok   ' : 'FAIL ') + name);
  const wait = async (what, fn) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 60)); } throw Error(`waited for ${what}; page says: ${text().slice(0, 600)} | ${$('#toast').innerText}`); };
  const click = async s => { await wait(s, () => $(s) && !$(s).disabled); $(s).click(); };
  const change = (e, v) => { if (e.type === 'radio' || e.type === 'checkbox') e.checked = true; else e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
  const nav = async h => { location.hash = h; await new Promise(r => setTimeout(r, 120)); };
  const signOut = async () => { await nav('#/account'); await click('[data-act=signout]'); await wait('sign-in page', () => $('[data-form=signin]')); };
  const signIn = async (n, page) => { $('#email').value = n + '@example.com'; $('#password').value = 'local-test-only'; $('[data-form=signin]').requestSubmit(); await wait('signed in', () => !$('.tabs').hidden); await nav(page); };
  const fire = (e, type) => e.dispatchEvent(new Event(type, { bubbles: true }));
  const type = (side, words) => { const i = $('#c-' + side); fire(i, 'focusin'); i.value = words; fire(i, 'input'); return $$(`#c-${side}-list [data-place]`); };
  const place = (side, words) => { const found = type(side, words); if (!found[0]) throw Error('no place for ' + words); found[0].click(); };
  const DB = 'http://127.0.0.1:8080/v1/projects/demo-pool/databases/(default)/documents/', boss = { headers: { Authorization: 'Bearer owner' } };
  const mode = m => click(`#c-nowMode-${m}`);
  // A made-up building instead of the real search service.
  const real = window.fetch; window.fetch = (u, o) => !String(u).includes('photon') ? real(u, o) : Promise.resolve(new Response(JSON.stringify({ features: /blue|reverse/i.test(u) ? [{ properties: { name: /reverse/.test(u) ? 'Pin Street' : 'Blue <i>Towers', district: 'Test Colony' }, geometry: { coordinates: [78.429, 17.3985] } }] : [] })));
  const fake = window.fetch; window.confirm = () => true; localStorage.removeItem('area');
  try {
    await wait('page', () => $('[data-form=signin]') || !$('.tabs').hidden); if (!$('.tabs').hidden) await signOut();
    ck('welcome page covers the city and the road', text().replace(/\s+/g, ' ').includes(PLACES.length + ' pickup places') && text().includes('LB Nagar to Adibatla has its own section'));

    // 1. The driver plans a ride for two days.
    await signIn('driver', '#/post'); if (!$('[data-form=post]') && !$('[data-form=postCity]')) throw Error('no form'); await click('#c-area-road'); ck('the Adibatla form is still there', !!$('[data-form=post] [name=dir]')); await click('#c-area-city'); const f = () => $('[data-form=postCity]');
    f().requestSubmit(); await wait('places needed', () => $('.error').innerText.includes('where you start')); ck('needs places from the list', true);
    ck('search finds other spellings', type('to', 'hitech')[0].innerText === 'HITEC City Metro' && type('to', 'punjagutta')[0].innerText === 'Panjagutta Metro'); type('to', 'zzz'); await wait('search ends', () => $('#c-to-list').innerText.includes('No such place')); ck('says when a place is missing', true);
    place('from', 'lb nagar'); place('to', 'hitec'); ck('cost follows the distance', f().cost.value === '85' && $('#h-cost').innerText.includes('25 km')); change(f().elements.seats, '6'); ck('lower share for a big car', f().cost.value === '60'); change(f().elements.seats, '3');
    f().cost.value = '95'; change($('#model'), 'Grey <i>Swift'); const days = $$('[name=days]'); change(days[1]); change(days[2]); f().requestSubmit(); await wait('cost cap', () => $('.error').innerText.includes('₹85')); f().cost.value = '65'; fire(f().cost, 'input'); ck('cannot charge more than the cap, and the message clears', !$('.error').innerText);
    window.fetch = (u, o) => String(u).includes('photon') ? Promise.reject(Error('offline')) : real(u, o); type('to', 'assembly'); await wait('own list', () => $$('#c-to-list [data-hit]').some(x => x.innerText.includes('Assembly'))); ck('landmarks are found without the online search', true);
    type('to', 'qqzzq'); await wait('failed search', () => $('#c-to-list [data-act=searchAgain]')); window.fetch = fake; $('#c-to-list [data-act=searchAgain]').click(); await wait('second try', () => $('#c-to-list').innerText.includes('No such place')); ck('search again works', true); place('to', 'hitec'); f().cost.value = '65';
    f().cost.value = '65'; f().requestSubmit(); await wait('my trips', () => $$('section.mine').filter(x => x.innerText.includes('LB Nagar Metro\nHITEC City Metro')).length === 2); ck('two city rides offered', !$('#app i')); await signOut();

    // 2. The rider finds it, for part of the way.
    await signIn('rider', '#/find'); ck('the section is remembered', $('#c-area-city').getAttribute('aria-pressed') === 'true'); await wait('all rides', () => $('#cityfound .ride')); ck('rides show before choosing places', $$('#cityfound .ride').length === 1);
    place('from', 'uppal'); place('to', 'ghatkesar'); ck('a ride going elsewhere is hidden', $('#cityfound').innerText.includes('No rides on this way')); await click('[data-act=citySwap]'); ck('swap works', $('#c-from').value === 'Ghatkesar');
    place('from', 'dilsukh'); place('to', 'khairatabad'); await wait('match', () => $('#cityfound .ride')); const cost = +$('#cityfound .cost').innerText.slice(1); ck('part of the way costs less', cost > 5 && cost < 65); place('to', 'lb nagar'); ck('wrong direction is hidden', !$('#cityfound .ride')); place('to', 'khairatabad');
    ck('no city rides on the Adibatla page', (await click('#c-area-road'), !$$('.ride').some(x => x.innerText.includes('HITEC')))); await click('#c-area-city'); await click('#cityfound .ride'); await wait('ride page', () => $('#k-from')); ck('ride page keeps the chosen places', $('#k-from').selectedOptions[0].text.startsWith('Dilsukhnagar') && $('#k-to').selectedOptions[0].text.startsWith('Khairatabad') && $('#k-cost').innerText.includes('₹' + cost));
    await click('[data-act=askCity]'); await wait('sent', () => text().includes('Waiting')); await nav('#/trips'); ck('request shows the right places', text().includes('Dilsukhnagar Metro\nKhairatabad Metro') && text().includes('₹' + cost)); await signOut();
    await signIn('driver', '#/trips'); await click('[data-act=accept][data-id$="_' + (await (await fetch(DB + 'users', boss)).json()).documents.find(d => d.fields.name.stringValue === 'Riya').name.split('/').pop() + '"]'); await wait('accepted', () => $$('section.mine').some(x => x.innerText.includes('HITEC') && x.innerText.includes('1 of 3 seats'))); ck('driver accepts a city seat', true);

    // 3. Leaving now: a waiting rider is offered a seat.
    await signOut(); await signIn('omar', '#/now'); await mode('ride'); place('from', 'mehdipatnam'); place('to', 'gachibowli'); await click('[data-act=want]'); await wait('asking', () => text().includes('Drivers can see you')); ck('rider asks drivers across the city', text().includes('Mehdipatnam to Gachibowli')); await signOut();
    await signIn('driver', '#/now'); await mode('drive'); place('from', 'mehdipatnam'); place('to', 'financial'); await wait('waiting rider', () => text().includes('Omar')); change($('#model'), 'Grey Swift'); $('[data-form=leave]').requestSubmit(); await wait('live', () => text().includes('You are live')); ck('driver goes live in the city', text().includes('Mehdipatnam to Financial District')); await click('[data-act=offerSeat]'); await wait('offered', () => text().includes("hasn't answered yet"));
    await nav('#/find'); await click('#c-area-road'); ck('a city driver is not counted on the Adibatla road', !$('.golive').innerText.includes('1 driver')); await nav('#/now'); ck('an active post stays visible in either section', text().includes('Mehdipatnam to Financial District')); await signOut();
    await signIn('omar', '#/now'); await mode('ride'); await click('[data-act=take]'); await wait('seat', () => $('a[href^="#/live/"]')); $('a[href^="#/live/"]').click(); await wait('trip', () => $('.otp')); ck('live trip works in the city', text().includes('Mehdipatnam to Gachibowli') && /^\d{4}$/.test($('.otp strong').innerText) || (await wait('code', () => /^\d{4}$/.test($('.otp strong').innerText)), true));
    await wait('map', () => $$('#map .leaflet-interactive').length >= 3); ck('map shows city pickup and drop', $('#map').innerText.includes('Pickup: Mehdipatnam') && $('#map').innerText.includes('Drop: Gachibowli'));
    const g = $('a[href^="https://www.google.com/maps/dir/"]'); ck('pickup opens in Google Maps', g && new URL(g.href).searchParams.get('destination') === PLACES.find(p => p[0] === 'Mehdipatnam').slice(1, 3).join(',')); const ride = location.hash.split('/').pop();
    await fetch(DB + `rides/${ride}/live/driver`, { method: 'PATCH', ...boss, body: JSON.stringify({ fields: { lat: { doubleValue: 17.3752 }, lng: { doubleValue: 78.475 }, at: { timestampValue: new Date().toISOString() } } }) }); await wait('car', () => $('.carpin')); ck('minutes to pickup from a live position', /in about \d+ min/.test($('#trip').innerText)); await signOut();
    await signIn('driver', '#/live/' + ride); await wait('driver trip', () => $('[data-act=track]')); const u = new URL($('#trip a[href^="https://www.google.com/maps/dir/"]').href).searchParams; ck('driver gets directions through every stop', u.get('waypoints').split('|').length === 2 && !!u.get('destination')); await signOut();

    // 4. A rider at a building that is not in our list asks the driver to come to it.
    await signIn('rider', '#/now'); await click('#c-area-city'); await mode('ride'); type('from', 'blue tow'); await wait('building', () => $('#c-from-list [data-hit]')); ck('search finds a building', $('#c-from-list').innerText.includes('Blue <i>Towers') && !$('#c-from-list i')); $('#c-from-list [data-hit]').click();
    ck('closest meeting place and walk shown', /Closest meeting place: Mehdipatnam, 0\.\d km, \d+ min walk/.test($('#c-pins').innerText)); place('to', 'gachibowli'); await wait('driver', () => $('#live [data-act=askNow]')); ck('driver list shows the walk', $('#live .hops').innerText.includes('Mehdipatnam') && /^\d+ m walk$/.test($('#live .walkto').innerText));
    await click('.tripline'); await wait('map pins', () => $('#pickmap .pinmark.from') && $('#pickmap .pinmark.to')); ck('map shows pickup and drop pins', !$('#pick').hidden && $$('#pickmap .carpin').length === 1);
    const tap = $('#c-pins .come'); tap.checked = true; tap.dispatchEvent(new Event('change', { bubbles: true })); await click('#live [data-act=askNow]'); await wait('sent', () => $('#live').innerText.includes('Waiting')); await nav('#/trips'); ck('rider sees what they asked', text().includes('to come to your pin')); await signOut();
    await signIn('driver', '#/trips'); await wait('asks to come', () => text().includes('Asks you to come to them, about 0.7 km from Mehdipatnam')); ck('driver sees distance but not the spot', !text().includes('Blue'));
    [...$$('.panel')].find(x => x.innerText.includes('Asks you to come')).querySelector('[data-act=accept]').click(); await wait('spot', () => text().includes('Blue <i>Towers')); ck('accepted driver sees the exact spot', true);
    await nav('#/live/' + ride); await wait('pin on trip map', () => $('#map') && $('#map').innerText.includes("Riya's pin")); ck('trip map and directions use the pin', $('#trip a[href^="https://www.google.com/maps/dir/"]').href.includes('17.3985')); await signOut();
    await signIn('rider', '#/trips'); [...$$('.panel')].find(x => x.innerText.includes('coming to your pin')).querySelector('[data-act=cancel]').click(); await wait('given up', () => !text().includes('coming to your pin'));
    const pins = (await (await real('http://127.0.0.1:8080/v1/projects/demo-pool/databases/(default)/documents:runQuery', { method: 'POST', ...boss, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'private', allDescendants: true }] } }) })).json()).filter(x => x.document?.name.endsWith('/pin')); ck('giving up the seat deletes the pin', !pins.length);

    // 5. Tapping the map.
    await nav('#/find'); await click('#p-from'); const m = $('#pickmap').getBoundingClientRect(), hit = { bubbles: true, clientX: m.left + m.width / 2, clientY: m.top + m.height / 2 + 30 }, on = document.elementFromPoint(hit.clientX, hit.clientY); for (const t of ['mousedown', 'mouseup', 'click']) on.dispatchEvent(new MouseEvent(t, hit));
    await wait('street name', () => $('#c-from').value === 'Pin Street, Test Colony'); ck('tapping the map sets the pickup', $('#c-pins').innerText.includes('Closest meeting place')); await click('#c-area-road'); ck('road section shows its own map', !$('#pick').hidden && $('#pickbar').hidden); await nav('#/trips'); ck('no map on My trips', $('#pick').hidden); await signOut();
  } catch (e) { log.push('STOPPED ' + e.message); }
  window.fetch = real;
  return log.join('\n');
}
