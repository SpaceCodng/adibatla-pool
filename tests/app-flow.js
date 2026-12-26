// Clicks through the real app as two made-up people, against the local test tools only.
// Start the emulators and a local server, open /app/ on 127.0.0.1, then in the console:
//   (await import('/tests/app-flow.js')).default()
export default async function flow() {
  if (location.hostname !== '127.0.0.1') throw Error('Local test copy only');
  const log = [], $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], text = () => $('#app').innerText;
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
    fill({ model: 'Grey Swift', cost: '500', seats: '1' }); const days = $$('[name=days]'); pick('days', days[1].value); pick('days', days[2].value);
    send('post'); await wait('cost error', () => text().includes('₹0 to ₹50')); ck('cost limit', true);
    fill({ cost: '51' }); send('post'); await wait('₹51 refused', () => $('.error').innerText.includes('₹50'));
    fill({ cost: '45', home: '2', further: 'Koti <i>stand' }); send('post'); await wait('further needs LB Nagar', () => $('.error').innerText.includes('LB Nagar Metro')); ck('further place needs LB Nagar', true);
    fill({ home: '0', note: '<img src=x onerror=window.pwn=1>' }); send('post');
    await wait('two rides', () => $$('[data-act=cancelRide]').length === 2); ck('offer rides on two days', true);
    await click('#app a[href^="#/edit/"]'); await wait('edit form', () => $('[data-form=edit]')); ck('edit keeps the further place', $('[name=further]').value === 'Koti <i>stand'); fill({ model: 'Red i20' }); send('edit');
    await wait('edited', () => location.hash === '#/trips'); await signOut();

    await join('rider', { name: 'Riya Rider', phone: '9000000002', upi: '' });
    ck('no weekly count link for members', (await nav('#/account'), !$('a[href="#/stats"]')));
    await nav('#/stats'); ck('weekly count is closed to members', text().includes('Only the organiser') && !$('.counts')); await nav('#/find');
    if (!text().includes('to\nAdibatla')) await click('#swap');
    await wait('rides listed', () => text().includes('Dana <b>Driver')); ck('rider sees the ride, names shown as plain text', !$('#app b'));
    ck('further place shows in the list as plain text', text().includes('Coming from Koti <i>stand') && !$('#app i'));
    ck('edit shows for riders', text().includes('Red i20'));
    const ride = $('.board a.ride').getAttribute('href').split('/').pop();
    await nav('#/ride/' + ride); ck('no phone before asking', !text().includes('90000') && !window.pwn);
    await click('[data-act=request]'); await wait('waiting', () => text().includes('Waiting'));
    await nav('#/trips'); await wait('no answer yet', () => text().includes("hasn't answered")); ck('no phone while waiting', !text().includes('9000000001'));
    await signOut();

    await signIn('driver'); await wait('badge', () => $('#badge').innerText === '1'); await nav('#/trips');
    await wait('request', () => text().includes('Riya Rider')); ck('driver sees no phone before accepting', !text().includes('9000000002'));
    await click('[data-act=accept]'); await wait('rider phone', () => text().includes('9000000002')); ck('driver sees phone after accepting', text().includes('1 of 1 seats taken')); await signOut();

    await signIn('rider'); await nav('#/trips'); await wait('driver phone', () => text().includes('9000000001') && text().includes('dana@upi')); ck('rider sees phone and UPI after accept', true);
    await click('[data-act=cancel]'); await wait('cancelled', () => text().includes('Cancelled')); ck('giving up a seat hides the phone', !text().includes('9000000001'));
    await nav('#/ride/' + ride); await wait('seat free again', () => text().includes('1 of 1 left')); await click('[data-act=request]'); await wait('asked again', () => text().includes('Waiting')); ck('can ask again after cancelling', true); await signOut();

    await signIn('driver'); await nav('#/trips'); await wait('request again', () => $('[data-act=accept]')); await click('[data-act=accept]'); await wait('accepted', () => text().includes('9000000002'));
    await click(`[data-act=cancelRide][data-id="${ride}"]`); await wait('one ride left', () => $$('[data-act=cancelRide]').length === 1); await signOut();

    await signIn('rider'); await nav('#/trips'); await wait('told', () => text().includes('Ride cancelled')); ck('rider is told the ride is cancelled, phone hidden', !text().includes('9000000001'));
    await nav('#/find'); await wait('second ride', () => $('.board')); const second = $('.board a.ride').getAttribute('href').split('/').pop(); await nav('#/ride/' + second);
    $('#app details').open = true; send('report'); await wait('blocked', () => text().includes('Ride not available')); ck('report and block hides the driver', true);
    await nav('#/account'); await wait('block list', () => text().includes('People you blocked')); await click('[data-act=unblock]'); await wait('unblocked', () => !text().includes('People you blocked')); ck('unblock', true);
    $('#app details').open = true; fill({ delpass: 'wrong-password' }); send('delete'); await wait('wrong password', () => text().includes('password is wrong')); ck('delete needs the right password', true);
    fill({ delpass: PASS }); send('delete'); await wait('deleted', () => $('[data-form=signin]'));
    fill({ email: mail('rider'), password: PASS }); send('signin'); await wait('cannot sign in', () => text().includes('Email or password is wrong')); ck('deleted account cannot sign in', true);
    await signIn('driver'); await nav('#/account'); $('#app details').open = true; fill({ delpass: PASS }); send('delete'); await wait('driver deleted', () => $('[data-form=signin]')); ck('driver account with rides deletes', true);
    const admin = c => fetch(`http://127.0.0.1:8080/v1/projects/demo-pool/databases/(default)/documents/${c}`, { headers: { Authorization: 'Bearer owner' } }).then(r => r.json());
    const left = await Promise.all(['users', 'rides', 'requests', 'blocks'].map(async c => (await admin(c)).documents?.length || 0));
    ck(`nothing left behind (${left})`, left.every(n => n === 0));
  } catch (e) { log.push('STOPPED ' + e.message); }
  return log.join('\n');
}
