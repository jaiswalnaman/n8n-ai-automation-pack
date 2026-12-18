#!/usr/bin/env node
// Runs the JavaScript inside the workflows' Code nodes against the sample data in ./samples,
// outside n8n, so the logic can be checked without credentials. No dependencies.
// Run: node scripts/test-code-nodes.mjs

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = f => JSON.parse(readFileSync(join(root, f), 'utf8'));
const csv = f => {
  const [head, ...rows] = readFileSync(join(root, f), 'utf8').trim().split(/\r?\n/);
  const cols = head.split(',');
  return rows.map(line => {
    const cells = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map(c => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"'));
    return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? '']));
  });
};

// Minimal stand-ins for n8n's Code node helpers.
function runCode(workflow, nodeName, inputItems, nodeOutputs) {
  const node = workflow.nodes.find(n => n.name === nodeName);
  const $input = { all: () => inputItems, first: () => inputItems[0] };
  const $ = name => ({ first: () => nodeOutputs[name][0], all: () => nodeOutputs[name] });
  const fn = new Function('$input', '$', 'items', node.parameters.jsCode);
  return fn($input, $, inputItems);
}
const wrap = rows => rows.map(json => ({ json }));

let passed = 0;
const test = (name, f) => { f(); passed++; console.log(`PASS  ${name}`); };

// ---------- Workflow 02: FAQ retrieval ----------
const wf2 = load('workflows/02-faq-bot-with-human-handoff.json');
const faq = wrap(csv('samples/faq-sheet.csv'));
const ask = text => runCode(wf2, 'Find matching FAQs', faq, {
  'Telegram Trigger': [{ json: { message: { text, chat: { id: 111 }, from: { first_name: 'Ravi', username: 'ravi_k' } } } }]
})[0].json;

test('FAQ: opening-hours question finds the hours FAQ', () => {
  const r = ask('What time are you open on Sunday?');
  assert.equal(r.good_match, true);
  assert.match(r.context, /open/i);
  console.log('      ', JSON.stringify({ question: r.question, top_score: r.top_score, good_match: r.good_match }));
});
test('FAQ: delivery question finds the delivery FAQ', () => {
  const r = ask('Do you deliver to Gachibowli?');
  assert.equal(r.good_match, true);
  assert.match(r.context, /deliver/i);
});
test('FAQ: unrelated question goes to a human', () => {
  const r = ask('Can I get a refund for my broken order?');
  console.log('      ', JSON.stringify({ question: r.question, top_score: r.top_score, good_match: r.good_match }));
  assert.equal(r.good_match, false);
});
test('FAQ: empty message (photo/sticker) goes to a human', () => {
  const r = ask('');
  assert.equal(r.good_match, false);
  assert.equal(r.context, 'NO MATCHING FAQ FOUND');
});

// ---------- Workflow 03: daily brief ----------
const wf3 = load('workflows/03-daily-ai-brief.json');
const settings = { json: { feeds: 'https://a.example/rss\nhttps://b.example/rss, https://a.example/rss\nnot-a-url', hours_back: 24, max_headlines: 25 } };

test('Brief: feed list is split, de-duplicated and cleaned', () => {
  const out = runCode(wf3, 'One item per feed', [], { 'Brief settings': [settings] });
  assert.deepEqual(out.map(o => o.json.url), ['https://a.example/rss', 'https://b.example/rss']);
});

const now = Date.now();
const rss = load('samples/rss-items.json').map((a, i) => ({ json: { ...a, isoDate: new Date(now - a.hours_ago * 3600e3).toISOString() } }));
const picked = runCode(wf3, 'Pick fresh headlines', rss, { 'Brief settings': [settings] });
test('Brief: old and duplicate headlines are dropped', () => {
  const j = picked[0].json;
  assert.equal(j.headline_count, 4); // 6 items: 1 duplicate, 1 older than 24 h
  assert.doesNotMatch(j.headlines, /Old story/);
});

const watch = wrap(csv('samples/watchlist-sheet.csv'));
const brief = runCode(wf3, 'Build brief input', watch, { 'Pick fresh headlines': picked });
test('Brief: watchlist items found in the news are flagged', () => {
  const j = brief[0].json;
  assert.deepEqual(j.mentioned, ['QuickBite']);
  assert.match(j.watchlist, /QuickBite.*MENTIONED/);
  console.log('       mentioned:', JSON.stringify(j.mentioned));
});

console.log(`\n${passed} checks passed.`);
