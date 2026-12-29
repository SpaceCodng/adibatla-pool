// "Ride now" as two made-up people, against the local test tools only.
// Run node tests/seed.mjs first, open /app/ on 127.0.0.1, then in the console:
//   (await import('/tests/now-flow.js')).default()
export default async function flow() {
  if (location.hostname !== '127.0.0.1') throw Error('Local test copy only');
  const log = [], $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], text = () => $('#app').innerText + $$('#app .more:not([open]) > div').map(x => '\n' + x.textContent).join('');
  const ck = (name, ok) => log.push((ok ? 'ok   ' : 'FAIL ') + name);
  const wait = async (what, fn) => { for (let i = 0; i < 80; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 60)); } throw Error(`waited for ${what}; page says: ${text().slice(0, 400)} | ${$('#toast').innerText}`); };
  const click = async s => { await wait(s, () => $(s) && !$(s).disabled); $(s).click(); };
  const change = (e, v) => { if (e.type === 'radio') e.checked = true; else e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
  const route = (a, b) => { change($('#n-from'), a); change($('#n-to'), b); };
  const nav = async h => { location.hash = h; await new Promise(r => setTimeout(r, 120)); };
  const signOut = async () => { await nav('#/account'); await click('[data-act=signout]'); await wait('sign-in page', () => $('[data-form=signin]')); };
  const signIn = async (n, page = '#/now') => { $('#email').value = n + '@example.com'; $('#password').value = 'local-test-only'; $('[data-form=signin]').requestSubmit(); await wait('signed in', () => !$('.tabs').hidden); await nav(page); };
  const mode = m => click(`#c-nowMode-${m}`);
  const DB = 'http://127.0.0.1:8080/v1/projects/demo-pool/databases/(default)/documents/', boss = { headers: { Authorization: 'Bearer owner' } };
  const list = async c => (await (await fetch(DB + c + '?pageSize=100', boss)).json()).documents || [];
  // Moves a live ride and its requests back in time, as if the clock had moved on.
  async function back(id, minutes) {
    const t = new Date(Date.now() - minutes * 6e4).toISOString(), reqs = (await list('requests')).filter(d => d.fields.rideId.stringValue === id).map(d => 'requests/' + d.name.split('/').pop());
    for (const p of ['rides/' + id, ...reqs]) await fetch(`${DB}${p}?updateMask.fieldPaths=startsAt`, { method: 'PATCH', ...boss, body: JSON.stringify({ fields: { startsAt: { timestampValue: t } } }) });
  }
  window.confirm = () => true;
  try {
    await wait('page', () => $('[data-form=signin]') || !$('.tabs').hidden);
    if (!$('.tabs').hidden) await signOut();

    // 1. The driver goes live, the rider asks.
    await signIn('driver'); await mode('drive'); route(2, 2); $('[data-form=leave]').requestSubmit(); await wait('same stop refused', () => $('.error').innerText.includes('two different')); ck('needs two different stops', true);
    route(1, 5); change($('[name=leave][value="10"]')); change($('#model'), 'Grey <i>Swift'); change($('#seats'), '1');
    ck('share shown for the whole trip', $('#n-cost').innerText.includes('₹25')); $('[data-form=leave]').requestSubmit();
    await wait('live', () => text().includes('You are live')); ck('driver goes live, form is gone', !$('[data-form=leave]') && text().includes('Sagar Ring Road to Turkayamjal'));
    await nav('#/trips'); await wait('live ride in My rides', () => text().includes('Sagar Ring Road\nTurkayamjal')); ck('live ride has no edit or repeat link', $$('section.mine').find(x => x.innerText.includes('Turkayamjal')).querySelectorAll('[data-act=repeat], a[href^="#/edit/"]').length === 0); await signOut();

    await signIn('rider', '#/find'); await wait('live strip', () => $('.golive').innerText.includes('1 driver')); ck('Find shows who is live, not mixed with planned rides', !$('.board')?.innerText.includes('Turkayamjal'));
    ck('Home asks Find or Offer, and nothing else', $$('.pills a').map(a => a.innerText).join() === 'Find a ride,Offer a ride' && $('.pills [aria-current]').innerText === 'Find a ride');
    await click('#c-goNow'); await wait('the Now page', () => $('#now')); ck('Now is the first choice in the day row and stays under Find', location.hash === '#/now' && $('#c-goNow').getAttribute('aria-pressed') === 'true' && $('.pills [aria-current]').innerText === 'Find a ride' && !!$('[data-act=want]'));
    $$('.days [data-act=date]')[1].click(); await wait('back to days', () => location.hash === '#/find' && !$('#now')); ck('a day goes back to planned rides', $$('.days [data-act=date]')[1].getAttribute('aria-pressed') === 'true');
    await nav('#/post'); await click('[name=goNow]'); await wait('leaving form', () => $('[data-form=leave]')); ck('Offer has Now as well', $('.pills [aria-current]').innerText === 'Offer a ride' && $('[name=goNow]').checked);
    $$('[name=goDay]')[1].click(); await wait('offer form', () => $('.offer')); ck('picking a day there opens the full form with that day', location.hash === '#/post' && $$('[name=days]').map(x => +x.checked).join('') === '0100000'); await nav('#/find'); await nav('#/post'); ck('the day is not kept for the next visit', !$('[name=days]:checked'));
    await nav('#/now'); await mode('ride'); ck('switching to Find keeps Now', location.hash === '#/now' && $('.pills [aria-current]').innerText === 'Find a ride'); route(4, 2); await wait('other way', () => text().includes('No driver is going your way')); ck('wrong direction is not matched', text().includes('1 other driver is live'));
    route(2, 7); ck('going past the driver\'s end is not matched', text().includes('0 drivers'));
    route(2, 4); await wait('match', () => text().includes('1 driver going your way')); ck('match shows time, share and plain text', text().includes('₹15') && text().includes('At your stop in about 15 min') && text().includes('Grey <i>Swift') && !$('#live i'));
    await click('[data-act=askNow]'); await wait('waiting', () => text().includes('Waiting')); await signOut();

    await signIn('driver'); await mode('drive'); await wait('request', () => $('[data-act=accept]')); ck('driver sees pickup, drop and share', text().includes('Hastinapuram to Injapur, ₹15') && !text().includes('9000000002'));
    await click('[data-act=accept]'); await wait('accepted', () => text().includes('1 of 1 seat taken')); ck('driver can open the chat', !!$('#live a[href^="#/chat/"]')); await signOut();
    await signIn('rider'); await mode('ride'); await wait('my ride', () => text().includes('Your ride')); ck('rider sees the ride and chat', !!$('a[href^="#/chat/"]') && !$('#n-from') && text().includes('Dana is driving') && text().includes('Hastinapuram\nInjapur'));
    const first = $('a[href^="#/chat/"]').getAttribute('href').split('/').pop(); await click('a[href^="#/chat/"]'); await wait('chat', () => $('#msgs')); ck('chat names the stops', text().includes('to Turkayamjal')); await signOut();

    // 2. After the ride: closes, then both can rate.
    await back(first, 24); await signIn('rider', '#/trips'); await wait('rate', () => $('[data-form=rate]')); ck('rating opens after arrival at the driver\'s last stop', true);
    await nav('#/now'); await wait('free again', () => $('#n-from')); ck('ride over, page is ready again', true);

    // 3. The rider posts, the driver offers.
    await mode('ride'); route(6, 3); await click('[data-act=want]'); await wait('posted', () => text().includes('Drivers can see you')); ck('rider post is live', text().includes('Ragannaguda to BN Reddy Nagar')); await signOut();
    await signIn('driver'); await mode('drive'); route(7, 0); await wait('waiting rider', () => text().includes('1 person needs')); ck('must go live before offering', !$('[data-act=offerSeat]') && text().includes('Tap "I\'m leaving" first'));
    ck('last vehicle is filled in', $('#model').value === 'Grey <i>Swift'); change($('[name=vehicle][value="bike"]')); ck('bike shows helmet, hides seats', $('#n-seats').hidden && !$('#n-helmet').hidden); $('[data-form=leave]').requestSubmit();
    await click('[data-act=offerSeat]'); await wait('offered', () => text().includes("hasn't answered yet")); ck('offered once', !$('[data-act=offerSeat]')); await signOut();
    await signIn('rider'); await wait('badge', () => $('#badge').innerText === '1'); await wait('offer', () => $('[data-act=take]')); ck('offer shows driver, bike and share', text().includes('Dana is on the way') && text().includes('Bike') && text().includes('₹20'));
    await click('[data-act=take]'); await wait('taken', () => text().includes('Your ride') && $('a[href^="#/chat/"]')); ck('rider takes the seat', true);
    await wait('UPI', () => text().includes('dana@example')); ck('UPI shows, number stays hidden', !text().includes('9000000001'));
    for (let i = 0; i < 40 && (await list('wanted')).length; i++) await new Promise(r => setTimeout(r, 60)); ck('post is taken down once they have a ride', !(await list('wanted')).length);
    await click('[data-act=cancel]'); await wait('gave up', () => $('#n-from')); ck('can give up the seat', true);
    await click('[data-act=want]'); await click('[data-act=unwant]'); await wait('stopped', () => $('[data-act=want]')); ck('rider can stop asking', !(await list('wanted')).length); await signOut();

    // 4. The driver cancels, and old posts drop out.
    await signIn('driver'); await mode('drive'); await click('[data-act=cancelRide]'); await wait('form back', () => $('[data-form=leave]')); ck('driver can cancel', true);
    route(0, 7); $('[data-form=leave]').requestSubmit(); await wait('live again', () => text().includes('You are live')); const second = $('[data-act=cancelRide]').dataset.id; await back(second, 31); await wait('closed', () => $('[data-form=leave]')); ck('post closes 30 minutes after leaving', true); await signOut();
    await signIn('omar'); await mode('ride'); route(6, 7); ck('closed ride is not shown', text().includes('No driver is going your way'));
    await click('[data-act=want]'); await wait('omar live', () => text().includes('Drivers can see you'));
    await nav('#/account'); $$('#app details').at(-1).open = true; $('#delpass').value = 'local-test-only'; $('[data-form=delete]').requestSubmit(); await wait('deleted', () => $('[data-form=signin]')); ck('deleting an account removes the live post', !(await list('wanted')).length);
  } catch (e) { log.push('STOPPED ' + e.message); }
  return log.join('\n');
}
