const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const state = { overview: null, selected: null, filter: 'all', detail: null, view: 'inbox', demo: false, loading: false };
let token = sessionStorage.getItem('kab-whatsapp-session') || '';
const imageCache = new Map();
const labels = { draft: 'À valider', pending: 'En file', sent: 'Envoyé', delivered: 'Livré', read: 'Lu', failed: 'Échec',
  uncertain: 'À vérifier', cancelled: 'Annulé', sending: 'En cours', received: 'Reçu' };
const when = date => new Date(date).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const localInput = date => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
let toastTimer;
function toast(message, error = false) {
  $('#toast').textContent = message; $('#toast').className = `toast${error ? ' error' : ''}`;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.add('hidden'), 6500);
}
async function api(path, options = {}) {
  const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers };
  if (options.body && !(options.body instanceof Blob)) { headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(options.body); }
  const response = await fetch(`/api/whatsapp${path}`, { ...options, headers });
  const result = await response.json();
  if (!response.ok || result.success === false) {
    if (response.status === 401 && !state.demo) showLogin();
    throw new Error(result.message || `Erreur ${response.status}`);
  }
  return result.data ?? result;
}
function action(callback) { return async event => { try { await callback(event); } catch (error) { toast(error.message, true); } }; }
function showLogin() { $('#login').classList.remove('hidden'); $('#workspace').classList.add('hidden'); }
function assetOptions() {
  return '<option value="">Sans image</option>' + (state.overview?.assets || []).map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('');
}
async function imageUrl(id) {
  if (imageCache.has(id)) return imageCache.get(id);
  const response = await fetch(`/api/whatsapp/assets/${encodeURIComponent(id)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!response.ok) return '';
  const url = URL.createObjectURL(await response.blob()); imageCache.set(id, url); return url;
}
async function hydrateImages(root) {
  for (const img of root.querySelectorAll('img[data-image]')) {
    const url = await imageUrl(img.dataset.image); if (url && img.isConnected) img.src = url;
  }
}
function changeView(view) {
  state.view = view;
  for (const section of document.querySelectorAll('.view')) section.classList.toggle('hidden', section.id !== `${view}-view`);
  for (const item of document.querySelectorAll('.nav')) item.classList.toggle('active', item.dataset.view === view);
  $('#page-title').textContent = { inbox: 'Conversations', campaigns: 'Envois groupés & rappels', agent: 'Mon agent', connection: 'Connexion WhatsApp' }[view];
  if (view === 'agent') renderSettings();
  if (view === 'campaigns') renderCampaigns();
}
async function refresh({ keepEditor = true } = {}) {
  if (state.loading) return;
  state.loading = true;
  try {
    state.overview = await api('/overview');
    const o = state.overview;
    for (const [id, value] of Object.entries({ 'stat-total': o.stats.conversations, 'stat-ads': o.stats.ads,
      'stat-human': o.stats.human, 'stat-drafts': o.stats.drafts, 'nav-count': o.stats.conversations, 'list-count': o.stats.conversations })) $(`#${id}`).textContent = value;
    $('#connection-badge').textContent = o.demo ? '● Démonstration locale' : o.connected && o.sendingEnabled ? '● Meta configuré · à tester' : '● Envois désactivés';
    $('#demo-banner').classList.toggle('hidden', !o.demo);
    $('#offline-banner').classList.toggle('hidden', o.demo || o.sendingEnabled);
    $('#demo-test').classList.toggle('hidden', !o.demo);
    $('#connection-summary').textContent = `Numéro prévu : ${o.settings.businessPhone || 'À renseigner'}. ${o.demo ? 'La démonstration ne connecte pas votre compte WhatsApp.' : 'Les identifiants Meta et le webhook HTTPS doivent être configurés sur le serveur.'}`;
    renderList();
    if (!state.selected && o.conversations.length) state.selected = o.conversations[0].id;
    const editingChat = ['reply-text'].includes(document.activeElement?.id) || document.activeElement?.closest('.draft-box');
    if (state.selected && !(keepEditor && editingChat)) await loadConversation(state.selected);
    if (state.view === 'campaigns' && !document.activeElement?.closest('#campaign-form')) renderCampaigns();
  } finally { state.loading = false; }
}
function renderList() {
  const query = $('#search').value.toLowerCase();
  const conversations = (state.overview?.conversations || []).filter(c => (state.filter === 'all' ||
    (state.filter === 'ads' && c.source === 'facebook_ads') || (state.filter === 'human' && c.status === 'human')) &&
    `${c.name} ${c.phone} ${c.preview}`.toLowerCase().includes(query));
  $('#conversation-list').innerHTML = conversations.length ? conversations.map(c => `<button class="conversation${c.id === state.selected ? ' selected' : ''}" data-conversation="${esc(c.id)}"><div class="avatar">${esc(c.name.split(' ').filter(Boolean).slice(-2).map(w => w[0]).join(''))}</div><div class="conversation-info"><div class="conversation-title"><b>${esc(c.name)}</b><time>${esc(new Date(c.lastInboundAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }))}</time></div><p class="conversation-preview">${esc(c.preview)}</p><span class="tag">${c.source === 'facebook_ads' ? '↗ Facebook Ads' : 'WhatsApp direct'}</span>${c.status === 'human' ? '<span class="tag human">À reprendre</span>' : c.optedOut ? '<span class="tag human">Désabonné</span>' : ''}</div></button>`).join('') : '<div class="empty"><p>Aucune conversation pour ce filtre.</p></div>';
  for (const button of $('#conversation-list').querySelectorAll('button')) button.onclick = action(() => loadConversation(button.dataset.conversation));
}
async function loadConversation(id) {
  state.selected = id;
  const detail = await api(`/conversations/${encodeURIComponent(id)}`);
  if (state.selected !== id) return;
  state.detail = detail; renderList(); renderChat(detail);
}
function renderChat({ conversation: c, messages, drafts }) {
  $('#chat-empty').classList.add('hidden'); $('#chat-content').classList.remove('hidden');
  $('#chat-name').textContent = c.name; $('#chat-meta').textContent = `+${c.phone}`;
  $('#chat-avatar').textContent = c.name.split(' ').slice(-2).map(w => w[0]).join('');
  $('#handoff').textContent = c.mode === 'agent' ? 'Reprendre la main' : 'Réactiver les propositions';
  $('#handoff').disabled = c.optedOut;
  $('#agent-status').textContent = c.optedOut ? 'Désabonné' : c.mode === 'agent' ? '✧ Agent · validation humaine' : '● Conseiller humain';
  $('#ad-context').classList.toggle('hidden', c.source !== 'facebook_ads');
  $('#ad-context').textContent = `↗ Prospect Facebook Ads · ${c.referral?.headline || 'Publicité WhatsApp'} · Référence ${c.referral?.sourceId || 'non fournie'}`;
  const open = Date.now() - Date.parse(c.lastInboundAt) < 86400_000;
  $('#window-status').textContent = c.optedOut ? 'Aucun envoi : client désabonné' : open ? 'Fenêtre de réponse de 24 h ouverte' : 'Fenêtre fermée · modèle Meta requis';
  $('#send-button').disabled = !open || c.optedOut;
  $('#reply-text').disabled = !open || c.optedOut;
  $('#compose-hint').textContent = open ? state.demo ? 'Envoi simulé uniquement.' : 'Message mis en file après votre validation.' : 'Utilisez les envois groupés avec un modèle approuvé et un consentement enregistré.';
  $('#messages').innerHTML = messages.map(m => `<article class="message ${m.direction}"><div class="bubble">${m.imageId ? `<img class="chat-image" data-image="${esc(m.imageId)}" alt="Image envoyée"><br>` : ''}${esc(m.text)}</div><small>${esc(when(m.createdAt))} · ${esc(labels[m.status] || m.status)}${m.simulated ? ' · Simulation' : ''}</small></article>`).join('');
  $('#messages').scrollTop = $('#messages').scrollHeight;
  const review = c.review ? `<div class="review-box"><b>Revue de l’échange · ${c.review.engine === 'ai' ? 'IA' : 'Synthèse guidée'}</b><p>${esc(c.review.summary)}</p><small>${esc(c.review.nextAction)}</small></div>` : '';
  $('#draft-area').innerHTML = review + drafts.filter(j => j.inboundId === c.lastInboundId).map(j => `<div class="draft-box" data-draft="${esc(j.id)}"><div class="draft-heading"><span>✧ ${j.reason === 'reminder' ? 'Rappel proposé' : 'Réponse proposée'}${j.engine === 'ai' ? ' · IA' : ''}</span><span>À valider</span></div><textarea aria-label="Modifier la proposition">${esc(j.text)}</textarea><div class="form-row"><label>Image<select class="draft-image">${assetOptions()}</select></label>${j.kind === 'reminder' ? '<label>Quand envoyer ?<input class="draft-due" type="datetime-local" aria-label="Date du rappel"></label>' : ''}</div><div class="draft-actions"><button class="secondary discard">Écarter</button><button class="primary approve">Valider et envoyer${state.demo ? ' · démo' : ''}</button></div></div>`).join('');
  for (const box of $('#draft-area').querySelectorAll('.draft-box')) {
    box.querySelector('.approve').onclick = action(async () => {
      const due = box.querySelector('.draft-due')?.value;
      await api(`/drafts/${encodeURIComponent(box.dataset.draft)}/approve`, { method: 'POST', body: {
        text: box.querySelector('textarea').value, imageId: box.querySelector('.draft-image').value || null,
        dueAt: due ? new Date(due).toISOString() : undefined } });
      toast(state.demo ? 'Réponse validée · envoi simulé en file.' : 'Réponse validée et mise en file.'); await refresh({ keepEditor: false });
    });
    box.querySelector('.discard').onclick = action(async () => {
      await api(`/jobs/${encodeURIComponent(box.dataset.draft)}/cancel`, { method: 'POST' }); await refresh({ keepEditor: false });
    });
  }
  const selectedImage = $('#reply-image').value;
  $('#reply-image').innerHTML = assetOptions(); $('#reply-image').value = selectedImage;
  $('#consent-button').textContent = c.consent ? 'Retirer l’accord marketing' : 'Enregistrer l’accord marketing';
  $('#consent-button').dataset.consent = String(c.consent);
  hydrateImages($('#messages')).catch(() => {});
}
function addFaq(faq = {}) {
  const row = document.createElement('div'); row.className = 'faq-row';
  row.innerHTML = `<input class="faq-keywords" placeholder="Mots-clés" aria-label="Mots-clés de la réponse" maxlength="200" value="${esc(faq.keywords || '')}"><textarea class="faq-answer" aria-label="Réponse approuvée" placeholder="Réponse à communiquer au client…" maxlength="2000">${esc(faq.answer || '')}</textarea><button type="button" class="icon-button" aria-label="Retirer cette réponse">×</button>`;
  row.querySelector('button').onclick = () => row.remove(); $('#faq-list').append(row);
}
function renderSettings() {
  const settings = state.overview.settings, form = $('#agent-form');
  for (const key of ['businessName', 'businessPhone', 'agentName', 'greeting', 'delivery', 'hours', 'mode', 'dailyLimit']) form.elements[key].value = settings[key];
  form.elements.aiEnabled.checked = settings.aiEnabled;
  form.elements.aiEnabled.disabled = !state.overview.aiConfigured;
  $('#ai-hint').textContent = state.overview.aiConfigured ? 'Fournisseur IA configuré. Validation humaine obligatoire.' : 'Agent guidé actif. Connectez un fournisseur IA pour les réponses libres et les synthèses IA.';
  $('#faq-list').replaceChildren(); settings.faqs.forEach(addFaq);
  renderMedia();
}
function renderMedia() {
  $('#media-library').innerHTML = (state.overview.assets || []).map(a => `<figure><img data-image="${esc(a.id)}" alt="${esc(a.name)}"><figcaption>${esc(a.name)}</figcaption></figure>`).join('') || '<p class="muted">Ajoutez les images de vos produits pour les joindre aux réponses validées.</p>';
  hydrateImages($('#media-library')).catch(() => {});
}
function renderCampaigns() {
  const eligible = state.overview.conversations.filter(c => c.consent && !c.optedOut);
  $('#campaign-contacts').innerHTML = eligible.length ? eligible.map(c => `<label class="checkbox"><input type="checkbox" name="recipient" value="${esc(c.id)}"><span>${esc(c.name)} <small>${c.source === 'facebook_ads' ? 'Facebook Ads' : 'Direct'}</small></span></label>`).join('') : '<p>Aucun accord marketing enregistré. Ouvrez une conversation et renseignez la preuve de l’accord du client.</p>';
  $('#campaign-image').innerHTML = assetOptions();
  const jobs = state.overview.jobs.filter(j => j.status !== 'draft');
  $('#jobs-list').innerHTML = jobs.length ? jobs.slice(0, 30).map(j => `<div class="job-row"><div class="job-row-top"><b>${esc(state.overview.conversations.find(c => c.id === j.conversationId)?.name || j.conversationId)}</b><span class="pill${['failed', 'uncertain'].includes(j.status) ? ' orange' : ''}">${esc(labels[j.status] || j.status)}</span></div><small>${esc(j.template?.name || j.text?.slice(0, 85) || 'Message')} · ${esc(when(j.dueAt))}</small>${j.error ? `<small class="orange">${esc(j.error)}</small>` : ''}${j.status === 'pending' ? `<button class="secondary" data-cancel="${esc(j.id)}">Annuler l’envoi</button>` : ''}</div>`).join('') : '<p class="muted">Aucun envoi programmé. Les propositions de l’agent sont dans les conversations.</p>';
  for (const button of $('#jobs-list').querySelectorAll('[data-cancel]')) button.onclick = action(async () => {
    await api(`/jobs/${encodeURIComponent(button.dataset.cancel)}/cancel`, { method: 'POST' }); await refresh();
  });
}

