#!/usr/bin/env node
/**
 * Show / hide / front the overlay through the Coach console WebSocket bridge.
 *
 * This is the only way to drive the window without synthesising keystrokes, so
 * it is what the automated checks use.
 *
 *   node scripts/overlay-ctl.js show  <PIN> [port]
 *   node scripts/overlay-ctl.js hide  <PIN> [port]
 *   node scripts/overlay-ctl.js front <PIN> [port]
 *
 * The PIN is printed at boot: `[Main] Coach bridge listening on http://… (PIN 123456)`.
 */
const WebSocket = require('ws');

const [, , action = 'show', pin, portArg] = process.argv;
const port = Number(portArg || 47821);

if (!pin) {
  console.error('usage: node scripts/overlay-ctl.js <show|hide|front> <PIN> [port]');
  process.exit(2);
}
if (!['show', 'hide', 'front'].includes(action)) {
  console.error(`unknown action "${action}" (expected show|hide|front)`);
  process.exit(2);
}

const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
const done = (code, message) => {
  if (message) console.log(message);
  try {
    ws.close();
  } catch {}
  process.exit(code);
};

const timer = setTimeout(() => done(1, 'timeout: bridge did not answer'), 8000);

ws.on('open', () => {
  ws.send(JSON.stringify({ type: 'hello', pin, name: 'overlay-ctl', role: 'coach' }));
});

ws.on('message', (raw) => {
  let msg;
  try {
    msg = JSON.parse(raw.toString());
  } catch {
    return;
  }
  if (msg.type === 'error') {
    clearTimeout(timer);
    done(1, `bridge error: ${msg.message}`);
  }
  if (msg.type === 'welcome') {
    ws.send(JSON.stringify({ type: 'overlay', action }));
  }
  if (msg.type === 'state') {
    // The broadcast that follows the command confirms the bridge saw it.
    clearTimeout(timer);
    done(0, `overlay ${action} sent`);
  }
});

ws.on('error', (err) => {
  clearTimeout(timer);
  done(1, `connect failed: ${err.message}`);
});
