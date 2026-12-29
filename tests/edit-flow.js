// Changing a posted ride as made-up people, against the local test tools only.
// Run node tests/seed.mjs first, open /app/ on 127.0.0.1, then in the console:
//   (await import('/tests/edit-flow.js')).default()
export default async function flow() {
  if (location.hostname !== '127.0.0.1') throw Error('Local test copy only');
  const log = [], $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], text = () => $('#app').innerText;
  const ck = (name, ok) => log.push((ok ? 'ok   ' : 'FAIL ') + name);
  const wait = async (what, fn) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 60)); } throw Error(`waited for ${what}; page says: ${text().slice(0, 400)} | ${$('#toast').innerText}`); };
  const click = async s => { await wait(s, () => $(s) && !$(s).disabled); $(s).click(); };
  const nav = async h => { location.hash = h; await new Promise(r => setTimeout(r, 120)); };
  const signOut = async () => { await nav('#/account'); await click('[data-act=signout]'); await wait('sign-in page', () => $('[data-form=signin]')); };
  const signIn = async (n, page) => { $('#email').value = n + '@example.com'; $('#password').value = 'local-test-only'; $('[data-form=signin]').requestSubmit(); await wait('signed in', () => !$('.tabs').hidden); await nav(page); };
  const set = (sel, v) => { const e = $(sel); if (['radio', 'checkbox'].includes(e.type)) e.checked = true; else e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
  const place = (side, words) => { const i = $('#c-' + side); i.dispatchEvent(new Event('focusin', { bubbles: true })); i.value = words; i.dispatchEvent(new Event('input', { bubbles: true })); $(`#c-${side}-list [data-place]`).click(); };
  const DB = 'http://127.0.0.1:8080/v1/projects/demo-pool/databases/(default)/documents/', boss = { headers: { Authorization: 'Bearer owner' } };
  const rides = async model => ((await (await fetch(DB + 'rides?pageSize=100', boss)).json()).documents || []).filter(d => d.fields.model.stringValue === model).map(d => ({ id: d.name.split('/').pop(), cost: +d.fields.cost.integerValue, status: d.fields.status.stringValue, at: d.fields.startsAt.timestampValue, city: !!d.fields.area }));
  const card = words => $$('section.mine').find(x => x.innerText.includes(words)), send = () => $('.offer').requestSubmit(), real = window.fetch;
  window.fetch = (u, o) => String(u).includes('photon') ? Promise.resolve(new Response('{"features":[]}')) : real(u, o);
  window.confirm = () => true; localStorage.removeItem('area');
  try {
    await wait('page', () => $('[data-form=signin]') || !$('.tabs').hidden); if (!$('.tabs').hidden) await signOut();

    // 1. A city ride nobody asked for: every detail can change.
    await signIn('driver', '#/post'); await click('#c-area-city'); place('from', 'durgam'); place('to', 'shaikpet'); set('[name=vehicle][value=bike]'); $$('[name=days]')[1].click(); set('#time', '17:30'); set('#model', 'Unicorn'); set('#cost', '15'); send();
    await wait('the ride', () => location.hash === '#/trips' && card('Shaikpet')); const [first] = await rides('Unicorn');
    ck('a city ride has an Edit button', !!card('Shaikpet').querySelector('.foot > a[href^="#/edit/"]')); await nav('#/ride/' + first.id); ck('and one on its own page', !!$(`a[href="#/edit/${first.id}"]`));
    await nav('#/edit/' + first.id); ck('the form shows the ride as it is', $('#c-from').value === 'Durgam Cheruvu Metro' && $('#c-to').value === 'Shaikpet' && $('#sum').innerText === 'Tomorrow, 5:30 pm, 1 seat, ₹15 each' && $('#model').value === 'Unicorn' && $('[name=days]').type === 'radio');
    set('#note', 'Black bag'); send(); await wait('note saved', () => location.hash === '#/trips'); let now = await rides('Unicorn'); ck('a new note keeps the same ride', now.length === 1 && now[0].id === first.id);
    await nav('#/edit/' + first.id); place('to', 'lb nagar'); ck('a longer trip keeps my price', $('#cost').value === '15'); set('#cost', '20'); set('#time', '18:10'); $$('[name=days]')[2].click(); send();
    await wait('the new version', () => location.hash === '#/trips' && text().includes('6:10 pm')); await wait('old copy gone', async () => (await rides('Unicorn')).length === 1); now = await rides('Unicorn');
    ck('place, time, day and price all change', now[0].cost === 20 && now[0].status === 'open' && now[0].city && +new Date(now[0].at) - new Date(first.at) === 864e5 + 40 * 6e4 && !card('Shaikpet')); await nav('#/trips/off'); ck('no cancelled copy is left behind', !text().includes('Shaikpet'));
    await nav('#/edit/' + now[0].id); set('#cost', '900'); send(); await wait('price limit', () => /₹0 to ₹\d+/.test($('.error').innerText)); ck('the price limit still holds', (await rides('Unicorn'))[0].cost === 20);
    set('#cost', '20'); set('[name=vehicle][value=car]'); set('#seats', '2'); send(); await wait('now a car', () => location.hash === '#/trips' && card('6:10 pm')?.innerText.includes('Car, 0 of 2 seats')); ck('a bike can become a car', true);

    // 2. A ride on the Adibatla road.
    await nav('#/edit/d-back2'); ck('an Adibatla ride is filled in too', $('[name=dir]:checked').value === 'back' && $('#time').value === '17:45' && $('#further').value === 'Dilsukhnagar, Koti' && $('#sum').innerText.endsWith('5:45 pm, 3 seats, ₹50 each'));
    set('[name=dir][value=out]'); ck('a new direction keeps my time', $('#time').value === '17:45'); set('#time', '08:15'); send(); await wait('clash', () => $('.error').innerText.includes('already offer a ride')); ck('two rides can\'t share a time', true); set('#time', '19:00'); set('#cost', '40'); send();
    await wait('changed', () => location.hash === '#/trips' && card('7:00 pm')); ck('its time and price change', card('7:00 pm').innerText.includes('₹40 per seat'));
    await nav('#/edit/d-out3'); $$('[name=days]')[0].click(); set('#time', '00:00'); send(); await wait('past', () => $('.error').innerText.includes('already passed')); ck('a time that has passed is refused', true);

    // 3. Someone has asked: the deal is fixed until the driver says no.
    await nav('#/edit/d-out1'); ck('after a request only the details can change', !!$('[data-form=edit]') && !$('#cost') && !$('#time') && text().includes('Someone has asked for a seat'));
    now = (await rides('Unicorn')).find(r => r.status === 'open'); await signOut();
    await signIn('rider', '#/ride/' + now.id); await click('[data-act=askCity]'); await wait('asked', () => !$('[data-act=askCity]')); await signOut();
    await signIn('driver', '#/trips'); await wait('the request', () => card('6:10 pm')?.querySelector('[data-act=decline]')); await nav('#/edit/' + now.id); ck('a city ride is fixed after a request too', !!$('[data-form=edit]') && !$('#cost') && !$('#further'));
    set('#model', 'White Baleno'); $('[data-form=edit]').requestSubmit(); await wait('details saved', () => location.hash === '#/trips'); ck('its details can still change', (await rides('White Baleno'))[0]?.id === now.id);
    await click(`[data-act=decline][data-id^="${now.id}"]`); await wait('declined', () => !$(`[data-act=decline][data-id^="${now.id}"]`)); await nav('#/edit/' + now.id); ck('after a no, everything can change again', !!$('#cost')); set('#cost', '25'); send();
    await wait('both copies', async () => (await rides('White Baleno')).length === 2); await new Promise(r => setTimeout(r, 400)); const both = await rides('White Baleno'); ck('the old copy stays, cancelled, because someone had asked', both.length === 2 && both.find(r => r.id === now.id).status === 'cancelled' && both.find(r => r.id !== now.id).cost === 25); await signOut();
  } catch (e) { log.push('STOPPED ' + e.message); }
  window.fetch = real;
  return log.join('\n');
}
