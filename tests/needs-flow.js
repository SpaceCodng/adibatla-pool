// Trips riders ask for, shared rides, the way back, the work badge and reports, against the local test tools only.
// Run node tests/seed.mjs first, open /app/ on 127.0.0.1, then in the console:
//   (await import('/tests/needs-flow.js')).default()
export default async function flow() {
  if (location.hostname !== '127.0.0.1') throw Error('Local test copy only');
  const log = [], $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], text = () => $('#app').innerText;
  const ck = (name, ok) => log.push((ok ? 'ok   ' : 'FAIL ') + name);
  const wait = async (what, fn) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 60)); } throw Error(`waited for ${what}; page says: ${text().slice(0, 400)} | ${$('#toast').innerText}`); };
  const click = async s => { await wait(s, () => $(s) && !$(s).disabled); $(s).click(); };
  const nav = async h => { location.hash = h; await new Promise(r => setTimeout(r, 120)); };
  const signOut = async () => { await nav('#/account'); await click('[data-act=signout]'); await wait('sign-in page', () => $('[data-form=signin]')); };
  const signIn = async (n, page) => { $('#email').value = n + '@example.com'; $('#password').value = 'local-test-only'; $('[data-form=signin]').requestSubmit(); await wait('signed in', () => !$('.tabs').hidden); if (page) await nav(page); };
  const set = (sel, v) => { const e = $(sel); if (['radio', 'checkbox'].includes(e.type)) e.checked = true; else e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
  const place = (side, words) => { const i = $('#c-' + side); i.dispatchEvent(new Event('focusin', { bubbles: true })); i.value = words; i.dispatchEvent(new Event('input', { bubbles: true })); $(`#c-${side}-list [data-place]`).click(); };
  const DB = 'http://127.0.0.1:8080/v1/projects/demo-pool/databases/(default)/documents/', boss = { headers: { Authorization: 'Bearer owner' } };
  const docs = async name => (await (await fetch(DB + name + '?pageSize=100', boss)).json()).documents || [], real = window.fetch, sent = [];
  window.fetch = (u, o) => /photon|osrm/.test(String(u)) ? Promise.resolve(new Response('{"features":[]}')) : real(u, o);
  window.confirm = () => true; localStorage.removeItem('area');
  Object.defineProperty(navigator, 'share', { configurable: true, value: async x => { sent.push(x); } });
  try {
    await wait('page', () => $('[data-form=signin]') || !$('.tabs').hidden); if (!$('.tabs').hidden) await signOut();

    // 1. A rider finds nothing and asks for the trip.
    await signIn('rider', '#/need'); await click('#c-area-city').catch(() => {}); await nav('#/find'); await click('#c-area-city'); await nav('#/need'); ck('two places come first', text().includes('Choose your two places first'));
    await nav('#/find'); place('from', 'durgam'); place('to', 'shaikpet'); await click('.empty a[href="#/need"]'); await wait('form', () => $('[data-form=need]'));
    ck('the form shows the trip and weekdays', text().includes('Durgam Cheruvu Metro') && text().includes('Shaikpet') && $$('[name=days]:checked').length === 5);
    $$('[name=days]').forEach(x => x.checked = false); $('[data-form=need]').requestSubmit(); await wait('day error', () => $('.error').innerText.includes('at least one day')); $$('[name=days]').forEach(x => x.checked = true); set('#time', '17:30'); $('[data-form=need]').requestSubmit();
    await wait('my trip', () => $('.needs')?.innerText.includes('Every day, around 5:30 pm')); ck('it waits on Home', $('.needs').innerText.includes('No ride yet'));
    const raw = JSON.stringify(await docs('needs')); ck('it is stored without the rider', !raw.includes('Riya') && !/rider/i.test(raw));
    await nav('#/need'); $$('[name=days]').forEach(x => x.checked = true); set('#time', '17:30'); $('[data-form=need]').requestSubmit(); await wait('twice', () => $('.error').innerText.includes('already asked')); ck('the same trip can\'t be asked twice', true);
    await nav('#/find'); $('#tripline button').click(); $('#c-to').dispatchEvent(new Event('focusin', { bubbles: true })); ck('recent places come first', $('#c-to-list li').innerText.startsWith('Shaikpet') && !$('#c-to-list').innerText.startsWith('Durgam') && $('#c-to-list small').innerText === 'Recent');
    await signOut();

    // 2. The driver sees the demand, taps it, and offers the ride.
    await signIn('driver', '#/post'); await wait('demand', () => $('#demand .needgo')); ck('drivers see what riders need', $('#demand').innerText.includes('Durgam Cheruvu Metro to Shaikpet') && $('#demand').innerText.includes('1 rider') && !$('#demand').innerText.includes('Riya'));
    $('#demand .needgo').click(); await wait('filled form', () => $('#c-to')?.value === 'Shaikpet' && $('#time').value === '17:30'); ck('a tap fills in the form', $('#c-from').value === 'Durgam Cheruvu Metro' && $$('[name=days]:checked').length >= 6 && $('#model').value === 'Grey Swift');
    $$('[name=days]').forEach((x, i) => x.checked = i === 2); $('.offer').requestSubmit(); await wait('ride', () => location.hash === '#/trips' && text().includes('Shaikpet'));
    const card = () => $$('section.mine').find(x => x.innerText.includes('Shaikpet')); card().querySelector('.actions [data-act=shareRide]').click(); await wait('shared', () => sent.length); ck('sharing sends a link to that ride', /I'm driving Durgam Cheruvu Metro to Shaikpet/.test(sent[0].text) && /\/app\/#\/ride\/\w+$/.test(sent[0].url));
    card().querySelector('[data-act=wayBack]').click(); await wait('the way back', () => $('#c-from')?.value === 'Shaikpet'); ck('the way back swaps the places', $('#c-to').value === 'Durgam Cheruvu Metro' && $('#time').value === '08:30' && $$('[name=days]:checked').length === 1);
    await nav('#/trips'); await nav('#/post'); ck('the next new ride starts clean', $$('[name=days]:checked').length === 0);
    await nav('#/details'); await click('[data-act=badge]'); await wait('badge on', () => $('[data-act=badge]').innerText === 'Hide my badge'); await signOut();

    // 3. The shared link: a signed-out person is told, and lands on the ride.
    await nav(new URL(sent[0].url).hash); await wait('link note', () => $('.sharedride')); ck('a shared link says why to sign in', text().includes('Someone shared a ride with you')); await signIn('rider'); await wait('the ride', () => $('[data-act=askCity]')); ck('it opens the ride after signing in', text().includes('Durgam Cheruvu Metro to Shaikpet'));
    await wait('badge', () => $('.work')); ck('the work badge shows next to the driver', $('.work').innerText.includes('example.com'));

    // 4. The rider is told about the ride that fits, asks, and removes the trip.
    await click('#app .back'); await wait('new ride', () => $('button.alert')); ck('Home says a ride fits', $('button.alert').innerText.includes('A new ride fits')); $('button.alert').click(); await wait('the match', () => $('.card.match')); ck('it opens on the right day', $('.card.match').innerText.includes('Dana') && !$('button.alert'));
    await click('.card [data-act=askSeat]'); await wait('asked', () => $('.card .tag')?.innerText === 'Waiting'); await wait('strip', () => $('[data-act=dropNeed]')); $('[data-act=dropNeed]').click(); await wait('removed', () => !$('.needs')); ck('removing it takes it away for everyone', (await docs('needs')).length === 0); await signOut();
    await signIn('driver', '#/trips'); await click('[data-act=accept]:not([data-id^=d-out])'); await wait('accepted', () => $('.links a[href*="calendar.google.com"]')); ck('the driver gets a calendar link', $('a[href*="calendar.google.com"]').href.includes('action=TEMPLATE')); await signOut();
    await signIn('rider', '#/trips'); await wait('calendar', () => $('a[href*="calendar.google.com"]')); const url = new URL($('a[href*="calendar.google.com"]').href).searchParams; ck('so does the rider, with the right time', /^\d{8}T1[12]\d{4}Z\/\d{8}T\d{6}Z$/.test(url.get('dates')) && url.get('details').includes('Dana')); ck('no pay button before the drop-off', !$('.pay'));

    // 5. A report reaches the organiser, and nobody else.
    await nav('#/stats'); ck('members can\'t open the reports', text().includes('Only the organiser')); await nav('#/ride/d-out2'); await wait('report form', () => $('[data-form=report]')); $('#app details').open = true; $('[data-form=report]').requestSubmit(); await wait('sent', () => $('#toast').innerText.includes('Reported')); await signOut();
    await signIn('driver', '#/stats'); await wait('reports', () => $('.reports')); ck('the organiser reads it', $('.reports').innerText.includes('Unsafe driving') && $('.reports').innerText.includes('Riya reported Dana')); await signOut();
  } catch (e) { log.push('STOPPED ' + e.message); }
  window.fetch = real; delete navigator.share;
  return log.join('\n');
}
