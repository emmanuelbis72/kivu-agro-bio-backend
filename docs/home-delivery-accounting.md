# Livraisons : stock, comptabilité et reversements

Les nouvelles journées validées déduisent le stock du dépôt du compte de livraison et génèrent automatiquement des écritures validées. La journée, les mouvements et les écritures sont enregistrés dans une seule transaction PostgreSQL. Une erreur de stock ou de paramétrage annule toute l'opération.

## Utilisation

1. Ouvrir **Livraison à domicile**, choisir le compte, la date et le livreur.
2. Saisir les produits, quantités, prix, frais et dépenses. La répartition 85/15 conserve les deux bases existantes : ventes ou résultat après dépenses.
3. Pour des montants en FC, renseigner **FC pour 1 USD**. Le suivi conserve les devises séparées ; le journal utilise l'USD, comme les autres états comptables de l'application. Le taux saisi pour la journée s'applique aussi à ses reversements en FC ; aucun taux externe n'est supposé.
4. Ajouter chaque reversement effectivement reçu, avec sa date, sa devise, son mode et sa référence. Les paiements partiels gardent chacun leur écriture. Les reversements sont limités à la part KAB dans la même devise ; les règlements entre devises ne sont pas gérés ici.
5. Enregistrer, puis consulter les écritures par les liens du détail. Le journal et l'export PDF montrent les reversements reçus et le solde restant.

Les frais attribués au livreur restent hors du chiffre d'affaires de KAB. Les parts affichées sont des répartitions commerciales ; elles ne représentent pas une marge après coût des produits.

## Écritures et comptes

- Vente : débit du compte à recevoir, crédit des comptes de vente des produits.
- Commission : débit de la charge de commission, crédit du compte à recevoir.
- Dépenses payées sur les recettes : débit de la charge, crédit du compte à recevoir.
- Frais attribués à KAB ou partagés : débit du compte à recevoir, crédit du compte de produits des frais.
- Reversement réel : débit de la caisse, banque ou Mobile Money, crédit du compte à recevoir.

Le compte à recevoir utilise d'abord `customers.receivable_account_id`, puis `ACCOUNTING_HOME_DELIVERY_RECEIVABLE_ACCOUNT_NUMBER`, `ACCOUNTING_CUSTOMER_ACCOUNT_NUMBER` et les comptes existants 411100/411000/411200. Le partenaire est le compte client de livraison. Pour isoler les livraisons, affecter un compte auxiliaire au client.

Les ventes reprennent `products.sales_account_id` ou le paramétrage de vente existant. Les frais utilisent `ACCOUNTING_HOME_DELIVERY_FEES_ACCOUNT_NUMBER`, puis 708000 ou les comptes de vente de secours. Les commissions et dépenses reprennent les associations de catégories de **Paramètres comptables**, puis 625200 (commissions), 612000 (transport), ou le compte de charges diverses configuré/658000.

Les reversements reprennent les associations de modes de paiement existantes (`cash`, `bank_transfer`, `mobile_money`), les variables comptables existantes, puis les mêmes comptes de secours que les autres paiements : 531000, 512000, 542000. Tous les comptes doivent être actifs, imputables et de la classe attendue. Un compte manquant bloque l'enregistrement avec un message explicite.

## Stock, corrections et historique

La logique existante est conservée : un produit avec recette consomme ses composants ; un produit sans recette sort directement du stock en vrac. Les conversions d'unités sont appliquées. Cette évolution porte sur les quantités ; elle n'ajoute pas d'écriture de valorisation des stocks/coût des ventes.

Une modification rétablit les consommations précédentes, contre-passe les écritures à leurs dates initiales, puis enregistre la nouvelle version. Une période clôturée bloque cette correction. Une version périmée est refusée pour éviter l'écrasement d'une modification concurrente.

Une annulation rétablit le stock et contre-passe toutes les écritures, reversements compris, à la date courante de Lubumbashi. Elle sert à annuler une saisie erronée ; elle ne représente pas un remboursement physique au livreur. Le message de confirmation précise son effet. Les écritures originales restent conservées.

Les journées **À vérifier** ne génèrent ni stock ni écritures. L'historique importé ne déduit jamais rétroactivement le stock et reste hors comptabilisation jusqu'à sélection explicite de la case correspondante après vérification. Aucune reprise automatique des anciens enregistrements n'est effectuée.

## Migration et vérifications

`ensureHomeDeliverySchema()` applique de façon idempotente `sql/migrations/2026-11-13_home_delivery_accounting.sql` au premier accès au module. Elle ajoute `accounting_entries`, `cdf_per_usd` et `remittances` sans modifier les montants des journées existantes. Les tables de paramétrage comptable existantes doivent être présentes.

Tests unitaires : `npm test`. Les tests d'intégration utilisent PostgreSQL embarqué (PGlite), avec le schéma SQL du projet, sans connexion à `DATABASE_URL` :

```powershell
npm install --prefix tmp/home-delivery-test --no-save --package-lock=false @electric-sql/pglite
$env:KABOT_TEST_PGLITE_MODULE=(Resolve-Path tmp/home-delivery-test/node_modules/@electric-sql/pglite/dist/index.js).Path
node --test test/homeDelivery.integration.test.js
```

Ils vérifient les écritures équilibrées, les reversements datés, les corrections, annulations, versions périmées, stocks insuffisants, comptes manquants, périodes clôturées, conversions de recette, imports historiques, les appels HTTP et l'export PDF. Ils ne simulent pas plusieurs connexions PostgreSQL concurrentes.
