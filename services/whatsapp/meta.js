import { fault } from './policy.js';

export function metaConfig(env = process.env) {
  return { token: env.WHATSAPP_ACCESS_TOKEN || '', phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || '',
    appSecret: env.WHATSAPP_APP_SECRET || '', verifyToken: env.WHATSAPP_VERIFY_TOKEN || '',
    version: env.WHATSAPP_GRAPH_VERSION || '', enabled: env.WHATSAPP_SEND_ENABLED === 'true',
    ai: { key: env.WHATSAPP_AI_API_KEY || '', url: env.WHATSAPP_AI_URL || '', model: env.WHATSAPP_AI_MODEL || '' } };
}

export function createMetaSender(config, fetchImpl = fetch, media) {
  return async (job, conversation, asset) => {
    if (!config.enabled || !config.token || !/^\d+$/.test(config.phoneNumberId) || !/^v\d+\.\d+$/.test(config.version)) {
      throw fault('Connexion Meta ou autorisation d’envoi manquante.', 503);
    }
    const payload = { messaging_product: 'whatsapp', recipient_type: 'individual', to: conversation.phone };
    if (job.kind === 'template') {
      payload.type = 'template'; payload.template = { name: job.template.name, language: { code: job.template.language } };
      if (job.template.parameters?.length) payload.template.components = [{ type: 'body',
        parameters: job.template.parameters.map(text => ({ type: 'text', text })) }];
    } else if (asset && media) {
      const form = new FormData();
      form.set('messaging_product', 'whatsapp');
      form.set('file', new Blob([await media.read(asset.id)], { type: asset.mime }), asset.id);
      let upload;
      try {
        const response = await fetchImpl(`https://graph.facebook.com/${config.version}/${config.phoneNumberId}/media`, {
          method: 'POST', headers: { Authorization: `Bearer ${config.token}` }, body: form, signal: AbortSignal.timeout(20_000)
        });
        upload = await response.json();
        if (!response.ok || !upload.id) throw new Error('Upload failed');
      } catch { throw fault('Le chargement de l’image vers Meta a échoué. Aucun message envoyé.', 502); }
      payload.type = 'image'; payload.image = { id: upload.id, caption: job.text };
    } else { payload.type = 'text'; payload.text = { preview_url: false, body: job.text }; }
    let response;
    try {
      response = await fetchImpl(`https://graph.facebook.com/${config.version}/${config.phoneNumberId}/messages`, {
        method: 'POST', headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(20_000)
      });
    } catch { throw Object.assign(fault('Résultat d’envoi incertain. Vérifiez avant de renvoyer.', 502), { uncertain: true }); }
    let body;
    try { body = await response.json(); } catch { throw Object.assign(fault('Réponse Meta illisible : vérification requise.', 502), { uncertain: true }); }
    if (!response.ok) throw fault(`Envoi refusé par Meta (code ${body.error?.code || response.status}).`, 502);
    if (!body.messages?.[0]?.id) throw Object.assign(fault('Confirmation Meta absente.', 502), { uncertain: true });
    return body.messages[0].id;
  };
}
