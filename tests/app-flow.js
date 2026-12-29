// Clicks through the real app as two made-up people, against the local test tools only.
// Start the emulators and a local server, open /app/ on 127.0.0.1, then in the console:
//   (await import('/tests/app-flow.js')).default()
export default async function flow() {
  if (location.hostname !== '127.0.0.1') throw Error('Local test copy only');
  const log = [], $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], text = () => $('#app').innerText + $$('#app .more:not([open]) > div').map(x => '\n' + x.textContent).join('');
  const ck = (name, ok) => log.push((ok ? 'ok   ' : 'FAIL ') + name);
  const wait = async (what, fn) => { for (let i = 0; i < 80; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 60)); } throw Error(`waited for ${what}; page says: ${text().slice(0, 300)} | ${$('#toast').innerText}`); };
  const click = async s => { await wait(s, () => $(s) && !$(s).disabled); $(s).click(); };
  const fill = v => Object.entries(v).forEach(([k, x]) => { const e = $(`#app [name="${k}"]`); e.value = x; e.dispatchEvent(new Event('change', { bubbles: true })); });
  const pick = (name, val) => { const e = $(`#app [name="${name}"][value="${val}"]`); e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); };
  const send = f => $(`[data-form=${f}]`).requestSubmit();
  const nav = async h => { location.hash = h; await new Promise(r => setTimeout(r, 120)); };
  const PASS = 'local-test-only', run = Date.now().toString(36);
  const mail = n => `${n}-${run}@example.com`;
  window.confirm = () => true;

  const DB = 'http://127.0.0.1:8080/v1/projects/demo-pool/databases/(default)/documents/', boss = { headers: { Authorization: 'Bearer owner' } };
  // Moves a ride and its requests in time, as if the clock had moved. Returns the old start.
  async function shift(id, startsAt) {
    const get = p => fetch(DB + p, boss).then(r => r.json()), was = (await get('rides/' + id)).fields.startsAt.timestampValue;
    const reqs = (await get('requests')).documents.filter(d => d.fields.rideId.stringValue === id).map(d => 'requests/' + d.name.split('/').pop());
    for (const p of ['rides/' + id, ...reqs]) await fetch(`${DB}${p}?updateMask.fieldPaths=startsAt`, { method: 'PATCH', ...boss, body: JSON.stringify({ fields: { startsAt: { timestampValue: startsAt } } }) });
    return was;
  }
  // Something else changing must not wipe a half-typed message.
  async function setTimeCheck() { document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); await new Promise(r => setTimeout(r, 200)); ck('typing survives updates', $('#msg').value === 'half typed'); }

  async function signOut() { await nav('#/account'); await click('[data-act=signout]'); await wait('sign-in page', () => $('[data-form=signin]')); }
  async function signIn(n) { fill({ email: mail(n), password: PASS }); send('signin'); await wait('signed in', () => !$('.tabs').hidden); }
  async function join(n, profile) {
    await click('[data-act=mode]'); await wait('join form', () => $('[data-form=join]'));
    fill({ email: mail(n), password: 'short' }); send('join'); await wait('short password error', () => text().includes('at least 8'));
    fill({ password: PASS }); send('join'); await wait('verify page', () => text().includes('Check your email'));
    await click('[data-act=verified]'); await wait('not confirmed', () => $('#toast').innerText.includes('Not confirmed'));
    const codes = (await (await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-pool/oobCodes')).json()).oobCodes;
    await fetch(codes.filter(c => c.email === mail(n)).at(-1).oobLink, { mode: 'no-cors' });
    await click('[data-act=verified]'); await wait('profile form', () => $('[data-form=profile]'));
    fill({ ...profile, phone: '12345' }); send('profile'); await wait('phone error', () => text().includes('10-digit'));
    fill({ phone: profile.phone }); send('profile'); await wait('age error', () => text().includes('18 or older') && $('.error').innerText);
    $('[name=adult]').checked = true; send('profile'); await wait('home', () => !$('.tabs').hidden);
  }
  try {
    await wait('page', () => $('[data-form=signin]') || !$('.tabs').hidden);
    if (!$('.tabs').hidden) await signOut();
    ck('signed out sees no rides', !$('.board') && $('.tabs').hidden);
    await nav('#/privacy'); ck('privacy page opens without login', text().includes('Who can see it')); await nav('#/');

    await join('driver', { name: 'Dana <b>Driver', phone: '+91 90000 00001', upi: 'dana@upi' });
    ck('sign up, confirm email, profile', true);
    await nav('#/post'); send('post'); await wait('model error', () => text().includes('Add the colour'));
    fill({ model: 'Grey Swift', seats: '6' }); ck('six seats lower the price to 35', $('[name=cost]').value === '35' && $('#h-cost').innerText.includes('₹35')); fill({ cost: '36' }); const days = $$('[name=days]'); pick('days', days[1].value); pick('days', days[2].value); send('post'); await wait('big car limit', () => $('.error').innerText.includes('₹35')); fill({ seats: '1' }); fill({ cost: '500' });
    send('post'); await wait('cost error', () => text().includes('₹0 to ₹50')); ck('cost limit', true);
    fill({ cost: '51' }); send('post'); await wait('₹51 refused', () => $('.error').innerText.includes('₹50'));
    fill({ cost: '45', home: '2', further: 'Koti <i>stand' }); send('post'); await wait('further needs LB Nagar', () => $('.error').innerText.includes('LB Nagar Metro')); ck('further place needs LB Nagar', true);
    fill({ home: '0', note: '<img src=x onerror=window.pwn=1>' }); send('post');
    await wait('two rides', () => $$('[data-act=cancelRide]').length === 2); ck('offer rides on two days', true);
    await click('#app a[href^="#/edit/"]'); await wait('edit form', () => $('[data-form=post][data-id]')); ck('edit keeps the further place', $('[name=further]').value === 'Koti <i>stand'); fill({ model: 'Red i20' }); send('post');
    await wait('edited', () => location.hash === '#/trips'); await signOut();

    await join('rider', { name: 'Riya Rider', phone: '9000000002', upi: '' });
    ck('no weekly count link for members', (await nav('#/account'), !$('a[href="#/stats"]'))); ck('invite and help are in the menu', !!$('[data-act=invite]') && !!$('.menu a[href="#/help"]')); await nav('#/help'); ck('help page opens with its own title', text().includes('If you are driving') && document.title.startsWith('Help')); await nav('#/account');
    await nav('#/stats'); ck('weekly count is closed to members', text().includes('Only the organiser') && !$('.counts')); await nav('#/find');
    if ($('.way').dataset.dir !== 'out') await click('#swap');
    await wait('rides listed', () => text().includes('Dana <b>Driver')); ck('rider sees the ride, names shown as plain text', !$('.who strong b'));
    ck('further place shows in the list as plain text', text().includes('Coming from Koti <i>stand') && !$('#app i'));
    ck('edit shows for riders', text().includes('Red i20'));
    const ride = $('.board a.ride').getAttribute('href').split('/').pop();
    await nav('#/ride/' + ride); ck('no phone before asking', !text().includes('90000') && !window.pwn);
    await click('[data-act=request]'); await wait('waiting', () => text().includes('Waiting'));
    await nav('#/trips'); await wait('no answer yet', () => text().includes("hasn't answered")); ck('no phone while waiting', !text().includes('9000000001'));
    await signOut();

    await signIn('driver'); await wait('badge', () => $('#badge').innerText === '1'); await nav('#/trips');
    await wait('request', () => text().includes('Riya Rider')); ck('driver sees no phone before accepting', !text().includes('9000000002'));
    await click('[data-act=accept]'); await wait('no number shared', () => text().includes("hasn't shared a number") && text().includes("can't see your number")); ck('accepting shares no number', text().includes('1 of 1 seats taken') && !text().includes('9000000002')); await signOut();

    await signIn('rider'); await nav('#/trips'); await wait('UPI', () => text().includes('dana@upi') && $('[data-act=share]')); ck('rider sees UPI but no number', !text().includes('9000000001'));
    await click('[data-act=share]'); await wait('shared', () => text().includes('can see your number')); await signOut();
    await signIn('driver'); await nav('#/trips'); await wait('rider number', () => text().includes('9000000002')); ck('driver sees the number once the rider shares it', true);
    await click('[data-act=share]'); await wait('driver shared', () => text().includes('Hide my number')); await signOut();
    await signIn('rider'); await nav('#/trips'); await wait('driver number', () => text().includes('9000000001')); ck('rider sees the number once the driver shares it', true);
    await click('[data-act=cancel]'); await wait('cancelled', () => text().includes('Cancelled')); ck('giving up a seat hides the phone', !text().includes('9000000001'));
    await nav('#/ride/' + ride); await wait('seat free again', () => text().includes('1 of 1 left')); await click('[data-act=request]'); await wait('asked again', () => text().includes('Waiting')); ck('can ask again after cancelling', true); await signOut();

    await signIn('driver'); await nav('#/trips'); await wait('request again', () => $('[data-act=accept]')); await click('[data-act=accept]'); await wait('accepted', () => $('a[href^="#/chat/"]')); await wait('contact card', () => $('[data-act=share]')); ck('asking again starts with numbers hidden', !text().includes('9000000002') && !text().includes('Hide my number'));
    await click('a[href^="#/chat/"]'); await wait('empty chat', () => text().includes('No messages yet')); send('message'); await wait('empty refused', () => $('.chat .error').innerText.includes('Type a message'));
    fill({ text: 'At pillar 12 <img src=x onerror=window.pwn=1>' }); send('message'); await wait('sent', () => $$('#msgs li.me').length === 1); ck('chat message shows as plain text', $('#msgs').innerText.includes('<img src=x') && !window.pwn && $('#msg').value === ''); await signOut();
    await signIn('rider'); await wait('unread badge', () => $('#chatbadge').innerText === '1'); await nav('#/chats'); await wait('chat in the list', () => $('#chatlist a[href^="#/chat/"]')); ck('chat list shows the last message as plain text', $('#chatlist').innerText.includes('At pillar 12 <img src=x') && !window.pwn);
    for (const [words, n] of [['nobody', 0], ['pillar', 1]]) { $('#chatsearch').value = words; $('#chatsearch').dispatchEvent(new Event('input', { bubbles: true })); ck(`chat search for ${words}`, $$('#chatlist a').length === n); } await nav('#/trips'); await wait('unread on card', () => text().includes('1 new')); ck('rider sees an unread count', true);
    await click('a[href^="#/chat/"]'); await wait('message', () => $('#msgs')?.innerText.includes('At pillar 12')); ck('chat page names the other people', !!$('#with').innerText.trim() && $$('#others details').length > 0); ck('driver is labelled, badge clears', $('#msgs').innerText.includes('(driver)') && $('#chatbadge').hidden);
    $('#msg').value = 'half typed'; await setTimeCheck(); fill({ text: 'Coming' }); send('message'); await wait('reply', () => $$('#msgs li.me').length === 1); await signOut();

    const was = await shift(ride, new Date(Date.now() - 60 * 6e4).toISOString());
    await signIn('rider'); await nav('#/trips'); await wait('lost link', () => $('a[href^="#/lost/"]')); ck('after arrival, chat and lost item both show', !!$('a[href^="#/chat/"]'));
    await click('a[href^="#/lost/"]'); await wait('lost chat', () => text().includes('Private chat with Dana')); fill({ text: 'I left a blue bag' }); send('message'); await wait('lost sent', () => $$('#msgs li.me').length === 1);
    $('#app details').open = true; send('lost'); await wait('details needed', () => $('[data-form=lost] .error').innerText); fill({ note: 'Blue bag' }); send('lost'); await wait('told us', () => $('#toast').innerText.includes('Sent to the organiser')); ck('lost item chat and report', !text().includes('People you blocked'));
    await nav('#/trips'); await wait('rating form', () => $('[data-form=rate]')); send('rate'); await wait('stars needed', () => $('[data-form=rate] .error').innerText); pick('stars', 4); send('rate'); await wait('rated', () => text().includes('You gave Dana')); ck('rider rates the driver once', !$('[data-form=rate]')); await signOut();
    await signIn('driver'); await nav('#/trips'); await wait('driver lost link', () => $('a[href^="#/lost/"]')); await click('a[href^="#/lost/"]'); await wait('lost message', () => $('#msgs')?.innerText.includes('blue bag')); ck('driver reads the lost item message', true);
    await nav('#/trips'); await wait('driver rating form', () => $('[data-form=rate]')); pick('stars', 5); send('rate'); await wait('rated back', () => text().includes('You gave Riya Rider')); ck('driver rates the rider', true); await signOut();
    await shift(ride, new Date(Date.now() - 120 * 6e4).toISOString());
    await signIn('rider'); await nav('#/chat/' + ride); await wait('closed', () => text().includes('This chat is closed')); await nav('#/trips'); ck('a finished ride leaves Upcoming', !$('.trip')); await nav('#/trips/done'); await wait('lost still open', () => $('a[href^="#/lost/"]')); ck('ride chat closes, lost item stays', !$('a[href^="#/chat/"]')); await signOut();
    await shift(ride, was); await signIn('driver'); await nav('#/trips'); await wait('ride back', () => $(`[data-act=cancelRide][data-id="${ride}"]`));
    await click(`[data-act=cancelRide][data-id="${ride}"]`); await wait('one ride left', () => $$('[data-act=cancelRide]').length === 1); await signOut();

    await signIn('rider'); await nav('#/trips'); await wait('told', () => text().includes('Ride cancelled')); ck('rider is told the ride is cancelled, chat gone', !$('a[href^="#/chat/"]') && !text().includes('9000000001'));
    await nav('#/find'); await wait('second ride', () => $('.board')); const second = $('.board a.ride').getAttribute('href').split('/').pop(); await nav('#/ride/' + second);
    $('#app details').open = true; send('report'); await wait('blocked', () => text().includes('Ride not available')); ck('report and block hides the driver', true);
    await nav('#/account'); await wait('block list', () => text().includes('People you blocked')); await click('[data-act=unblock]'); await wait('unblocked', () => !text().includes('People you blocked')); ck('unblock', true);
    $('#app details').open = true; fill({ delpass: 'wrong-password' }); send('delete'); await wait('wrong password', () => text().includes('password is wrong')); ck('delete needs the right password', true);
    fill({ delpass: PASS }); send('delete'); await wait('deleted', () => $('[data-form=signin]'));
    fill({ email: mail('rider'), password: PASS }); send('signin'); await wait('cannot sign in', () => text().includes('Email or password is wrong')); ck('deleted account cannot sign in', true);
    await signIn('driver'); await nav('#/trips'); await wait('repeat', () => $('[data-act=repeat]')); const had = $$('[data-act=cancelRide]').length; await click('[data-act=repeat]'); await wait('repeated', () => $$('[data-act=cancelRide]').length === had + 1); ck('offer again next week', true);
    await nav('#/account'); ck('score stays hidden until 3 ratings', $('.profile').innerText.includes('New member')); $('#app details').open = true; fill({ delpass: PASS }); send('delete'); await wait('driver deleted', () => $('[data-form=signin]')); ck('driver account with rides deletes', true);
    const admin = c => fetch(`http://127.0.0.1:8080/v1/projects/demo-pool/databases/(default)/documents/${c}`, { headers: { Authorization: 'Bearer owner' } }).then(r => r.json());
    const deep = async c => (await (await fetch(DB.slice(0, -1) + ':runQuery', { method: 'POST', ...boss, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: c, allDescendants: true }] } }) })).json()).filter(x => x.document).length;
    const chats = [await deep('messages'), await deep('lost'), await deep('private')]; ck(`no chats or numbers left behind (${chats})`, chats.every(n => n === 0));
    const left = await Promise.all(['users', 'rides', 'requests', 'blocks', 'scores', 'wanted'].map(async c => (await admin(c)).documents?.length || 0));
    ck(`nothing left behind (${left})`, left.every(n => n === 0));
  } catch (e) { log.push('STOPPED ' + e.message); }
  return log.join('\n');
}
