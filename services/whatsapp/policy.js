import crypto from 'node:crypto';

export function fault(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

export function verifySignature(raw, signature, secret) {
  if (!secret || !Buffer.isBuffer(raw) || !/^sha256=[a-f0-9]{64}$/.test(signature || '')) return false;
  const expected = crypto.createHmac('sha256', secret).update(raw).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'));
}

export function serviceWindowOpen(conversation, now = Date.now()) {
  const received = Date.parse(conversation.lastInboundAt);
  return Number.isFinite(received) && received <= now && now - received < 24 * 60 * 60 * 1000;
}

export function normalizeWebhook(body, phoneNumberId, now = Date.now()) {
  const messages = [], statuses = [];
  for (const entry of body?.entry || []) for (const change of entry.changes || []) {
    const value = change.value;
    if (!value || value.metadata?.phone_number_id !== phoneNumberId) continue;
    for (const item of value.messages || []) {
      if (!item.id || !/^\d{5,20}$/.test(item.from || '')) continue;
      const timestamp = Number(item.timestamp) * 1000;
      // Invalid/future timestamps must never open a customer-service window.
      if (!Number.isFinite(timestamp) || timestamp <= 0 || timestamp > now + 60_000) continue;
      const text = item.text?.body || item.interactive?.button_reply?.title ||
        item.interactive?.list_reply?.title || item.button?.text || `[${item.type || 'média'} reçu]`;
      const referral = item.referral ? {
        sourceId: String(item.referral.source_id || ''),
        sourceType: String(item.referral.source_type || ''),
        headline: String(item.referral.headline || ''),
        sourceUrl: String(item.referral.source_url || ''),
        ctwaClid: String(item.referral.ctwa_clid || '')
      } : null;
      messages.push({ id: item.id, from: item.from, text: String(text).slice(0, 4096),
        type: item.type, createdAt: new Date(Math.min(timestamp, now)).toISOString(), referral,
        name: value.contacts?.find(c => c.wa_id === item.from)?.profile?.name || item.from });
    }
    for (const item of value.statuses || []) if (item.id && ['sent', 'delivered', 'read', 'failed'].includes(item.status)) {
      statuses.push({ metaId: item.id, status: item.status, timestamp: Number(item.timestamp) || 0,
        errorCode: item.errors?.[0]?.code || null });
    }
  }
  return { messages, statuses };
}

export const isOptOut = text => /^(stop|arret|arrêt|unsubscribe|désabonner|desabonner)\b/i.test(String(text).trim());
export const isHumanRequest = text => /\b(humain|conseiller|personne|responsable|réclamation|reclamation)\b/i.test(text);

export const defaultSettings = {
  businessName: 'KIVU AGRO BIO', businessPhone: '+243816307451', agentName: 'KAB Assistant', mode: 'draft',
  greeting: 'Bonjour et bienvenue chez KIVU AGRO BIO ! Quel produit vous intéresse ?',
  delivery: '', hours: '', dailyLimit: 100, aiEnabled: false, faqs: []
};

export function validateSettings(input, current = defaultSettings) {
  const out = { ...current };
  for (const key of ['businessName', 'businessPhone', 'agentName', 'greeting', 'delivery', 'hours']) {
    if (input[key] !== undefined) {
      if (typeof input[key] !== 'string' || input[key].length > 2000) throw fault(`Valeur invalide : ${key}.`);
      out[key] = input[key].trim();
    }
  }
  if (!out.businessName || !out.agentName || !out.greeting) throw fault('Nom et message d’accueil obligatoires.');
  if (input.mode !== undefined) {
    if (!['off', 'draft'].includes(input.mode)) throw fault('Chaque réponse de l’agent doit être validée avant envoi.');
    out.mode = input.mode;
  }
  if (input.aiEnabled !== undefined) {
    if (typeof input.aiEnabled !== 'boolean') throw fault('Option IA invalide.');
    out.aiEnabled = input.aiEnabled;
  }
  if (input.dailyLimit !== undefined) {
    const n = Number(input.dailyLimit);
    if (!Number.isInteger(n) || n < 1 || n > 1000) throw fault('Limite quotidienne : de 1 à 1 000.');
    out.dailyLimit = n;
  }
  if (input.faqs !== undefined) {
    if (!Array.isArray(input.faqs) || input.faqs.length > 50) throw fault('50 réponses maximum.');
    out.faqs = input.faqs.map(f => {
      if (typeof f.keywords !== 'string' || !f.keywords.trim() || f.keywords.length > 200 ||
          typeof f.answer !== 'string' || !f.answer.trim() || f.answer.length > 2000) throw fault('Réponse ou mots-clés invalides.');
      return { keywords: f.keywords.trim(), answer: f.answer.trim() };
    });
  }
  return out;
}
