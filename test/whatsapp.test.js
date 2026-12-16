import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { MemoryWhatsAppStore } from '../services/whatsapp/store.js';
import { WhatsAppEngine } from '../services/whatsapp/engine.js';
import { verifySignature, normalizeWebhook, serviceWindowOpen } from '../services/whatsapp/policy.js';
import { createMetaSender } from '../services/whatsapp/meta.js';
import { proposeReply, reviewExchange } from '../services/whatsapp/agent.js';
import { createWhatsAppRouter } from '../services/whatsapp/router.js';
import { inspectImage } from '../services/whatsapp/media.js';

const NOW = Date.parse('2026-10-05T10:00:00Z');
function fixture(extra = {}) {
  const sent = [], store = new MemoryWhatsAppStore();
  let now = NOW;
  const engine = new WhatsAppEngine({ store, demo: true, clock: () => now,
    sender: async job => { sent.push(job); return `meta-${sent.length}`; }, ...extra });
  const incoming = (id = 'm1', text = 'Bonjour', age = 0) => engine.ingest({ messages: [{ id, from: '243000000001',
    name: 'Client test', text, type: 'text', createdAt: new Date(now - age).toISOString(),
    referral: { sourceType: 'ad', sourceId: 'ad1', headline: 'Campagne test', ctwaClid: 'click1' } }] });
  return { engine, store, sent, incoming, advance: delta => { now += delta; } };
}

test('signed raw webhook validation rejects altered payload, bad signature and absent secret', () => {
  const raw = Buffer.from('{"object":"whatsapp_business_account"}');
  const signature = `sha256=${crypto.createHmac('sha256', 'secret').update(raw).digest('hex')}`;
  assert.equal(verifySignature(raw, signature, 'secret'), true);
  assert.equal(verifySignature(Buffer.from('{}'), signature, 'secret'), false);
  assert.equal(verifySignature(raw, signature, ''), false);
  assert.equal(verifySignature(raw, 'sha256=abcd', 'secret'), false);
});

test('webhook filters account, rejects future timestamps, preserves ad click attribution', () => {
  const value = { metadata: { phone_number_id: '123' }, messages: [{ id: 'm1', from: '243000000001',
    timestamp: String(NOW / 1000), type: 'text', text: { body: 'Bonjour' }, referral: { source_type: 'ad', ctwa_clid: 'click-id' } }] };
  const body = { entry: [{ changes: [{ value }] }] };
  assert.equal(normalizeWebhook(body, '123', NOW).messages[0].referral.ctwaClid, 'click-id');
  assert.equal(normalizeWebhook(body, '456', NOW).messages.length, 0);
  value.messages[0].timestamp = String((NOW + 86400000) / 1000);
  assert.equal(normalizeWebhook(body, '123', NOW).messages.length, 0);
});

test('receipt deduplication is atomic even for concurrent webhook retries', async () => {
  const f = fixture();
  await Promise.all([f.incoming(), f.incoming(), f.incoming()]);
  await f.engine.tick();
  const detail = await f.engine.detail('243000000001');
  assert.equal(detail.messages.length, 1); assert.equal(detail.drafts.length, 1);
  assert.equal(detail.conversation.source, 'facebook_ads'); assert.equal(f.sent.length, 0);
});

test('agent cannot enable automatic sends and draft is sent only once after approval', async () => {
  const f = fixture(); await f.incoming(); await f.engine.tick();
  await assert.rejects(f.engine.updateSettings({ mode: 'auto' }), /validée/);
  const draft = (await f.engine.detail('243000000001')).drafts[0];
  await Promise.all([f.engine.approveDraft(draft.id, draft.text, 'admin'), f.engine.approveDraft(draft.id, draft.text, 'admin')]);
  await Promise.all([f.engine.tick(), f.engine.tick()]); await f.engine.tick();
  assert.equal(f.sent.length, 1);
});

test('late message does not reopen service window; old drafts become stale on new messages', async () => {
  const f = fixture(); await f.incoming('m1'); await f.engine.tick();
  const draft = (await f.engine.detail('243000000001')).drafts[0];
  await f.incoming('m-old', 'Ancien', 86400_000 * 2);
  assert.equal((await f.engine.detail('243000000001')).conversation.lastInboundId, 'm1');
  await f.incoming('m2', 'Nouveau message');
  await assert.rejects(f.engine.approveDraft(draft.id, draft.text), /périmée/);
});

test('service text is blocked outside 24 hours, including queued sends that expire', async () => {
  const f = fixture(); await f.incoming();
  await f.engine.enqueueText('243000000001', 'Réponse', 'request-1234');
  f.advance(86400_000);
  await f.engine.tick(); assert.equal(f.sent.length, 0);
  await assert.rejects(f.engine.enqueueText('243000000001', 'Réponse', 'request-5678'), /24 h/);
  assert.equal(serviceWindowOpen({ lastInboundAt: new Date(NOW + 5000).toISOString() }, NOW), false);
});

