import { whatsappConfig, startWhatsAppWorker } from '../services/whatsapp/production.js';
import { pool } from '../config/db.js';

if (!whatsappConfig.phoneNumberId) throw new Error('WHATSAPP_PHONE_NUMBER_ID doit être configuré.');
await pool.query('SELECT id FROM whatsapp_records LIMIT 1');
const worker = startWhatsAppWorker();
worker.ref();
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => {
  clearInterval(worker);
  // Allow an in-flight send to settle; interrupted sends remain uncertain, never auto-retried.
  setTimeout(async () => { await pool.end(); process.exit(0); }, 25_000).unref();
});
console.log('Worker WhatsApp démarré.');
