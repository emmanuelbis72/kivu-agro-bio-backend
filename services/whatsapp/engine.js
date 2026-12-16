import crypto from 'node:crypto';
import { defaultSettings, fault, isOptOut, serviceWindowOpen, validateSettings } from './policy.js';
import { proposeReply, reviewExchange } from './agent.js';

const iso = now => new Date(now).toISOString();
const uuid = () => crypto.randomUUID();

export class WhatsAppEngine {
  constructor({ store, sender, config = {}, demo = false, clock = Date.now, agent = proposeReply, media }) {
    Object.assign(this, { store, sender, config, demo, clock, agent, media });
    this.busy = false;
  }
  async settings(tx) { return await tx.get('settings', 'main') || { ...defaultSettings }; }
  async audit(tx, action, actor, target) {
    const id = uuid();
    await tx.put('audit', id, { id, action, actor: actor || 'system', target, createdAt: iso(this.clock()) });
  }
  async updateSettings(input, actor) {
    return this.store.transaction(async tx => {
      const result = validateSettings(input, await this.settings(tx));
      if (result.aiEnabled && !this.demo && !(this.config.ai?.key && this.config.ai?.url && this.config.ai?.model)) {
        throw fault('Configurez le fournisseur IA sur le serveur avant de l’activer.');
      }
      await tx.put('settings', 'main', result);
      await this.audit(tx, 'settings_updated', actor, 'main');
      return result;
    });
  }
  async ingest({ messages = [], statuses = [] }) {
    return this.store.transaction(async tx => {
      const settings = await this.settings(tx);
      let accepted = 0;
      for (const incoming of messages) {
        if (await tx.get('message', incoming.id)) continue;
        const id = incoming.from;
        let conversation = await tx.get('conversation', id) || {
          id, phone: id, name: incoming.name, source: 'direct', status: 'new', mode: 'agent',
          consent: false, consentNote: '', optedOut: false, revision: 0, createdAt: iso(this.clock())
        };
        const isLatest = !conversation.lastInboundAt || incoming.createdAt >= conversation.lastInboundAt;
        if (isLatest) {
          conversation.lastInboundAt = incoming.createdAt;
          conversation.lastInboundId = incoming.id;
          conversation.preview = incoming.text;
          conversation.name = incoming.name;
        }
        if (incoming.referral) {
          conversation.referral = incoming.referral;
          if (incoming.referral.sourceType === 'ad') conversation.source = 'facebook_ads';
        }
        // An inbound conversation is not permission for future marketing campaigns.
        if (isOptOut(incoming.text)) {
          conversation.optedOut = true; conversation.consent = false; conversation.mode = 'human';
          conversation.status = 'opted_out';
          conversation.revision = (conversation.revision || 0) + 1;
        }
        await tx.put('conversation', id, conversation);
        await tx.put('message', incoming.id, { ...incoming, conversationId: id, direction: 'inbound', status: 'received' });
        if (isLatest && !conversation.optedOut && conversation.mode === 'agent' && settings.mode !== 'off') {
          const jobId = `agent:${incoming.id}`;
          await tx.put('job', jobId, { id: jobId, conversationId: id, kind: 'agent', status: 'pending',
            inboundId: incoming.id, text: incoming.text, dueAt: iso(this.clock()), createdAt: iso(this.clock()) });
        }
        accepted++;
      }
      for (const status of statuses) {
        const rank = { queued: 0, sent: 1, delivered: 2, read: 3 };
        const previous = await tx.get('receipt', status.metaId);
        if (!previous || rank[status.status] > (rank[previous.status] ?? -1) ||
            (status.status === 'failed' && !['read', 'delivered'].includes(previous.status))) {
          await tx.put('receipt', status.metaId, status);
        }
        const records = await tx.list('message', { metaId: status.metaId }, 1);
        const message = records[0];
        if (!message) continue;
        if ((status.status === 'failed' && !['read', 'delivered'].includes(message.status)) ||
            (rank[status.status] > (rank[message.status] ?? -1))) {
          message.status = status.status; message.errorCode = status.errorCode;
          await tx.put('message', message.id, message);
        }
      }
      return { accepted };
    });
  }
  async overview() {
    return this.store.transaction(async tx => {
      const conversations = await tx.list('conversation', {}, 1000, 'lastInboundAt');
      const jobs = await tx.list('job', {}, 500);
      return { demo: this.demo, connected: this.demo || !!(this.config.phoneNumberId && this.config.token),
        sendingEnabled: this.demo || this.config.enabled === true,
        aiConfigured: !!(this.config.ai?.key && this.config.ai?.url && this.config.ai?.model),
        settings: await this.settings(tx), conversations,
        assets: await tx.list('asset', {}, 100),
        jobs: jobs.filter(j => j.kind !== 'agent'),
        stats: { conversations: conversations.length, ads: conversations.filter(c => c.source === 'facebook_ads').length,
          human: conversations.filter(c => c.status === 'human').length, drafts: jobs.filter(j => j.status === 'draft').length },
        limits: { conversationsListed: 1000, jobsListed: 500 } };
    });
  }
  async detail(id) {
    return this.store.transaction(async tx => {
      const conversation = await tx.get('conversation', id);
      if (!conversation) throw fault('Conversation introuvable.', 404);
      return { conversation, messages: (await tx.list('message', { conversationId: id }, 200)).reverse(),
        drafts: await tx.list('job', { conversationId: id, status: 'draft' }, 20) };
    });
  }
  async updateConversation(id, input, actor) {
    return this.store.transaction(async tx => {
      const c = await tx.get('conversation', id);
      if (!c) throw fault('Conversation introuvable.', 404);
      c.revision = (c.revision || 0) + 1;
      if (input.mode !== undefined) {
        if (!['human', 'agent'].includes(input.mode) || (c.optedOut && input.mode === 'agent')) throw fault('Mode invalide ou contact désabonné.');
        c.mode = input.mode; c.status = input.mode === 'human' ? 'human' : 'open';
      }
      if (input.consent !== undefined) {
        if (typeof input.consent !== 'boolean') throw fault('Consentement invalide.');
        if (input.consent && (typeof input.consentNote !== 'string' || !input.consentNote.trim() || input.consentNote.length > 500)) {
          throw fault('Indiquez la preuve du consentement marketing (date et source).');
        }
        c.consent = input.consent;
        c.consentNote = input.consent ? input.consentNote.trim() : '';
        c.consentAt = iso(this.clock());
        if (input.consent) { c.optedOut = false; c.status = 'human'; c.mode = 'human'; }
      }
      await tx.put('conversation', id, c);
      await this.audit(tx, 'conversation_updated', actor, id);
      return c;
    });
  }
  async enqueueText(id, text, requestId, actor, imageId) {
    if (typeof text !== 'string' || !text.trim() || text.length > 4096) throw fault('Message obligatoire, maximum 4 096 caractères.');
    if (typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(requestId)) throw fault('Identifiant d’envoi invalide.');
    return this.store.transaction(async tx => {
      const jobId = `manual:${id}:${requestId}`;
      const existing = await tx.get('job', jobId);
      if (existing) return existing;
      if (imageId && !await tx.get('asset', imageId)) throw fault('Image introuvable.');
      if (imageId && text.length > 1024) throw fault('La légende d’une image est limitée à 1 024 caractères.');
      const c = await tx.get('conversation', id);
      if (!c) throw fault('Conversation introuvable.', 404);
      if (c.optedOut) throw fault('Contact désabonné.');
      if (!serviceWindowOpen(c, this.clock())) throw fault('Fenêtre de réponse de 24 h fermée. Utilisez un modèle Meta approuvé.');
      c.mode = 'human'; c.status = 'human';
      c.revision = (c.revision || 0) + 1;
      await tx.put('conversation', id, c);
      const job = { id: jobId, conversationId: id, kind: 'text', imageId: imageId || null, text: text.trim(), status: 'pending',
        createdAt: iso(this.clock()), dueAt: iso(this.clock()) };
      await tx.put('job', jobId, job);
      await this.audit(tx, 'manual_message_queued', actor, jobId);
      return job;
    });
  }
  async approveDraft(id, text, actor, imageId, dueAt) {
    return this.store.transaction(async tx => {
      const job = await tx.get('job', id);
      if (!job) throw fault('Proposition introuvable.', 404);
      if (job.status !== 'draft') return job;
      if (typeof text !== 'string' || !text.trim() || text.length > 4096) throw fault('Message invalide.');
      if (imageId && !await tx.get('asset', imageId)) throw fault('Image introuvable.');
      if (imageId && text.length > 1024) throw fault('Légende limitée à 1 024 caractères.');
      const c = await tx.get('conversation', job.conversationId);
      if (!c || c.optedOut || !serviceWindowOpen(c, this.clock()) || c.lastInboundId !== job.inboundId) {
        throw fault('Cette proposition est périmée. Répondez au dernier message du client.');
      }
      const due = dueAt ? Date.parse(dueAt) : this.clock();
      if (!Number.isFinite(due) || due < this.clock() - 60_000 || due >= Date.parse(c.lastInboundAt) + 86400_000) {
        throw fault('Programmez la réponse avant la fermeture de la fenêtre de 24 h ; sinon utilisez un modèle Meta.');
      }
      job.text = text.trim(); job.imageId = imageId || null; job.status = 'pending'; job.review = false; job.approved = true;
      job.dueAt = iso(due);
      await tx.put('job', id, job);
      await this.audit(tx, 'draft_approved', actor, id);
      return job;
    });
  }
  async scheduleCampaign(input, actor) {
    const { conversationIds, template, requestId } = input;
    const due = Date.parse(input.dueAt);
    if (!Array.isArray(conversationIds) || !conversationIds.length || conversationIds.length > 500 ||
        !conversationIds.every(id => typeof id === 'string')) throw fault('Sélectionnez de 1 à 500 contacts.');
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(requestId || '')) throw fault('Identifiant de campagne invalide.');
    const instant = input.type === 'text';
    if (instant && (typeof input.text !== 'string' || !input.text.trim() || input.text.length > (input.imageId ? 1024 : 4096))) throw fault('Texte groupé invalide.');
    if (!instant && (!template || !/^[a-z0-9_]{1,100}$/.test(template.name || '') || !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(template.language || '') ||
        !Array.isArray(template.parameters) || template.parameters.length > 20 ||
        !template.parameters.every(p => typeof p === 'string' && p.length <= 1000))) throw fault('Modèle Meta ou paramètres invalides.');
    if (!Number.isFinite(due) || due < this.clock() - 60_000 || due > this.clock() + 90 * 86400_000) throw fault('Date de programmation invalide.');
    if (!instant && input.approvedTemplate !== true) throw fault('Confirmez que le modèle est approuvé dans votre compte Meta.');
    return this.store.transaction(async tx => {
      if (input.imageId && !await tx.get('asset', input.imageId)) throw fault('Image introuvable.');
      const jobs = [];
      for (const id of new Set(conversationIds)) {
        const c = await tx.get('conversation', id);
        if (!c || !c.consent || c.optedOut) throw fault('Chaque destinataire doit avoir un consentement marketing enregistré.');
        if (instant && (!serviceWindowOpen(c, this.clock()) || due >= Date.parse(c.lastInboundAt) + 86400_000)) throw fault('Un destinataire a une fenêtre de 24 h fermée. Utilisez un modèle Meta approuvé.');
        const jobId = `campaign:${requestId}:${id}`;
        const job = await tx.get('job', jobId) || { id: jobId, conversationId: id, kind: instant ? 'text' : 'template',
          template: instant ? null : template, text: instant ? input.text.trim() : null,
          imageId: instant ? input.imageId || null : null, requireConsent: true,
          status: 'pending', dueAt: iso(due), createdAt: iso(this.clock()) };
        await tx.put('job', jobId, job); jobs.push(job);
      }
      await this.audit(tx, 'campaign_scheduled', actor, requestId);
      return { jobs };
    });
  }
  async cancelJob(id, actor) {
    return this.store.transaction(async tx => {
      const job = await tx.get('job', id);
      if (!job || !['pending', 'draft'].includes(job.status)) throw fault('Cet envoi ne peut plus être annulé.');
      job.status = 'cancelled';
      await tx.put('job', id, job); await this.audit(tx, 'job_cancelled', actor, id);
      return job;
    });
  }
  async reviewConversation(id, actor) {
    const snapshot = await this.store.transaction(async tx => {
      const c = await tx.get('conversation', id);
      if (!c) throw fault('Conversation introuvable.', 404);
      const history = (await tx.list('message', { conversationId: id }, 20)).reverse();
      return { conversation: c, history, settings: await this.settings(tx) };
    });
    const result = await reviewExchange({ ...snapshot, aiConfig: this.config.ai });
    return this.store.transaction(async tx => {
      const c = await tx.get('conversation', id);
      if (!c || c.lastInboundId !== snapshot.conversation.lastInboundId ||
          (c.revision || 0) !== (snapshot.conversation.revision || 0)) {
        throw fault('L’échange a changé pendant la revue. Relancez la revue sur les derniers messages.', 409);
      }
      const canReply = !c.optedOut && serviceWindowOpen(c, this.clock());
      c.review = { summary: result.summary,
        origin: c.source === 'facebook_ads' ? 'Prospect Facebook Ads' : 'Contact direct',
        nextAction: c.optedOut ? 'Respecter le désabonnement.' : canReply ? result.nextAction : 'Utiliser un modèle Meta approuvé pour une relance, avec consentement.',
        reviewedAt: iso(this.clock()), engine: result.engine, messagesReviewed: result.messagesReviewed };
      await tx.put('conversation', id, c);
      const jobId = `reminder:${c.lastInboundId}`;
      if (canReply && c.lastInboundId && !await tx.get('job', jobId)) await tx.put('job', jobId, {
        id: jobId, conversationId: id, inboundId: c.lastInboundId, kind: 'reminder', status: 'draft',
        text: result.reminder,
        review: true, reason: 'reminder', dueAt: iso(this.clock()), createdAt: iso(this.clock())
      });
      await this.audit(tx, 'conversation_reviewed', actor, id);
      return c.review;
    });
  }
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try { await this.processAgent(); await this.processSend(); }
    finally { this.busy = false; }
  }
  async processAgent() {
    const task = await this.store.transaction(async tx => {
      const jobs = await tx.list('job', { kind: 'agent', status: 'pending' }, 1, 'dueAt', 'asc');
      if (!jobs.length) return null;
      const job = jobs[0], c = await tx.get('conversation', job.conversationId), settings = await this.settings(tx);
      if (!c || c.optedOut || c.mode !== 'agent' || settings.mode === 'off' || c.lastInboundId !== job.inboundId) {
        job.status = 'cancelled'; await tx.put('job', job.id, job); return null;
      }
      job.status = 'processing'; job.claimedAt = iso(this.clock()); await tx.put('job', job.id, job);
      return { job, conversation: c, settings, history: (await tx.list('message', { conversationId: c.id }, 12)).reverse() };
    });
    if (!task) return;
    let result;
    try { result = await this.agent({ ...task, text: task.job.text, aiConfig: this.config.ai }); }
    catch { result = { text: 'Notre équipe va reprendre votre demande.', handoff: true, engine: 'guided', review: true }; }
    await this.store.transaction(async tx => {
      const { job } = task, c = await tx.get('conversation', job.conversationId), settings = await this.settings(tx);
      job.status = 'done'; await tx.put('job', job.id, job);
      if (!c || c.optedOut || c.mode !== 'agent' || c.lastInboundId !== job.inboundId ||
          (c.revision || 0) !== (task.conversation.revision || 0) || settings.mode === 'off') return;
      if (result.handoff) { c.status = 'human'; c.mode = 'human'; }
      else c.status = 'open';
      await tx.put('conversation', c.id, c);
      const id = `reply:${job.inboundId}`;
      await tx.put('job', id, { id, conversationId: c.id, inboundId: job.inboundId, kind: 'auto',
        text: result.text, engine: result.engine, reason: result.reason || '', handoff: !!result.handoff,
        review: true, revision: c.revision || 0, status: 'draft',
        dueAt: iso(this.clock()), createdAt: iso(this.clock()) });
    });
  }
  async processSend() {
    if (!this.demo && !this.config.enabled) return;
    const task = await this.store.transaction(async tx => {
      const settings = await this.settings(tx);
      const jobs = await tx.list('job', { status: 'pending' }, 200, 'dueAt', 'asc');
      for (const job of jobs) {
        if (job.kind === 'agent' || Date.parse(job.dueAt) > this.clock()) continue;
        const c = await tx.get('conversation', job.conversationId);
        const autoBlocked = ['auto', 'reminder'].includes(job.kind) && !job.approved;
        const expired = ['auto', 'reminder'].includes(job.kind) && c?.lastInboundId !== job.inboundId;
        const invalid = !c || c.optedOut || autoBlocked || expired || (job.requireConsent && !c.consent) ||
          (job.kind === 'template' ? !c.consent : !serviceWindowOpen(c, this.clock()));
        if (invalid) {
          job.status = 'cancelled'; job.error = 'Consentement, mode ou fenêtre de réponse modifié.';
          await tx.put('job', job.id, job); continue;
        }
        const day = iso(this.clock()).slice(0, 10);
        const usage = await tx.get('usage', day) || { id: day, reserved: 0 };
        if (usage.reserved >= settings.dailyLimit) return null;
        usage.reserved++;
        await tx.put('usage', day, usage);
        job.status = 'sending'; job.claimedAt = iso(this.clock());
        await tx.put('job', job.id, job);
        const asset = job.imageId ? await tx.get('asset', job.imageId) : null;
        if (job.imageId && !asset) { job.status = 'failed'; job.error = 'Image introuvable.'; await tx.put('job', job.id, job); continue; }
        return { job, conversation: c, asset };
      }
      return null;
    });
    if (!task) return;
    let metaId, error;
    try { metaId = await this.sender(task.job, task.conversation, task.asset); } catch (e) { error = e; }
    await this.store.transaction(async tx => {
      const job = await tx.get('job', task.job.id);
      if (error) {
        job.status = error.uncertain ? 'uncertain' : 'failed'; job.error = error.message;
      } else {
        job.status = 'sent'; job.metaId = metaId;
        const id = `out:${job.id}`;
        await tx.put('message', id, { id, conversationId: job.conversationId, direction: 'outbound',
          text: job.text || `[Modèle ${job.template.name}] ${job.template.parameters.join(' · ')}`,
          status: (await tx.get('receipt', metaId))?.status || 'sent', metaId, imageId: job.imageId || null,
          simulated: this.demo, createdAt: iso(this.clock()) });
      }
      await tx.put('job', job.id, job);
    });
  }
  async recover() {
    return this.store.transaction(async tx => {
      for (const status of ['sending', 'processing']) for (const job of await tx.list('job', { status }, 1000)) {
        if (Date.parse(job.claimedAt) > this.clock() - 120_000) continue;
        job.status = status === 'sending' ? 'uncertain' : 'pending';
        job.error = status === 'sending' ? 'Interruption pendant l’envoi : vérification manuelle requise.' : '';
        await tx.put('job', job.id, job);
      }
    });
  }
}