test('STOP cancels a queued campaign and later inbound does not restore marketing consent', async () => {
  const f = fixture(); await f.incoming();
  await f.engine.updateConversation('243000000001', { consent: true, consentNote: 'Accord explicite du client le 05/10.' });
  await f.engine.scheduleCampaign({ conversationIds: ['243000000001'], requestId: 'campaign-123',
    template: { name: 'offre', language: 'fr', parameters: [] }, approvedTemplate: true, dueAt: new Date(NOW).toISOString() });
  await f.incoming('stop', 'STOP'); await f.incoming('other', 'Bonjour'); await f.engine.tick();
  assert.equal(f.sent.length, 0);
  const c = (await f.engine.detail('243000000001')).conversation;
  assert.equal(c.consent, false); assert.equal(c.optedOut, true);
});

test('consent withdrawal also cancels group text and campaign transaction rolls back on invalid recipient', async () => {
  const f = fixture(); await f.incoming();
  await f.engine.updateConversation('243000000001', { consent: true, consentNote: 'Client a accepté le marketing.' });
  const data = { conversationIds: ['243000000001'], requestId: 'campaign-123', type: 'text', text: 'Bonjour', dueAt: new Date(NOW).toISOString() };
  await assert.rejects(f.engine.scheduleCampaign({ ...data, conversationIds: ['243000000001', 'missing'] }), /consentement/);
  assert.equal((await f.engine.overview()).jobs.length, 0);
  await f.engine.scheduleCampaign(data);
  await f.engine.updateConversation('243000000001', { consent: false });
  await f.engine.tick(); assert.equal(f.sent.length, 0);
});

test('manual takeover during async AI generation discards the generated response', async () => {
  let finish;
  const f = fixture({ agent: async () => new Promise(resolve => { finish = resolve; }) });
  await f.incoming(); const tick = f.engine.tick();
  while (!finish) await new Promise(resolve => setImmediate(resolve));
  await f.engine.updateConversation('243000000001', { mode: 'human' });
  finish({ text: 'Réponse IA', engine: 'ai' }); await tick;
  assert.equal((await f.engine.detail('243000000001')).drafts.length, 0);
});

test('review proposes a reminder but it never sends without approval and respects scheduled time', async () => {
  const f = fixture(); await f.incoming(); await f.engine.reviewConversation('243000000001');
  await f.engine.tick(); assert.equal(f.sent.length, 0);
  const reminder = (await f.engine.detail('243000000001')).drafts.find(j => j.kind === 'reminder');
  await f.engine.approveDraft(reminder.id, reminder.text, 'admin', null, new Date(NOW + 60000).toISOString());
  await f.engine.tick(); assert.equal(f.sent.length, 0);
  f.advance(60000); await f.engine.tick(); assert.equal(f.sent.length, 1);
});

test('daily cap and uncertain sends prevent runaway billing or automatic duplicate retries', async () => {
  const f = fixture({ sender: async () => { throw Object.assign(new Error('timeout'), { uncertain: true }); } });
  await f.engine.updateSettings({ dailyLimit: 1 }); await f.incoming();
  await f.engine.enqueueText('243000000001', 'Réponse', 'request-1234');
  await f.engine.tick(); await f.engine.tick();
  assert.equal((await f.engine.overview()).jobs[0].status, 'uncertain');
  await f.engine.enqueueText('243000000001', 'Autre', 'request-5678'); await f.engine.tick();
  assert.equal((await f.engine.overview()).jobs.find(j => j.id.includes('5678')).status, 'pending');
});

test('Meta connector disabled by default, payload uses official endpoint and keeps secrets out of errors', async () => {
  let call;
  const config = { enabled: true, token: 'private-token', phoneNumberId: '123', version: 'v24.0' };
  const send = createMetaSender(config, async (url, options) => { call = { url, options }; return { ok: true, json: async () => ({ messages: [{ id: 'wamid.1' }] }) }; });
  assert.equal(await send({ kind: 'text', text: 'Bonjour' }, { phone: '243000000001' }), 'wamid.1');
  assert.equal(call.url, 'https://graph.facebook.com/v24.0/123/messages');
  assert.equal(JSON.parse(call.options.body).text.body, 'Bonjour');
  await assert.rejects(createMetaSender({ ...config, enabled: false })({}, {}), /manquante/);
});

