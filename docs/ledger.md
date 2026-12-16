# Ledger comptable à double entrée — alpha.34

## Périmètre
Socle technique du sous-ledger financier Kitunga Market, pas un plan comptable statutaire OHADA validé ni un relevé bancaire. Aucun encaissement réel, création de monnaie, PSP, wallet accessible ou transition PAID_ESCROW introduit. Les opérations métier des étapes suivantes devront vérifier leurs justificatifs, autorisations, allocations et statuts dans la même transaction que l'écriture. Aucun endpoint de création ou contrepassation libre, même pour super-admin.

## Plan de comptes technique
Chaque compte est unique par kind, currency et scopeKey. USD et CDF strictement séparés, aucune conversion ni arrondi de change implicite. Montants entiers en unités minimales (échelle 2 héritée du catalogue, à valider pour CDF avec PSP), lignes positives BigInt, maximum 9e15 par côté du journal, totaux cumulés NUMERIC(38,0), sérialisés en chaînes. Les comptes sont créés à zéro par le service interne.
- Actifs, solde normal débiteur : PSP_CLEARING, BANK_CASH (périmètre PLATFORM).
- Passifs, solde normal créditeur : CUSTOMER_ESCROW et CUSTOMER_REFUND_PENDING par checkout ; FARMER_AVAILABLE, FARMER_PAYOUT_PENDING, FARMER_DISPUTED par Farmer ; RIDER_PAYABLE par Rider. Les propriétaires et la devise du checkout sont vérifiés.
- Produits, solde normal créditeur : PLATFORM_COMMISSION_REVENUE, DELIVERY_REVENUE (PLATFORM).
- Charges, solde normal débiteur : PSP_FEE_EXPENSE, RIDER_EXPENSE (PLATFORM).
Les actifs et passifs ci-dessus ne peuvent pas devenir négatifs. Les comptes de produits/charges autorisent les ajustements négatifs. Le plan et la reconnaissance comptable effective devront être validés avec la comptabilité et les règles contractuelles ; le ledger n'affirme pas à lui seul la disponibilité de fonds chez le PSP.

## Moteur interne
LedgerModule exporte LedgerService. accountInTransaction(tx,kind,currency,scopeKey) retourne/crée un compte ; scopeKey=PLATFORM, UUID utilisateur ou UUID checkout. postInTransaction(tx,{currency,sourceType,sourceId,memo,entries:[{accountId,side,amount:bigint}],reversalOfId?}) exige 2–100 lignes, comptes distincts, débit=crédit, devise commune. Les types source prédéfinis correspondent aux futurs événements métier. Référence KTL + séquence PostgreSQL (trous possibles après rollback). Unicité sourceType/sourceId/currency : rejouer la même écriture canonique (ordre des lignes indifférent, hash SHA-256 du contenu normalisé) retourne journal existant ; contenu modifié => conflit. Le domaine doit définir des références stables et des règles empêchant une même opération de prendre deux identités/devises.
La transaction appelle lockInTransaction avant les autres verrous métier (verrou global partagé), puis valide comptes, soldes et écriture. PostgreSQL autorise la création DRAFT uniquement dans la transaction, puis insertions de lignes et transition unique POSTED ; un draft ne peut jamais être commité. L'équilibre, les devises, les montants et l'immutabilité sont renforcés par triggers et contraintes. Lors du scellement, mises à jour atomiques des totaux de chaque compte en ordre stable, protégées par checks de solde et trigger interdisant leur écriture directe. Les lignes restent la piste d'audit ; les totaux sont une projection transactionnelle. Ne jamais attraper une erreur d'écriture puis commiter la transaction partiellement. Les protections ne remplacent pas les permissions SQL et sauvegardes : un rôle propriétaire/DBA reste techniquement capable de désactiver les triggers. Prévoir rôle runtime restreint et rôle migration distinct à la recette.
reverseInTransaction(tx,id,memo) crée une contrepassation unique intégrale par journal, inversion exacte des lignes et montants, devise identique, référence sourceId=original.id. Pas de contrepassation de contrepassation, pas d'annulation partielle ni de solde négatif. Le domaine doit vérifier que la correction est justifiée et permise avant appel, aucun endpoint public. Le journal original reste intact et la relation reversedBy permet de le retrouver.

Exemple purement illustratif : capture vérifiée 100 USD, DEBIT PSP_CLEARING 10000, CREDIT CUSTOMER_ESCROW 10000. Libération après preuve et conditions financières (futur) : DEBIT CUSTOMER_ESCROW, CREDIT FARMER_AVAILABLE et éventuels comptes de produits selon contrat. Ces règles ne sont pas encore exécutées. Aucun montant en production n'est initialisé.

## API administrative en lecture
GET /api/v1/admin/ledger/accounts?page&limit&currency&kind&ownerId&checkoutId
GET /api/v1/admin/ledger/journals?page&limit&currency&sourceType&sourceId&accountId
GET /api/v1/admin/ledger/journals/:id (UUID)
GET /api/v1/admin/ledger/trial-balance : totaux cumulés débit/crédit, différence et équilibrage séparés USD/CDF, nombre de comptes. Ce contrôle de balance des écritures n'est pas un rapprochement bancaire ni une attestation de solvabilité.
Permission ledger.read, MFA, session admin active, cache privé no-store. Pas d'accès wallet Farmer/Rider à cette étape. 

Migration additive : ledger_accounts, ledger_journals, ledger_entries. Tests de politique et intégration sur base PostgreSQL CI jetable : idempotence concurrente, rejet devises mixtes, solde non négatif, contrepassation, immutabilité, draft non commitable, écriture déséquilibrée directe, balance et accès. Les tests utilisent uniquement des écritures synthétiques et n'activent aucun paiement réel. CI à confirmer ; audit indépendant, rapprochement projection/lignes, performance et validation métier financière complète restent à réaliser.
