#!/usr/bin/env node
/**
 * Send an arbitrary Coach-console command over the WebSocket bridge.
 *
 *   node scripts/coach-send.js <PIN> '<json command>'
 *
 * Examples:
 *   node scripts/coach-send.js 123456 '{"type":"scan"}'
 *   node scripts/coach-send.js 123456 '{"type":"ask"}'
 *   node scripts/coach-send.js 123456 '{"type":"transcript_add","speaker":"interviewer","text":"Explain the CAP theorem"}'
 *   node scripts/coach-send.js 123456 '{"type":"overlay","action":"show"}'
 */
const WebSocket = require('ws');

const [, , pin, rawCommand, portArg] = process.argv;
if (!pin || !rawCommand) {
  console.error("usage: node scripts/coach-send.js <PIN> '<json command>' [port]");
  process.exit(2);
}

let command;
try {
  const source = rawCommand.startsWith('@')
    ? require('fs').readFileSync(rawCommand.slice(1), 'utf8')
    : rawCommand;
  command = JSON.parse(source);
} catch (err) {
  console.error(`invalid JSON: ${err.message}`);
  process.exit(2);
}

const port = Number(portArg || 47821);
const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
const finish = (code, message) => {
  if (message) console.log(message);
  try {
    ws.close();
  } catch {}
  process.exit(code);
};
const timer = setTimeout(() => finish(1, 'timeout: bridge did not answer'), 8000);

ws.on('open', () => {
  ws.send(JSON.stringify({ type: 'hello', pin, name: 'cli', role: 'coach' }));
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
    finish(1, `bridge error: ${msg.message}`);
  }
  if (msg.type === 'welcome') {
    ws.send(JSON.stringify(command));
    setTimeout(() => {
      clearTimeout(timer);
      finish(0, `sent: ${JSON.stringify(command)}`);
    }, 400);
  }
});

ws.on('error', (err) => {
  clearTimeout(timer);
  finish(1, `connect failed: ${err.message}`);
});
