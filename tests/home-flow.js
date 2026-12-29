// Home cards, My rides tabs and the banner as made-up people, against the local test tools only.
// Run node tests/seed.mjs first, open /app/ on 127.0.0.1 in a phone-sized window, then in the console:
//   (await import('/tests/home-flow.js')).default()
export default async function flow() {
  if (location.hostname !== '127.0.0.1') throw Error('Local test copy only');
  const log = [], $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], text = () => $('#app').innerText + $$('#app .more:not([open]) > div').map(x => '\n' + x.textContent).join('');
  const ck = (name, ok) => log.push((ok ? 'ok   ' : 'FAIL ') + name);
  const wait = async (what, fn) => { for (let i = 0; i < 80; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 60)); } throw Error(`waited for ${what}; page says: ${text().slice(0, 400)} | ${$('#toast').innerText}`); };
  const click = async s => { await wait(s, () => $(s) && !$(s).disabled); $(s).click(); };
  const nav = async h => { location.hash = h; await new Promise(r => setTimeout(r, 120)); };
  const signOut = async () => { await nav('#/account'); await click('[data-act=signout]'); await wait('sign-in page', () => $('[data-form=signin]')); };
  const signIn = async (n, page) => { $('#email').value = n + '@example.com'; $('#password').value = 'local-test-only'; $('[data-form=signin]').requestSubmit(); await wait('signed in', () => !$('.tabs').hidden); await nav(page); };
  localStorage.removeItem('area');
  try {
    await wait('page', () => $('[data-form=signin]') || !$('.tabs').hidden); if (!$('.tabs').hidden) await signOut();

    // 1. The rider swipes, then asks from the card.
    await signIn('rider', '#/find'); await wait('cards', () => $$('.card').length === 2); if ($('.way').dataset.dir !== 'out') await click('#swap');
    const stop = $('#fstop'); stop.value = '2'; stop.dispatchEvent(new Event('change', { bubbles: true })); await wait('stop', () => $('.card').innerText.includes('Hastinapuram'));
    const box = $('.swipe');
    if (box.scrollWidth > box.clientWidth) {
      box.scrollTo({ left: 999, behavior: 'instant' }); const x = box.scrollLeft; $('#c-vehicle-all').click();
      ck('a redraw keeps the swiped card in place', $('.swipe') !== box && x > 100 && Math.abs($('.swipe').scrollLeft - x) < 2);
    } else log.push('ok   swiping (not checked: the window is too wide)');
    await click('.card [data-act=askSeat]'); await wait('state on the card', () => $('.card .tag')?.innerText === 'Waiting'); ck('a seat can be requested from the card, once', $$('.card [data-act=askSeat]').length === 1);
    await nav('#/trips'); await wait('request', () => text().includes('Dana is driving')); ck('the request uses the stop chosen on Home', $('.trip').innerText.includes('Hastinapuram\nAdibatla') && text().includes('Tomorrow'));
    ck('Upcoming points to the ride to rate', !!$('.alert[href="#/trips/done"]')); await nav('#/trips/done'); ck('last week\'s ride is under Completed', $$('.trip').length === 1 && !!$('[data-form=rate]'));

    // With no rides, Find only says what a rider can do. Offering has its own button at the top.
    const riderOnly = () => !$('.empty a[href="#/post"]') && !/offer your/i.test($('.empty').innerText) && !!$('.empty [data-act=goNow]');
    await nav('#/find'); await wait('days', () => $('.days [data-act=date]')); $$('.days [data-act=date]').at(-1).click(); await wait('an empty day', () => $('.empty')); ck('an empty day points to the other days, not to offering', riderOnly() && $('.empty').innerText.includes('There are rides on other days'));
    await click('#c-area-city'); await wait('an empty city', () => $('#cityfound .empty')); ck('so does All Hyderabad with no rides', riderOnly() && $('.empty').innerText.includes('No rides yet'));
    await click('.empty [data-act=goNow]'); await wait('Now', () => $('#now')); ck('I need a ride now opens Now on Find a ride', $('.pills [aria-current]').innerText === 'Find a ride'); await click('#c-area-road'); await signOut();

    // 2. The driver is told, declines, and posts with the new form.
    await signIn('driver', '#/find'); await wait('banner', () => $('.alert')?.innerText.includes('2 people ask for a seat')); ck('banner and badge count the people asking', $('#badge').innerText === '2');
    ck('no request button on my own ride', !$$('.card').find(x => x.innerText.includes('Dana')).querySelector('[data-act=askSeat]'));
    await nav('#/trips'); await wait('riders', () => text().includes('Riya')); $$('.panel').find(x => x.innerText.includes('Riya')).querySelector('[data-act=decline]').click(); await wait('declined', () => $('#badge').innerText === '1');
    const dots = $('.trip .foot .more'); dots.open = true; await new Promise(r => setTimeout(r, 80)); ck('the menu opens', $('.more[open] [data-act=cancelRide]')?.getBoundingClientRect().height > 0); $('h1').click(); await new Promise(r => setTimeout(r, 80)); ck('a tap elsewhere closes it', !$('.more[open]'));
    await nav('#/post'); await wait('form', () => $('[data-form=post]')); ck('the summary asks for a day', $('#sum').innerText === 'Pick a day, 8:30 am, 3 seats, ₹50 each');
    const bump = (what, by) => $(`[data-act=bump][data-for=${what}][data-by="${by}"]`), tick = e => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); };
    ck('price can\'t go over the limit', bump('cost', 5).disabled); bump('cost', -5).click(); bump('seats', -1).click(); tick($$('[name=days]')[1]); ck('buttons and days change the summary', $('#sum').innerText === 'Tomorrow, 8:30 am, 2 seats, ₹45 each');
    for (let i = 0; i < 4; i++) bump('seats', 1).click(); ck('6 seats lower the price', $('#sum').innerText.endsWith('6 seats, ₹35 each') && bump('seats', 1).disabled); tick($('[name=vehicle][value=bike]')); ck('a bike has one seat', $('#sum').innerText.includes('1 seat,') && $('#f-seats').hidden);
    await signOut();

    // 3. The rider can't miss the answer.
    await signIn('rider', '#/trips'); await wait('declined seat', () => text().includes('Declined')); ck('a declined seat for tomorrow stays on Upcoming', $('.seg [aria-current]').innerText === 'Upcoming');
    await nav('#/chats'); ck('chats are empty before a seat is accepted', text().includes('No chats yet')); await signOut();
  } catch (e) { log.push('STOPPED ' + e.message); }
  return log.join('\n');
}
