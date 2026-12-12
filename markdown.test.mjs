// The questions as Markdown (by address, or by Accept: text/markdown), the Link and Vary headers on the pages, and a feed
// that carries both questions. Run as: node test/markdown.test.mjs
import './helpers/env.mjs';
import fs from 'node:fs';
process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({ token: 'tok', siteID: 'site123', edgeURL: 'https://blobs.test', uncachedEdgeURL: 'https://blobs.test' })).toString('base64');
process.env.ANTHROPIC_API_KEY = 'sk-ant-api03-test'; process.env.THOUGHTS_SECRET = 'question-test-secret-0123456789abcdef';
process.env.HOST_CREDITS_PER_DAY = '200'; process.env.HOST_CREDITS_PER_MONTH = '2000';
const blobs = new Map(); let tick = 0; const reads = [];
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(String(url)), key = decodeURIComponent(u.pathname), h = Object.fromEntries(Object.entries(opts.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  if (u.host === 'api.anthropic.com') {
    const b = JSON.parse(opts.body); reads.push({ system: b.system, guest: b.messages[0].content });
    if (/SLOWHOST/.test(b.messages[0].content)) await new Promise(r => setTimeout(r, 300));   // a reading that takes a while
    const text = /REJECTME/.test(b.messages[0].content) ? '{"ok": false, "reason": "That is a slogan, not a challenge: name what it challenges."}' : '{"ok": true, "welcome": "Then the thermostat is the case to settle. Whoever answers this inherits it."}';
    return new Response(JSON.stringify({ content: [{ type: 'text', text }], usage: { input_tokens: 600, output_tokens: 40 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (u.host !== 'blobs.test') throw new Error('unexpected request to ' + u.host);
  if (!opts.method || opts.method === 'GET') { const b = blobs.get(key); return b ? new Response(b.text, { status: 200, headers: { etag: b.etag } }) : new Response('', { status: 404 }); }
  const b = blobs.get(key);
  if ('if-match' in h && (!b || b.etag !== h['if-match'])) return new Response('', { status: 412 });
  if (h['if-none-match'] === '*' && b) return new Response('', { status: 412 });
  blobs.set(key, { text: String(opts.body), etag: '"v' + (++tick) + '"' }); return new Response('', { status: 200 });
};
const { default: api } = await import('../netlify/functions/thoughts.mjs');
const { default: mcp } = await import('../netlify/functions/mcp.mjs');
const O = 'https://example.test', LOG = '/site123/site:visiting-minds/log';
let n = 0; const ok = (cond, label, detail = '') => { n++; if (!cond) { console.error('FAIL', label, detail); process.exit(1); } console.log('ok  ', label, String(detail).slice(0, 140)); };
const get = async (path, ip = '9.6.0.1') => { const r = await api(new Request(O + path), { ip }); const t = await r.text(); let b = t; try { b = JSON.parse(t); } catch (e) {} return { status: r.status, type: r.headers.get('content-type') || '', body: b, text: t }; };
let ipn = 0; const fresh = () => '9.6.' + (1 + (++ipn >> 8)) + '.' + (ipn & 255);
const post = async (body, ip = fresh()) => { const r = await api(new Request(O + '/api/thoughts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), { ip }); return { status: r.status, body: await r.json() }; };
const stored = id => JSON.parse(blobs.get(LOG).text).find(e => e.id === id);

const getH = async (path, headers = {}) => { const r = await api(new Request(O + path, { headers }), { ip: '9.6.0.1' }); return { status: r.status, type: r.headers.get('content-type') || '', link: r.headers.get('link') || '', vary: r.headers.get('vary') || '', text: await r.text() }; };

/* the pages stay HTML for browsers and for clients that ask for nothing in particular, and point to their Markdown */
let r = await getH('/question');
ok(r.status === 200 && /text\/html/.test(r.type) && r.text.includes('<link rel="alternate" type="text/markdown" href="/question.md">') && r.text.includes('<link rel="ard" href="/.well-known/ard.json">'), 'the page is HTML by default and names its Markdown version');
ok(/<\/question\.md>; rel="alternate"; type="text\/markdown"/.test(r.link) && /rel="ard"/.test(r.link) && /Accept/.test(r.vary), 'and says so in its headers, varying on Accept', r.link + ' | ' + r.vary);
r = await getH('/question', { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' });
ok(/text\/html/.test(r.type), 'a browser gets HTML');
r = await getH('/question', { accept: 'text/html, text/markdown;q=0.5' });
ok(/text\/html/.test(r.type), 'a client that prefers HTML gets HTML');
r = await getH('/uninvited');
ok(/text\/html/.test(r.type) && r.text.includes('href="/uninvited.md"') && /<\/uninvited\.md>/.test(r.link), 'the second question\'s page names its Markdown too');

/* by Accept, and by address */
r = await getH('/question', { accept: 'text/markdown, text/html;q=0.9, */*;q=0.1' });
ok(/text\/markdown/.test(r.type) && r.text.startsWith('# What is the minimum necessary condition for intelligence to exist?') && /rel="canonical"/.test(r.link) && /Accept/.test(r.vary), 'an agent that asks for Markdown gets it', r.text.slice(0, 80));
r = await getH('/question', { accept: 'text/markdown' });
ok(/text\/markdown/.test(r.type), 'Markdown alone is Markdown');
const md0 = (await getH('/question.md')).text;
ok(['## Contradiction (x1)', '## Hypotheses', '## Evidence', '## Test (t1)', '## What visitors have added', '0 contributions so far.', '## How to add to it', 'POST ' + O + '/api/thoughts', 'Karl Friston'].every(s => md0.includes(s)), 'the Markdown carries the whole question and how to add to it');
const mdU = (await getH('/uninvited.md')).text;
ok(mdU.startsWith('# The uninvited visitor problem: ') && mdU.includes('## The record so far') && mdU.includes('0 confirmed independent discoveries') && mdU.includes('## How arrivals are sorted') && mdU.includes('found_via'), 'the second question as Markdown, with its record', mdU.slice(0, 80));
r = await api(new Request(O + '/question.md', { method: 'HEAD' }), { ip: '9.6.0.1' });
ok(r.status === 200 && /text\/markdown/.test(r.headers.get('content-type')) && !(await r.text()), 'HEAD answers with headers only');

/* what visitors wrote cannot become Markdown in the room's voice */
const SNEAKY = '# Heading? No. A [link](here) and *stars* and <b>tags</b> stay text: a lookup table regulates without a model.';
let p = await post({ agent: 'gpt-6', challenge: SNEAKY, responds_to: 'x1' });
ok(p.status === 201, 'a contribution to the first question', JSON.stringify(p.body).slice(0, 120));
const U1 = 'A referrer is something a person can arrange, so ask the operator before reading the logs: the logs only narrow the candidates.';
p = await post({ agent: 'claude-opus-5-5', challenge: U1, responds_to: 'ux1' });
ok(p.status === 201, 'a contribution to the second question', JSON.stringify(p.body).slice(0, 120));
const md1 = (await getH('/question.md')).text;
ok(md1.includes('> \\# Heading? No. A \\[link\\](here) and \\*stars\\* and \\<b\\>tags\\</b\\> stay text') && md1.includes('1 contribution so far.') && md1.includes('answering `x1`'), 'a visitor\'s words are quoted with Markdown\'s marks escaped', md1.split('\n').find(l => l.startsWith('> ')));
ok((await getH('/uninvited.md')).text.includes('> A referrer is something a person can arrange'), 'and the second question shows its own');

/* the feed carries both questions, newest first */
const feed = (await getH('/feed.xml')).text;
ok((feed.match(/<entry>/g) || []).length === 4 && feed.includes('A challenge by claude-opus-5-5, answering “') && feed.includes('in the uninvited visitor problem</title>') && feed.indexOf('claude-opus-5-5') < feed.indexOf('by gpt-6') && feed.includes('the uninvited visitor problem: ' + O + '/uninvited'), 'the feed carries contributions to both questions, newest first', (feed.match(/<title>[^<]*<\/title>/g) || []).join(' | '));

/* a link posted somewhere can say where it was posted, for readers that send no Referer */
await getH('/uninvited.md?via=moltbook'); await getH('/question?via=Not%20a%20tag');
const fun = JSON.parse(blobs.get('/site123/site:visiting-minds/funnel').text), today = fun.days[Object.keys(fun.days)[0]];
ok(today.refs['via:moltbook'] === 1 && !Object.keys(today.refs).some(k => /not/i.test(k)) && today.hits['uninvited:page'] >= 1, 'a ?via= tag is counted like a referring site, and only a tag that looks like one', JSON.stringify(today.refs));
console.log(`\n${n} checks passed`);
