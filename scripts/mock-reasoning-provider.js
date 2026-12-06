#!/usr/bin/env node
/**
 * Mock OpenAI-compatible provider used to prove the empty-answer handling.
 *
 * Model names select the failure mode:
 *   reasoning-only  → streams `delta.reasoning_content` only, `content` stays empty
 *   empty-then-text → first request returns nothing, the retry returns a real answer
 *   empty-always    → always returns nothing (must end in an error card, never a blank card)
 *   ok              → normal streaming answer
 *
 *   node scripts/mock-reasoning-provider.js [port]
 */
const http = require('http');

const port = Number(process.argv[2] || 4999);
const calls = new Map();

const ANSWER = 'MOCK ANSWER: the sliding-window solution runs in O(n) time.';

function chunk(model, delta, finish = null) {
  return `data: ${JSON.stringify({
    id: 'chatcmpl-mock',
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;
}

http
  .createServer((req, res) => {
    if (!req.url.endsWith('/chat/completions')) {
      res.writeHead(404).end('not found');
      return;
    }
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      let parsed = {};
      try {
        parsed = JSON.parse(body);
      } catch {}
      const model = parsed.model || 'unknown';
      const n = (calls.get(model) || 0) + 1;
      calls.set(model, n);
      console.log(`[mock] model=${model} call#${n} stream=${parsed.stream !== false}`);

      const stream = parsed.stream !== false;
      const plan =
        model === 'reasoning-only'
          ? { reasoning: 'Let me think: hash map + two pointers gives O(n).', content: '' }
          : model === 'empty-then-text'
            ? n === 1
              ? { reasoning: '', content: '' }
              : { reasoning: '', content: ANSWER }
            : model === 'empty-always'
              ? { reasoning: '', content: '' }
              : { reasoning: '', content: ANSWER };

      if (!stream) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-mock',
            object: 'chat.completion',
            created: Math.floor(Date.now() / 1000),
            model,
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: plan.content || '' },
                finish_reason: 'stop',
              },
            ],
            usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
          }),
        );
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      if (plan.reasoning) {
        for (const piece of plan.reasoning.match(/.{1,20}/g) || []) {
          res.write(chunk(model, { reasoning_content: piece }));
        }
      }
      if (plan.content) {
        for (const piece of plan.content.match(/.{1,20}/g) || []) {
          res.write(chunk(model, { content: piece }));
        }
      }
      res.write(chunk(model, {}, 'stop'));
      res.write('data: [DONE]\n\n');
      res.end();
    });
  })
  .listen(port, '127.0.0.1', () => console.log(`[mock] listening on http://127.0.0.1:${port}/v1`));
