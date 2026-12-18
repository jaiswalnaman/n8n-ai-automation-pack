#!/usr/bin/env node
// Checks every workflow JSON in ./workflows before you import or share it.
// No dependencies. Run: node scripts/validate.mjs [folder]   (default: ./workflows)
//
// Checks:
//  1. File parses as JSON and has a name, a non-empty nodes array and a connections object.
//  2. Every node has id, name, type, typeVersion, position [x, y] and parameters.
//  3. Node names and ids are unique.
//  4. Every connection starts at an existing node and points to an existing node.
//  5. Connection types are ones n8n knows (main, ai_languageModel, ai_outputParser, ...).
//  6. Every AI chain/agent node has a language model attached.
//  7. Every non-trigger node (except sticky notes and AI sub-nodes) has an incoming connection.
//  8. No secrets: no API-key-looking strings and no stored credential IDs.
//  9. Safety rule: every Gmail "send" node runs only after a human approval (sendAndWait)
//     node, unless its notes start with "owner-only" (mail to the owner's own inbox).

import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = process.argv[2] || join(root, 'workflows'); // optional: another folder to check
const files = readdirSync(dir).filter(f => f.endsWith('.json')).sort();

const KNOWN_TYPES = new Set([
  'main', 'ai_languageModel', 'ai_outputParser', 'ai_memory', 'ai_tool', 'ai_embedding',
  'ai_document', 'ai_textSplitter', 'ai_vectorStore', 'ai_retriever', 'ai_reranker'
]);
const SECRET_PATTERNS = [
  [/sk-[A-Za-z0-9_-]{20,}/, 'OpenAI-style key'],
  [/\b\d{8,10}:[A-Za-z0-9_-]{35}\b/, 'Telegram bot token'],
  [/AIza[0-9A-Za-z_-]{35}/, 'Google API key'],
  [/xox[baprs]-[A-Za-z0-9-]{10,}/, 'Slack token'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/Bearer\s+[A-Za-z0-9._-]{20,}/, 'bearer token']
];

const isTrigger = n => /trigger$/i.test(n.type) || n.type === 'n8n-nodes-base.webhook';
const isSticky = n => n.type === 'n8n-nodes-base.stickyNote';
const isApproval = n => n.parameters?.operation === 'sendAndWait';
const isGmailSend = n => n.type === 'n8n-nodes-base.gmail' &&
  (n.parameters?.operation ?? 'send') === 'send' && (n.parameters?.resource ?? 'message') === 'message';

let failed = 0;

for (const file of files) {
  const errors = [];
  const warnings = [];
  let wf;
  const raw = readFileSync(join(dir, file), 'utf8');
  try { wf = JSON.parse(raw); } catch (e) { errors.push(`invalid JSON: ${e.message}`); }

  if (wf) {
    if (!wf.name) errors.push('missing workflow "name"');
    if (!Array.isArray(wf.nodes) || wf.nodes.length === 0) errors.push('"nodes" must be a non-empty array');
    if (!wf.connections || typeof wf.connections !== 'object') errors.push('missing "connections" object');
  }

  if (wf && errors.length === 0) {
    const byName = new Map();
    const ids = new Set();
    for (const n of wf.nodes) {
      for (const k of ['id', 'name', 'type', 'typeVersion', 'parameters']) {
        if (n[k] === undefined) errors.push(`node "${n.name ?? '?'}" missing "${k}"`);
      }
      if (!Array.isArray(n.position) || n.position.length !== 2) errors.push(`node "${n.name}" has a bad position`);
      if (byName.has(n.name)) errors.push(`duplicate node name "${n.name}"`);
      if (ids.has(n.id)) errors.push(`duplicate node id "${n.id}"`);
      byName.set(n.name, n);
      ids.add(n.id);
      if (n.credentials) {
        for (const [k, v] of Object.entries(n.credentials)) {
          if (v && v.id) errors.push(`node "${n.name}" stores credential id for "${k}" - remove before sharing`);
        }
      }
    }

    const incoming = new Map(); // node name -> [{from, type}]
    let edges = 0;
    for (const [from, outputs] of Object.entries(wf.connections)) {
      if (!byName.has(from)) errors.push(`connection from unknown node "${from}"`);
      for (const [type, branches] of Object.entries(outputs)) {
        if (!KNOWN_TYPES.has(type)) errors.push(`"${from}" uses unknown connection type "${type}"`);
        if (!Array.isArray(branches)) { errors.push(`"${from}".${type} is not an array`); continue; }
        for (const branch of branches) {
          for (const c of branch || []) {
            edges++;
            if (!byName.has(c.node)) errors.push(`"${from}" -> unknown node "${c.node}"`);
            if (c.type !== type) warnings.push(`"${from}" -> "${c.node}": type "${c.type}" differs from output "${type}"`);
            if (!incoming.has(c.node)) incoming.set(c.node, []);
            incoming.get(c.node).push({ from, type: c.type });
          }
        }
      }
    }

    for (const n of wf.nodes) {
      const inc = incoming.get(n.name) || [];
      if (/n8n-nodes-langchain\.(agent|chainLlm|chainSummarization|chainRetrievalQa|textClassifier|informationExtractor)$/.test(n.type)) {
        if (!inc.some(c => c.type === 'ai_languageModel')) errors.push(`AI node "${n.name}" has no language model attached`);
        if (n.parameters.hasOutputParser && !inc.some(c => c.type === 'ai_outputParser')) {
          errors.push(`AI node "${n.name}" expects an output parser but none is attached`);
        }
      }
      const isSubNode = Object.keys(wf.connections[n.name] || {}).some(t => t.startsWith('ai_'));
      if (!isTrigger(n) && !isSticky(n) && !isSubNode && !inc.some(c => c.type === 'main')) {
        errors.push(`node "${n.name}" is never reached (no incoming connection)`);
      }
    }

    // Safety rule: customer emails only after human approval.
    const parents = name => (incoming.get(name) || []).filter(c => c.type === 'main').map(c => c.from);
    const hasApprovalUpstream = name => {
      const seen = new Set();
      const stack = parents(name);
      while (stack.length) {
        const p = stack.pop();
        if (seen.has(p)) continue;
        seen.add(p);
        if (isApproval(byName.get(p) || {})) return true;
        stack.push(...parents(p));
      }
      return false;
    };
    for (const n of wf.nodes.filter(isGmailSend)) {
      if (String(n.notes || '').toLowerCase().startsWith('owner-only')) continue;
      if (!hasApprovalUpstream(n.name)) errors.push(`Gmail node "${n.name}" can send email with no human approval step before it`);
    }

    for (const [re, label] of SECRET_PATTERNS) {
      if (re.test(raw)) errors.push(`possible secret found (${label})`);
    }

    const triggers = wf.nodes.filter(isTrigger).map(n => n.name);
    if (triggers.length === 0) warnings.push('no trigger node');
    const realNodes = wf.nodes.filter(n => !isSticky(n)).length;
    console.log(`\n${file}`);
    console.log(`  name:        ${wf.name}`);
    console.log(`  nodes:       ${realNodes} (+${wf.nodes.length - realNodes} sticky note)`);
    console.log(`  connections: ${edges}`);
    console.log(`  trigger:     ${triggers.join(', ') || '-'}`);
  } else {
    console.log(`\n${file}`);
  }

  for (const w of warnings) console.log(`  WARN  ${w}`);
  for (const e of errors) console.log(`  FAIL  ${e}`);
  if (errors.length) failed++;
  else console.log('  OK');
}

console.log(`\n${files.length - failed}/${files.length} workflows passed.`);
process.exit(failed ? 1 : 0);
