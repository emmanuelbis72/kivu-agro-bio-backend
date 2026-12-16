# KAB Connect — agent WhatsApp de KIVU AGRO BIO

Première version fonctionnelle locale : boîte de réception, attribution Facebook Ads quand Meta transmet une référence publicitaire, réponses proposées, reprise humaine, revue des 20 derniers messages, rappels à valider et envois groupés. Numéro prévu : **+243816307451**. Ce champ n'enregistre ni ne connecte le numéro chez Meta.

## Essayer sans envoyer de vrais messages

```powershell
npm run whatsapp:demo
```

Ouvrir http://127.0.0.1:5178/whatsapp/. Trois clients fictifs sont fournis. Le serveur est accessible seulement sur cette machine ; tous les envois sont simulés. La démo utilise une mémoire isolée et n'utilise aucun identifiant Meta ou IA du fichier `.env`. Les conversations et paramètres de démonstration sont réinitialisés au redémarrage. Les images de démonstration restent dans `.whatsapp-media/demo`.

1. Choisir un client, modifier une proposition, joindre une image facultative et valider.
2. Dans « Mon agent », renseigner les réponses commerciales approuvées, horaires, livraison et images JPEG/PNG/WebP (5 Mo maximum).
3. Revoir un échange : lire la synthèse, modifier et programmer le rappel proposé, puis valider. Rien n'est envoyé par la revue seule.
4. Pour les envois groupés, enregistrer l'accord marketing et sa preuve dans chaque conversation, sélectionner les contacts, composer et valider. Jusqu'à 500 destinataires par action ; distribution en file, pas une promesse d'envoi simultané.

## Fonctionnement de l'agent

Toutes les propositions de réponses et de rappels demandent une validation humaine. L'agent guidé utilise les réponses approuvées et transmet les demandes non couvertes à un conseiller. Une IA conversationnelle et les synthèses IA sont disponibles après configuration d'un fournisseur et activation explicite dans l'interface. Cette activation transmet au fournisseur les derniers messages du client concerné et la base commerciale approuvée, sans les données internes de l'ERP.

L'interface permet aussi une réponse rédigée manuellement, l'annulation des envois encore en file, un plafond quotidien de tentatives, la gestion du désabonnement et le suivi envoyé/livré/lu si Meta communique les événements. Un client qui écrit STOP reste désabonné ; un nouveau message ne réactive pas automatiquement son accord marketing. Les erreurs d'envoi ambiguës demandent une vérification manuelle et ne sont jamais réessayées automatiquement.

## Connecter le service réel

Le module de production utilise PostgreSQL et les comptes de connexion KAB existants. Les routes opérateur exigent strictement un rôle du groupe commercial, même si l'ERP est configuré en mode d'authentification transitoire. La migration ci-dessous doit être appliquée à la base cible avant utilisation ; elle crée une nouvelle table sans modifier les tables métier existantes.

```powershell
npm run whatsapp:migrate
npm start
```

Dans un **second processus supervisé**, démarrer le distributeur :

```powershell
npm run whatsapp:worker
```

L'interface réelle se trouve à `/whatsapp/` sur l'API KAB. Le worker est obligatoire pour produire les propositions et traiter la file ; le serveur API ne le démarre pas implicitement. Prévoir un hébergement HTTPS permanent pour les webhooks et un stockage persistant partagé des images si API et worker sont sur des machines distinctes.

Configurer les variables documentées dans `.env.example` via le gestionnaire de secrets de l'hébergeur :

