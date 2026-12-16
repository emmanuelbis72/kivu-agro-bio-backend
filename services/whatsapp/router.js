import express from 'express';
import crypto from 'node:crypto';
import { normalizeWebhook, verifySignature } from './policy.js';

export function createWhatsAppRouter({ engine, config, authorize, demo = false }) {
  const router = express.Router();
  const route = fn => async (req, res, next) => {
    try { res.json({ success: true, data: await fn(req) }); } catch (error) { next(error); }
  };
  router.get('/webhook', (req, res) => {
    if (config.verifyToken && req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === config.verifyToken &&
        typeof req.query['hub.challenge'] === 'string') return res.type('text/plain').send(req.query['hub.challenge']);
    res.sendStatus(403);
  });
  router.post('/webhook', async (req, res, next) => {
    if (!verifySignature(req.rawBody, req.get('x-hub-signature-256'), config.appSecret)) return res.sendStatus(401);
    try {
      if (!config.phoneNumberId) return res.sendStatus(503);
      await engine.ingest(normalizeWebhook(req.body, config.phoneNumberId, engine.clock()));
      res.sendStatus(200); // Durable ingestion completes before acknowledgement; sends happen in the worker.
    } catch (error) { next(error); }
  });
  router.use(authorize);
  router.post('/assets', express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }), route(async req => {
    const asset = await engine.media.save(req.body, req.query.name);
    await engine.store.transaction(async tx => { await tx.put('asset', asset.id, asset); await engine.audit(tx, 'image_uploaded', req.user?.id, asset.id); });
    return asset;
  }));
  router.get('/assets/:id', async (req, res, next) => {
    try {
      const asset = await engine.store.transaction(tx => tx.get('asset', req.params.id));
      if (!asset) return res.sendStatus(404);
      res.set('Cache-Control', 'private, no-store').type(asset.mime).send(await engine.media.read(asset.id));
    } catch (error) { next(error); }
  });
  router.get('/overview', route(() => engine.overview()));
  router.get('/conversations/:id', route(req => engine.detail(req.params.id)));
  router.patch('/conversations/:id', route(req => engine.updateConversation(req.params.id, req.body, req.user?.id)));
  router.post('/conversations/:id/messages', route(req => engine.enqueueText(req.params.id, req.body.text, req.body.requestId, req.user?.id, req.body.imageId)));
  router.post('/conversations/:id/review', route(req => engine.reviewConversation(req.params.id, req.user?.id)));
  router.put('/settings', route(req => engine.updateSettings(req.body, req.user?.id)));
  router.post('/drafts/:id/approve', route(req => engine.approveDraft(req.params.id, req.body.text, req.user?.id, req.body.imageId, req.body.dueAt)));
  router.post('/campaigns', route(req => engine.scheduleCampaign(req.body, req.user?.id)));
  router.post('/jobs/:id/cancel', route(req => engine.cancelJob(req.params.id, req.user?.id)));
  if (demo) router.post('/simulate', route(async req => {
    if (typeof req.body.text !== 'string' || !req.body.text.trim() || req.body.text.length > 4096) {
      throw Object.assign(new Error('Message de démonstration invalide.'), { statusCode: 400 });
    }
    const from = ['243000000001', '243000000002', '243000000003'].includes(req.body.from) ? req.body.from : '243000000001';
    await engine.ingest({ messages: [{ id: `demo-${crypto.randomUUID()}`, from, name: 'Prospect démo',
      text: req.body.text, type: 'text', createdAt: new Date(engine.clock()).toISOString(),
      referral: { sourceType: 'ad', sourceId: 'DEMO-ADS', headline: 'Campagne de démonstration', sourceUrl: '', ctwaClid: '' } }] });
    await engine.tick(); return engine.detail(from);
  }));
  return router;
}
