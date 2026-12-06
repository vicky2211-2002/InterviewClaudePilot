#!/usr/bin/env node
/**
 * Print the last N answers from the Coach bridge snapshot.
 *
 *   node scripts/coach-answers.js <PIN> [count] [port]
 */
const WebSocket = require('ws');

const [, , pin, countArg, portArg] = process.argv;
if (!pin) {
  console.error('usage: node scripts/coach-answers.js <PIN> [count] [port]');
  process.exit(2);
}
const count = Number(countArg || 2);
const port = Number(portArg || 47821);

const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
const done = (code, msg) => {
  if (msg) console.log(msg);
  try { ws.close(); } catch {}
  process.exit(code);
};
const timer = setTimeout(() => done(1, 'timeout'), 8000);

ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', pin, name: 'answers', role: 'coach' })));

ws.on('message', (raw) => {
  let msg;
  try { msg = JSON.parse(raw.toString()); } catch { return; }
  if (msg.type === 'error') { clearTimeout(timer); done(1, `error: ${msg.message}`); }
  if (msg.type === 'welcome') {
    clearTimeout(timer);
    const answers = (msg.snapshot?.answers || []).slice(-count);
    for (const a of answers) {
      console.log('='.repeat(78));
      console.log(`id=${a.id} tone=${a.tone ?? '-'} streaming=${a.streaming} chars=${(a.text || '').length}`);
      console.log('-'.repeat(78));
      console.log(a.text || `(no text) error=${a.error || 'none'}`);
    }
    done(0);
  }
});

ws.on('error', (err) => { clearTimeout(timer); done(1, `connect failed: ${err.message}`); });
