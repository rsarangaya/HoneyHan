// Co-op by room code in the browser, through the fake PeerJS server (tests/fakepeer.js), with the real menu.
// node tests/game.coopcode.test.js
const { run } = require('./lib');

run('co-op room codes', async ({ open, check, startBoth, peers }) => {
  const page = async seed => { const p = await open(seed, { start: false }); await p.setViewportSize({ width: 800, height: 700 }); await p.click('#welcomeCoop'); return p; };
  const status = p => p.evaluate(() => document.querySelector('[data-r="status"]').textContent);
  const says = (p, re) => p.waitForFunction(s => new RegExp(s).test(document.querySelector('[data-r="status"]').textContent), re.source, { timeout: 15000 }).then(() => true, () => false);
  const idle = p => p.evaluate(() => !coopS.link || coopS.link.closed && !coopS.link.sig);
  const hostCode = async p => { await p.click('[data-a="host"]'); await p.waitForFunction(() => document.querySelector('[data-r="code"]').value); return p.inputValue('[data-r="code"]'); };
  const join = async (p, code) => { await p.fill('[data-r="roomIn"]', code); await p.click('[data-a="join"]'); };

  const host = await page(4242), guest = await page(999);
  await join(guest, 'ab');
  check('a malformed code is refused at once', await says(guest, /6 letters and numbers/));
  await join(guest, 'ZZZZZZ');
  check('a wrong code says no game was found, and the socket is closed', await says(guest, /No game found/) && await idle(guest) && peers.clients.size === 0, await status(guest));

  peers.taken = 1;                                                                // the first id is refused: another code is tried
  const code = await hostCode(host);
  check('Host shows a 6 character code (retried after ID-TAKEN)', /^[2-9A-HJKMNP-Z]{6}$/.test(code) && peers.clients.has('honeyhan-' + code), code);
  await host.click('[data-a="close"]');
  await host.waitForTimeout(100);
  check('closing the menu while waiting cancels the room', await idle(host) && peers.clients.size === 0);

  await host.click('#welcomeCoop');
  const code2 = await hostCode(host);
  const junk = peers.clients.get('honeyhan-' + code2);
  junk.send('not json'); junk.send({ type: 'OFFER', src: 'x', payload: { sdp: { sdp: '<img src=x onerror="window.pwned=1">' } } }); junk.send({ type: 'OFFER', src: 'x', payload: { sdp: { sdp: 'a'.repeat(20000) } } }); junk.send({ type: 'ERROR', payload: { msg: '<b>x</b>' } });
  await host.waitForTimeout(200);
  check('junk from the server is ignored: the host still waits', await host.evaluate(() => !window.pwned && !coopS.link.closed && !coopS.link.peer && !/<b>x/.test(document.body.innerHTML)));

  await join(guest, ' ' + code2.toLowerCase() + ' ');
  const up = p => p.evaluate(() => T.until(() => coop.on && coopS.ready, 20000));
  check('the friend types the code (any case) and both connect on their own', await up(host) && await up(guest), `${await status(host)} / ${await status(guest)}`);
  await host.waitForTimeout(200);
  check('signaling sockets and heartbeats are closed once connected', peers.clients.size === 0 && await host.evaluate(() => !coopS.link.sig) && await guest.evaluate(() => !coopS.link.sig));
  await startBoth(host, guest);
  check('the lobby works as before: host Start begins both', await host.evaluate(() => coop.host && state === 'play') && await guest.evaluate(() => coop.guest && state === 'play'));
  await host.close(); await guest.close();

  // only the first joiner: two guests knock before the host has finished answering
  const h = await page(1), a = await page(2), b = await page(3);
  const code3 = await hostCode(h);
  await h.evaluate(() => { const g = coopS.link._gathered.bind(coopS.link); coopS.link._gathered = pc => new Promise(r => setTimeout(r, 1500)).then(() => g(pc)); });
  await join(a, code3);
  await h.waitForFunction(() => coopS.link.peer);
  await join(b, code3);
  check('a second joiner is told the game is full', await says(b, /already has a player/), await status(b));
  check('and the first one connects', await up(h) && await up(a) && await b.evaluate(() => !coop.on));
  await h.close(); await a.close(); await b.close();

  // timeout and server down
  const t = await page(4), u = await page(5);
  const code4 = await hostCode(t);
  await t.evaluate(() => { coopS.link.sig.onMsg = null; });                       // a host that never answers
  await u.evaluate(() => { Net.signal.joinMs = 1500; });
  await join(u, code4);
  check('no answer: the join times out with a message and cleans up', await says(u, /Could not connect/) && await idle(u), await status(u));
  peers.down = true;
  await join(u, code4);
  check('server down: join says so', await says(u, /Cannot reach the connection server/) && await idle(u));
  await u.click('[data-a="host"]');
  check('server down: host says so', await says(u, /Cannot reach the connection server/) && await idle(u));
  await u.click('summary'); await u.click('[data-a="mhost"]');
  check('the manual codes fallback still makes an invite', await u.waitForFunction(() => /^HH1o/.test(document.querySelector('[data-r="invite"]').value), null, { timeout: 15000 }).then(() => true, () => false));
}, { args: ['--disable-features=WebRtcHideLocalIpsWithMdns', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