// Additional tools requested: reusable images, review, reminders and group sends.
$('#agent-form').insertAdjacentHTML('afterbegin', '<label>Numéro WhatsApp prévu<input name="businessPhone" placeholder="+243…" maxlength="30"></label>');
$('#agent-form').insertAdjacentHTML('afterend', '<section class="card media-card"><div class="faq-heading"><div><h3>Bibliothèque d’images</h3><p>JPEG, PNG ou WebP · 5 Mo maximum. Réutilisez-les après validation.</p></div><label class="secondary upload-label">+ Ajouter une image<input id="image-upload" type="file" accept="image/jpeg,image/png,image/webp" hidden></label></div><div id="media-library" class="media-library"></div></section>');
$('.chat-toolbar').insertAdjacentHTML('afterend', '<div class="review-toolbar"><button id="review-button" class="secondary">✧ Revoir l’échange et proposer un rappel</button><button id="consent-button" class="consent-button">Accord marketing</button></div>');
$('#compose').insertAdjacentHTML('afterbegin', '<label class="image-choice">Joindre une image<select id="reply-image"><option value="">Sans image</option></select></label>');
$('#campaign-form h3').insertAdjacentHTML('afterend', '<label>Type d’envoi<select name="type" id="campaign-type"><option value="template">Modèle Meta approuvé · relance ou campagne</option><option value="text">Texte et image · fenêtre de 24 h ouverte</option></select></label><div id="campaign-text-fields" class="hidden"><label>Message groupé<textarea name="text" rows="3" maxlength="4096"></textarea></label><label>Image à joindre<select id="campaign-image"><option value="">Sans image</option></select></label></div>');
$('#campaigns-view .section-intro h2').textContent = 'Une seule action. Plusieurs clients.';
$('#campaigns-view .section-intro p').textContent = 'Validez un envoi groupé immédiat ou programmé. Les messages sont distribués en file selon le plafond quotidien et les limites Meta.';
$('#campaign-form button.primary').textContent = 'Valider et mettre les messages en file';
$('#campaign-form input[name="dueAt"]').value = localInput(new Date(Date.now() + 60_000));
$('#campaign-type').onchange = () => {
  const text = $('#campaign-type').value === 'text';
  $('#campaign-text-fields').classList.toggle('hidden', !text);
  const form = $('#campaign-form');
  for (const key of ['templateName', 'language', 'parameters']) form.elements[key].closest('label').classList.toggle('hidden', text);
  form.elements.templateName.required = !text; form.elements.text.required = text;
  form.elements.approved.closest('label').querySelector('span').textContent = text ? 'Je valide ces messages pour les destinataires ayant donné leur accord. Des frais Meta peuvent s’appliquer.' : 'Ce modèle est approuvé dans mon compte Meta. Des frais d’envoi peuvent s’appliquer.';
};

