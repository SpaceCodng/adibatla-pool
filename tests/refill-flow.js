// Exact place names, and one seat for several riders in a row, as made-up people against the local test tools only.
// Run node tests/seed.mjs first, open /app/ on 127.0.0.1, then in the console:
//   (await import('/tests/refill-flow.js')).default()
import { PLACES } from '/app/city.js?v=1';
export default async function flow() {
  if (location.hostname !== '127.0.0.1') throw Error('Local test copy only');
  const log = [], $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], text = () => $('#app').innerText;
  const ck = (name, ok) => log.push((ok ? 'ok   ' : 'FAIL ') + name);
  const wait = async (what, fn) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 60)); } throw Error(`waited for ${what}; page says: ${text().slice(0, 500)} | ${$('#toast').innerText}`); };
  const click = async s => { await wait(s, () => $(s) && !$(s).disabled); $(s).click(); };
  const nav = async h => { location.hash = h; await new Promise(r => setTimeout(r, 150)); };
  const signOut = async () => { await nav('#/account'); await click('[data-act=signout]'); await wait('sign-in page', () => $('[data-form=signin]')); };
  const signIn = async (n, page) => { $('#email').value = n + '@example.com'; $('#password').value = 'local-test-only'; $('[data-form=signin]').requestSubmit(); await wait('signed in', () => !$('.tabs').hidden); await nav(page); };
  const set = (sel, v) => { const e = $(sel); if (['radio', 'checkbox'].includes(e.type)) e.checked = v !== false; else e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
  const type = (side, words) => { const i = $('#c-' + side); i.dispatchEvent(new Event('focusin', { bubbles: true })); i.value = words; i.dispatchEvent(new Event('input', { bubbles: true })); };
  const place = (side, words) => { type(side, words); $(`#c-${side}-list [data-place]`).click(); };
  const DB = 'http://127.0.0.1:8080/v1/projects/demo-pool/databases/(default)/documents/', boss = { headers: { Authorization: 'Bearer owner' } };
  const real = window.fetch, doc = async path => (await (await real(DB + path, boss)).json()).fields;
  const back = (id, min) => real(`${DB}rides/${id}?updateMask.fieldPaths=startsAt`, { ...boss, method: 'PATCH', body: JSON.stringify({ fields: { startsAt: { timestampValue: new Date(Date.now() - min * 6e4).toISOString() } } }) });
  const legs = f => (f.legs?.arrayValue.values || []).map(v => v.stringValue), at = name => PLACES.findIndex(p => p[0] === name);
  const LB = at('LB Nagar Metro'), DIL = at('Dilsukhnagar Metro'), KHA = at('Khairatabad Metro');
  // A made-up office with a nasty name, about 450 metres from LB Nagar Metro, instead of the real search service.
  const [, lat, lng] = PLACES[LB];
  window.fetch = (u, o) => !String(u).includes('photon') ? real(u, o) : Promise.resolve(new Response(JSON.stringify({ features: /office/i.test(u) ? [{ properties: { name: 'Dana\'s <img src=x onerror=window.pwn=1> Office & Co', district: 'Test Colony' }, geometry: { coordinates: [lng + .003, lat + .003] } }] : [] })));
  window.confirm = () => true; localStorage.removeItem('area');
  try {
    await wait('page', () => $('[data-form=signin]') || !$('.tabs').hidden); if (!$('.tabs').hidden) await signOut();

    // 1. The driver starts at their office, not at the metro.
    await signIn('driver', '#/post'); await click('#c-area-city'); type('from', 'my office'); await wait('the office', () => $('#c-from-list [data-hit]')); $('#c-from-list [data-hit]').click(); place('to', 'hitec');
    ck('the driver is told riders see the office', $('.showname')?.checked && $('#c-pins').innerText.includes('For your home, untick it') && $('#c-pins').innerText.includes('LB Nagar Metro'));
    set('[name=vehicle][value=bike]'); $$('[name=days]')[1].click(); set('#time', '18:00'); set('#model', 'Unicorn'); $('.offer').requestSubmit(); await wait('the ride', () => location.hash === '#/trips' && text().includes('Office and Co'));
    const link = $$('section.mine').find(x => x.innerText.includes('Office and Co')).querySelector('.time a').hash, id = link.split('/').pop();
    ck('My rides shows the office, with nothing harmful in it', text().includes('Dana’s') && !window.pwn && !$('#app img')); await nav(link); ck('riders are not told a metro station instead', !text().includes('LB Nagar Metro')); const saved = await doc('rides/' + id); ck('its position is kept to about 100 metres', saved.fromAt.arrayValue.values.every(v => /^\d+\.\d{1,3}$/.test(v.doubleValue)));
    await signOut(); await signIn('omar', '#/find'); await click('#c-area-city'); place('from', 'lb nagar'); place('to', 'hitec'); await wait('the card', () => $(`.card a[href="${link}"]`)); ck('a rider sees the office and how far to walk', $('.match .hops').innerText.includes('Dana’s') && /^\d+ m walk$/.test($('.match .walkto').innerText)); await signOut(); await signIn('driver', '#/trips');
    await nav('#/edit/' + id); ck('editing keeps the office', $('#c-from').value.includes('Office') && $('.showname').checked); set('.showname', false); $('.offer').requestSubmit(); await wait('hidden name', () => location.hash === '#/trips' && !text().includes('Office')); ck('unticking shows only the known place', text().includes('LB Nagar Metro'));
    const plain = $$('section.mine').find(x => x.innerText.includes('HITEC City Metro')).querySelector('.time a').hash.split('/').pop(); await nav('#/post'); ck('the edited ride is not left in the search', $('#c-from').value === ''); await signOut();

    // 2. Two riders share the only seat, one after the other.
    const ask = async (who, a, b) => { await signIn(who, '#/find'); await click('#c-area-city'); place('from', a); place('to', b); await click(`.card [data-act=askSeat][data-id="${plain}"]`); await wait('asked', () => $('.card .tag')?.innerText === 'Waiting'); await signOut(); };
    const accept = async () => { await signIn('driver', '#/trips'); const b = `[data-act=accept][data-id^="${plain}"]`; await click(b); await wait('accepted', () => !$(b)); };
    await ask('rider', 'lb nagar', 'dilsukhnagar'); await accept(); let ride = await doc('rides/' + plain); ck('the seat is taken for the first part only', legs(ride).join() === `${LB}-${DIL}` && ride.taken.integerValue === '1');
    ck('the driver sees which part is still free', text().includes('Another rider can join from Dilsukhnagar Metro to HITEC City Metro')); ck('no Edit once a rider has joined', !$(`a[href="#/edit/${plain}"]`)); await nav('#/edit/' + plain); ck('and the edit page says why', text().includes('A rider has joined') && !$('#app form')); await signOut();
    await signIn('omar', '#/find'); await click('#c-area-city'); place('from', 'lb nagar'); place('to', 'khairatabad'); await wait('full card', () => text().includes('Full')); ck('someone who needs the taken part sees it is full', !$(`[data-act=askSeat][data-id="${plain}"]`)); await nav('#/ride/' + plain); ck('the ride page says where a seat is free', text().includes('Free from Dilsukhnagar Metro to HITEC City Metro')); await signOut();
    await ask('omar', 'dilsukhnagar', 'khairatabad'); await accept(); ride = await doc('rides/' + plain); ck('the next rider gets the same seat', legs(ride).length === 2 && ride.taken.integerValue === '1' && text().includes('Another rider can join from Khairatabad Metro to HITEC City Metro'));

    await signOut(); await signIn('omar', '#/trips'); await click(`[data-act=cancel][data-id^="${plain}"]`); await wait('seat given up', async () => legs(await doc('rides/' + plain)).join() === `${LB}-${DIL}`); ck('giving up a seat frees only that stretch', (await doc('rides/' + plain)).taken.integerValue === '1'); await signOut();

    // 3. On the road now: drop the first rider early, then fill the seat for the rest of the way.
    const want = async (who, a, b) => { await signIn(who, '#/now'); await click('#c-nowMode-ride'); await click('#c-area-city'); place('from', a); place('to', b); await click('[data-act=want]'); await wait('posted', () => $('[data-act=unwant]')); await signOut(); };
    const take = async who => { await signIn(who, '#/now'); await click('#c-nowMode-ride'); await click('[data-act=take]'); await wait('seat taken', () => text().includes('Your ride')); await signOut(); };
    const riding = name => real(`${DB}requests/${name}?updateMask.fieldPaths=step`, { ...boss, method: 'PATCH', body: JSON.stringify({ fields: { step: { stringValue: 'riding' } } }) });
    await want('rider', 'lb nagar', 'dilsukhnagar'); await signIn('driver', '#/now'); await click('#c-nowMode-drive'); await click('#c-area-city'); place('from', 'lb nagar'); place('to', 'hitec'); set('[name=vehicle][value=bike]'); set('#model', 'Unicorn'); $('[data-form=leave]').requestSubmit();
    await click('[data-act=offerSeat]'); await wait('offered', () => text().includes('hasn\'t answered yet')); const now = $('[data-act=cancelRide]').dataset.id; await signOut(); await take('rider');
    let r = await doc('rides/' + now); ck('taking an offered seat takes only that stretch', legs(r).join() === `${LB}-${DIL}` && r.taken.integerValue === '1');
    const req = (await (await real(DB + 'requests?pageSize=50', boss)).json()).documents.find(d => d.fields.rideId.stringValue === now).name.split('/').pop(); await riding(req); await back(now, 9); await want('omar', 'dilsukhnagar', 'khairatabad');
    await signIn('driver', '#/live/' + now); await wait('the rest of the way', () => $('#refill')); ck('before the drop, the driver already sees who could join next', $('#refill').innerText.includes('Free from Dilsukhnagar Metro to HITEC City Metro') && $('#refill').innerText.includes('Omar'));
    await click('[data-to=done]'); await wait('the message', () => $('#toast').innerText.includes('free for the rest of your way')); r = await doc('rides/' + now); ck('dropping off frees the seat', !legs(r).length && r.taken.integerValue === '0'); ck('the trip page stays open with nobody aboard', !!$('#live-trip') && text().includes('Dropped off'));
    await nav('#/chat/' + now); ck('and so does the chat', !!$('[data-form=message]')); await nav('#/trips'); ck('the ride stays on Upcoming', !!$(`a[href="#/ride/${now}"]`)); await nav('#/live/' + now); await click('#refill [data-act=offerSeat]'); await wait('offered', () => text().includes('hasn\'t answered yet')); await signOut();
    await signIn('rider', '#/now'); await click('#c-nowMode-ride'); await wait('page', () => $('#live')); ck('a rider dropped off early can look for the next ride', !!$('[data-act=want]')); await signOut(); await take('omar'); r = await doc('rides/' + now); ck('the next rider has the seat', legs(r).join() === `${DIL}-${KHA}` && r.taken.integerValue === '1');
    await signIn('driver', '#/live/' + now); await wait('both riders', () => text().includes('Omar') && text().includes('Riya')); ck('and the seat is free again after them', $('#refill').innerText.includes('Khairatabad Metro to HITEC City Metro')); await signOut();
  } catch (e) { log.push('STOPPED ' + e.message); }
  window.fetch = real;
  return log.join('\n');
}