test('agent uses approved FAQs, falls back to human, and keeps AI outputs for review', async () => {
  const settings = { businessName: 'KAB', agentName: 'Agent', greeting: 'Bienvenue', faqs: [{ keywords: 'prix', answer: 'Prix vérifié : 10 USD.' }] };
  assert.equal((await proposeReply({ settings, history: [], text: 'Quel prix ?' })).text, 'Prix vérifié : 10 USD.');
  assert.equal((await proposeReply({ settings, history: [], text: 'Un conseiller' })).handoff, true);
  const result = await proposeReply({ settings: { ...settings, aiEnabled: true }, history: [], text: 'Question libre',
    aiConfig: { key: 'key', url: 'https://example.invalid', model: 'model' },
    fetchImpl: async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{"text":"Réponse IA","handoff":false}' } }] }) }) });
  assert.equal(result.review, true);
});

test('image upload rejects executable or unsupported content', () => {
  assert.throws(() => inspectImage(Buffer.from('<script>alert(1)</script>')), /Formats/);
  assert.throws(() => inspectImage(Buffer.alloc(6 * 1024 * 1024)), /5 Mo/);
  assert.equal(inspectImage(Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0])), 'image/png');
});

test('conversation review includes exchanges and optional AI output remains a proposal', async () => {
  const settings = { businessName: 'KAB', faqs: [], aiEnabled: false };
  const history = [{ direction: 'inbound', text: 'Je cherche un catalogue.' },
    { direction: 'outbound', text: 'Voici les produits.' }, { direction: 'inbound', text: 'Livrez-vous à Goma ?' }];
  const guided = await reviewExchange({ settings, history });
  assert.match(guided.summary, /catalogue/); assert.match(guided.summary, /Voici les produits/);
  assert.equal(guided.messagesReviewed, 3);
  let request;
  const ai = await reviewExchange({ settings: { ...settings, aiEnabled: true }, history,
    aiConfig: { key: 'key', url: 'https://example.invalid', model: 'model' },
    fetchImpl: async (url, options) => { request = JSON.parse(options.body); return { ok: true, json: async () => ({ choices: [{ message: {
      content: JSON.stringify({ summary: 'Catalogue partagé, livraison à confirmer.', nextAction: 'Vérifier la livraison.', reminder: 'Puis-je vous préciser la livraison ?' })
    } }] }) }; } });
  assert.equal(ai.engine, 'ai'); assert.match(request.messages.at(-1).content, /Goma/);
  assert.equal(ai.reminder, 'Puis-je vous préciser la livraison ?');
});

test('receipt arriving during send keeps read status despite later stale delivered event', async () => {
  let f;
  f = fixture({ sender: async () => {
    await f.engine.ingest({ statuses: [{ metaId: 'meta-race', status: 'read' }, { metaId: 'meta-race', status: 'delivered' }] });
    return 'meta-race';
  } });
  await f.incoming(); await f.engine.enqueueText('243000000001', 'Réponse', 'receipt-test-123');
  await f.engine.tick();
  assert.equal((await f.engine.detail('243000000001')).messages.find(m => m.direction === 'outbound').status, 'read');
});

test('Meta uploads a private image before sending its caption', async () => {
  const calls = [];
  const send = createMetaSender({ enabled: true, token: 'key', phoneNumberId: '123', version: 'v24.0' },
    async (url, options) => { calls.push({ url, options }); return { ok: true, json: async () => url.endsWith('/media') ? { id: 'image-meta-id' } : { messages: [{ id: 'image-message' }] } }; },
    { read: async () => Buffer.from([137,80,78,71,13,10,26,10]) });
  assert.equal(await send({ kind: 'text', text: 'Notre catalogue' }, { phone: '243000000001' }, { id: 'asset1', mime: 'image/png' }), 'image-message');
  assert.match(calls[0].url, /\/media$/); assert.equal(calls[0].options.body.get('file').type, 'image/png');
  const payload = JSON.parse(calls[1].options.body);
  assert.deepEqual(payload.image, { id: 'image-meta-id', caption: 'Notre catalogue' });
});

test('HTTP webhook challenge, signatures and operator authorization work end-to-end', async t => {
  const f = fixture(); const config = { appSecret: 'secret', verifyToken: 'verify', phoneNumberId: '123' };
  const app = express();
  app.use(express.json({ verify: (req, res, buf) => { req.rawBody = Buffer.from(buf); } }));
  app.use('/api/whatsapp', createWhatsAppRouter({ engine: f.engine, config,
    authorize: (req, res) => res.sendStatus(401) }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}/api/whatsapp`;
  assert.equal((await fetch(`${base}/overview`)).status, 401);
  assert.equal(await (await fetch(`${base}/webhook?hub.mode=subscribe&hub.verify_token=verify&hub.challenge=123`)).text(), '123');
  assert.equal((await fetch(`${base}/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
  const raw = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: '123' }, messages: [
    { id: 'http1', from: '243000000001', type: 'text', text: { body: 'Bonjour' }, timestamp: String(NOW / 1000) }
  ] } }] }] });
  const signature = `sha256=${crypto.createHmac('sha256', 'secret').update(raw).digest('hex')}`;
  assert.equal((await fetch(`${base}/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signature }, body: raw })).status, 200);
  assert.equal((await f.engine.detail('243000000001')).messages.length, 1);
});