| Variable | Utilisation |
| --- | --- |
| `WHATSAPP_PHONE_NUMBER_ID` | Identifiant Meta du numéro, différent du numéro de téléphone |
| `WHATSAPP_ACCESS_TOKEN` | Jeton serveur avec les autorisations WhatsApp requises |
| `WHATSAPP_APP_SECRET` | Secret de l'application pour vérifier les signatures des webhooks |
| `WHATSAPP_VERIFY_TOKEN` | Secret choisi pour la validation du webhook |
| `WHATSAPP_GRAPH_VERSION` | Version Graph prise en charge par votre application, explicitement renseignée |
| `WHATSAPP_SEND_ENABLED` | `false` par défaut ; activer uniquement une fois le compte configuré et les essais effectués |
| `WHATSAPP_MEDIA_DIR` | Dossier privé, persistant et sauvegardé des images ; valeur par défaut `.whatsapp-media` |
| `WHATSAPP_AI_URL` | Endpoint HTTPS de complétion compatible Chat Completions, réponse JSON structurée |
| `WHATSAPP_AI_MODEL` | Modèle choisi chez le fournisseur |
| `WHATSAPP_AI_API_KEY` | Clé serveur du fournisseur IA |

Ne jamais mettre les secrets dans les fichiers publics ou les formulaires clients. Configurer dans l'application Meta le callback HTTPS `/api/whatsapp/webhook`, le jeton de vérification et l'abonnement aux messages du compte WhatsApp Business. Les payloads entrants sont vérifiés sur leur corps brut et filtrés pour le numéro configuré ; les doublons sont dédupliqués. Le webhook n'accuse réception qu'après enregistrement durable.

Vérifier dans Meta la possibilité de coexistence avec l'application WhatsApp Business pour ce numéro avant toute inscription ou migration. Aucune inscription, migration du numéro ou modification du compte Meta n'a été effectuée par cette version.

Les réponses libres et images sont limitées à la fenêtre de 24 heures suivant un message du client. Les relances en dehors de cette fenêtre utilisent un modèle approuvé dans le compte Meta et un accord marketing enregistré. Cette version prend en charge les modèles texte avec paramètres de corps ; leurs noms et leur approbation doivent être vérifiés dans Meta par l'opérateur. Les modèles avec en-têtes multimédias ou boutons ne sont pas encore configurables dans cet écran.

## Coûts et limites de cette première version

Cet outil ne nécessite pas l'abonnement Wati Pro. Il ne supprime pas les éventuels frais Meta, d'hébergement ou de fournisseur IA. Il n'intègre pas la facturation réelle Meta ni un quota garanti de messages gratuits. Le plafond quotidien (100 tentatives par défaut, jour UTC) sert à limiter les envois, pas à garantir un coût nul. Les tentatives incertaines sont comptées par prudence. Chaque instance de worker traite au maximum un envoi par cycle de 5 secondes ; les règles et limites du compte Meta restent applicables.

Seuls les nouveaux événements reçus après connexion alimentent la boîte ; l'historique antérieur WhatsApp Business n'est pas importé. Les médias entrants apparaissent comme des indications de pièce jointe : lecture de vocaux, téléchargement de documents et compréhension d'images entrantes ne sont pas inclus. Les images envoyées sont téléchargées depuis la bibliothèque privée puis chargées chez Meta.

La vue globale présente au plus 1 000 conversations et 500 travaux récents ; les compteurs se rapportent à cette sélection. L'historique d'une conversation présente 200 messages et la revue les 20 derniers. Prévoir pagination, archivage et règles de conservation avant un grand volume. La synthèse peut être incomplète et doit être vérifiée. Les auditeurs techniques disposent des actions enregistrées dans `whatsapp_records` ; une interface complète d'audit et une attribution multi-conseillers restent à ajouter.

## Vérification

```powershell
node --test test/whatsapp.test.js
npm test
```

Les tests utilisent des clients fictifs, une horloge contrôlée, un stockage mémoire et un connecteur Meta simulé. Ils vérifient les signatures, doublons, validation obligatoire, fenêtre de réponse, consentement, rappels, synthèses, images, plafond quotidien, reprise humaine et statuts. Une validation réelle supplémentaire de PostgreSQL, de l'hébergement HTTPS et d'un numéro de test Meta est nécessaire avant mise en service.