for (const button of document.querySelectorAll('[data-view]')) button.onclick = () => changeView(button.dataset.view);
for (const button of document.querySelectorAll('[data-filter]')) button.onclick = () => {
  state.filter = button.dataset.filter;
  for (const b of document.querySelectorAll('[data-filter]')) b.classList.toggle('selected', b === button);
  renderList();
};
$('#search').oninput = renderList;
$('#refresh').onclick = action(() => refresh());
$('#add-faq').onclick = () => addFaq();
$('#simulate-top').onclick = () => { changeView('connection'); $('#simulate-form textarea').focus(); };
$('#handoff').onclick = action(async () => {
  await api(`/conversations/${state.selected}`, { method: 'PATCH', body: { mode: state.detail.conversation.mode === 'agent' ? 'human' : 'agent' } });
  await refresh({ keepEditor: false });
});
$('#review-button').onclick = action(async () => {
  await api(`/conversations/${state.selected}/review`, { method: 'POST' });
  await refresh({ keepEditor: false }); toast('Échange revu. Le rappel proposé attend votre validation.');
});
$('#compose').onsubmit = action(async event => {
  event.preventDefault(); $('#send-button').disabled = true;
  try {
    await api(`/conversations/${state.selected}/messages`, { method: 'POST', body: {
      text: $('#reply-text').value, requestId: crypto.randomUUID(), imageId: $('#reply-image').value || null } });
    $('#reply-text').value = ''; $('#reply-image').value = ''; toast(state.demo ? 'Message simulé en file.' : 'Message validé et mis en file.');
    await refresh({ keepEditor: false });
  } finally { $('#send-button').disabled = !state.detail || state.detail.conversation.optedOut || Date.now() - Date.parse(state.detail.conversation.lastInboundAt) >= 86400_000; }
});
$('#agent-form').onsubmit = action(async event => {
  event.preventDefault(); const form = event.currentTarget, values = Object.fromEntries(new FormData(form));
  values.dailyLimit = Number(values.dailyLimit); values.aiEnabled = form.elements.aiEnabled.checked;
  values.faqs = [...$('#faq-list').children].map(row => ({ keywords: row.querySelector('input').value, answer: row.querySelector('textarea').value }));
  await api('/settings', { method: 'PUT', body: values }); await refresh(); toast('Agent enregistré. Chaque réponse restera à valider.');
});
$('#image-upload').onchange = action(async event => {
  const file = event.target.files[0]; if (!file) return;
  if (file.size > 5 * 1024 * 1024) throw new Error('Image de 5 Mo maximum.');
  await api(`/assets?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'Content-Type': file.type }, body: file });
  event.target.value = ''; await refresh(); renderMedia(); toast('Image ajoutée à votre bibliothèque.');
});
$('#campaign-form').onsubmit = action(async event => {
  event.preventDefault(); const form = event.currentTarget;
  const button = form.querySelector('button.primary');
  if (button.disabled) return;
  button.disabled = true;
  try {
  const selected = [...form.querySelectorAll('input[name="recipient"]:checked')].map(e => e.value);
  await api('/campaigns', { method: 'POST', body: { conversationIds: selected, requestId: crypto.randomUUID(), type: form.elements.type.value,
    dueAt: new Date(form.elements.dueAt.value).toISOString(), approvedTemplate: form.elements.approved.checked,
    template: { name: form.elements.templateName.value, language: form.elements.language.value,
      parameters: form.elements.parameters.value ? form.elements.parameters.value.split('\n').filter(Boolean) : [] },
    text: form.elements.text.value, imageId: $('#campaign-image').value || null } });
  toast(`${selected.length} message(s) validé(s) et mis en file${state.demo ? ' · simulation' : ''}.`); await refresh(); renderCampaigns();
  } finally { button.disabled = false; }
});
$('#simulate-form').onsubmit = action(async event => {
  event.preventDefault(); const text = event.currentTarget.elements.text.value;
  const result = await api('/simulate', { method: 'POST', body: { text, from: state.selected } });
  state.selected = result.conversation.id; await refresh({ keepEditor: false }); changeView('inbox'); toast('Message entrant simulé.');
});
$('#consent-button').onclick = action(async () => {
  if (state.detail.conversation.consent) {
    await api(`/conversations/${state.selected}`, { method: 'PATCH', body: { consent: false } }); await refresh({ keepEditor: false });
  } else {
    $('#consent-form').reset();
    $('#consent-dialog').showModal();
  }
});
$('#close-consent').onclick = () => $('#consent-dialog').close();
$('#consent-form').onsubmit = action(async event => {
  event.preventDefault(); await api(`/conversations/${state.selected}`, { method: 'PATCH', body: {
    consent: true, consentNote: event.currentTarget.elements.note.value } });
  $('#consent-dialog').close(); await refresh({ keepEditor: false }); toast('Accord marketing enregistré.');
});
$('#login-form').onsubmit = async event => {
  event.preventDefault(); const form = event.currentTarget;
  try {
    const response = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: form.elements.email.value, password: form.elements.password.value }) });
    const body = await response.json(); if (!response.ok) throw new Error(body.message || 'Connexion impossible.');
    token = body.token || body.data?.token; if (!token) throw new Error('Session absente.');
    sessionStorage.setItem('kab-whatsapp-session', token); form.elements.password.value = '';
    $('#workspace').classList.remove('hidden'); $('#login').classList.add('hidden'); await refresh();
  } catch (error) { $('#login-error').textContent = error.message; }
};
$('#logout').onclick = () => { token = ''; sessionStorage.removeItem('kab-whatsapp-session'); for (const url of imageCache.values()) URL.revokeObjectURL(url); imageCache.clear(); showLogin(); };
async function init() {
  const session = await api('/session'); state.demo = session.demo;
  $('#logout').classList.toggle('hidden', state.demo);
  if (!state.demo && !token) return showLogin();
  $('#workspace').classList.remove('hidden'); await refresh();
  setInterval(() => { if (!document.hidden && !$('#workspace').classList.contains('hidden')) refresh().catch(e => toast(e.message, true)); }, 7000);
}
init().catch(error => toast(error.message, true));
