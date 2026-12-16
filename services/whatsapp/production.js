import { pool } from '../../config/db.js';
import { requireRoles, ROLE_GROUPS } from '../../middlewares/auth.middleware.js';
import { PostgresWhatsAppStore } from './store.js';
import { WhatsAppEngine } from './engine.js';
import { createMetaSender, metaConfig } from './meta.js';
import { createWhatsAppRouter } from './router.js';
import { WhatsAppMedia } from './media.js';

export const whatsappConfig = metaConfig();
const media = new WhatsAppMedia(process.env.WHATSAPP_MEDIA_DIR || '.whatsapp-media');
export const whatsappEngine = new WhatsAppEngine({ store: new PostgresWhatsAppStore(pool),
  config: whatsappConfig, media, sender: createMetaSender(whatsappConfig, fetch, media) });
export const whatsappRoutes = createWhatsAppRouter({ engine: whatsappEngine, config: whatsappConfig,
  authorize: requireRoles(...ROLE_GROUPS.commercial) });

export function startWhatsAppWorker() {
  if (!whatsappConfig.phoneNumberId) return null;
  let cycles = 0;
  const timer = setInterval(async () => {
    try {
      if (cycles++ % 30 === 0) await whatsappEngine.recover();
      await whatsappEngine.tick();
    } catch { console.error('WhatsApp : traitement indisponible. Vérifiez la migration et la connexion PostgreSQL.'); }
  }, 5000);
  timer.unref();
  return timer;
}
