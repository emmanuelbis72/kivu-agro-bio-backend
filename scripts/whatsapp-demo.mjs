import express from 'express';
import crypto from 'node:crypto';
import helmet from 'helmet';
import { fileURLToPath } from 'node:url';
import { MemoryWhatsAppStore } from '../services/whatsapp/store.js';
import { WhatsAppEngine } from '../services/whatsapp/engine.js';
import { createWhatsAppRouter } from '../services/whatsapp/router.js';
import { WhatsAppMedia } from '../services/whatsapp/media.js';

const store = new MemoryWhatsAppStore();
const engine = new WhatsAppEngine({ store, demo: true, media: new WhatsAppMedia('.whatsapp-media/demo'), sender: async () => `demo-${crypto.randomUUID()}` });
await engine.updateSettings({
  delivery: 'Notre équipe peut confirmer les options de livraison dans votre ville. Dans quelle ville souhaitez-vous recevoir votre commande ?',
  hours: 'Un conseiller vous confirmera les horaires du point de vente souhaité.',
  faqs: [{ keywords: 'catalogue, produits', answer: 'Nous proposons des produits naturels, des huiles végétales et des soins cosmétiques. Quel type de produit recherchez-vous ?' }]
}, 'demo');
const now = Date.now();
for (const [i, name, text, ads, age] of [
  [1, 'Prospect démo · Amina', 'Bonjour, puis-je voir votre catalogue ?', true, 5],
  [2, 'Prospect démo · Patrick', 'Livrez-vous à Lubumbashi ?', true, 17],
  [3, 'Prospect démo · Chantal', 'Je souhaite parler à un conseiller.', false, 1600]
]) {
  await engine.ingest({ messages: [{ id: `seed-${i}`, from: `24300000000${i}`, name, text, type: 'text',
    createdAt: new Date(now - age * 60_000).toISOString(),
    referral: ads ? { sourceType: 'ad', sourceId: `DEMO-${i}`, headline: 'Découvrez nos produits naturels', sourceUrl: '', ctwaClid: `demo-click-${i}` } : null }] });
  await engine.tick();
}
const app = express();
app.use(helmet({ contentSecurityPolicy: { directives: { imgSrc: ["'self'", "data:", "blob:"] } } }));
app.use(express.json({ limit: '1mb', verify: (req, res, buf) => { req.rawBody = Buffer.from(buf); } }));
app.get('/api/whatsapp/session', (req, res) => res.json({ demo: true }));
app.use('/api/whatsapp', createWhatsAppRouter({ engine, config: {}, demo: true,
  authorize: (req, res, next) => { req.user = { id: 'demo' }; next(); } }));
app.use('/whatsapp', express.static(fileURLToPath(new URL('../public/whatsapp/', import.meta.url))));
app.get('/', (req, res) => res.redirect('/whatsapp/'));
app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ success: false, message: error.message }));
// This process has no Meta sender or real credentials. Simulation cannot send WhatsApp messages.
setInterval(() => engine.tick().catch(() => {}), 2000).unref();
const port = Number(process.env.WHATSAPP_DEMO_PORT || 5178);
app.listen(port, '127.0.0.1', () => console.log(`WhatsApp démo : http://127.0.0.1:${port}/whatsapp/`));
