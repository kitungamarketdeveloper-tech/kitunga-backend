# Registres administratifs

Toutes les routes ci-dessous sont relatives à /api/v1/admin et exigent une session administrateur MFA. Les permissions sont vérifiées à chaque requête. Une source explicitement demandée sans le droit correspondant donne 403.

| Source | Droit | Date et montant |
|---|---|---|
| ORDER | orders.read | Création de la commande Farmer, sous-total hors livraison |
| MISSION | missions.read | Affectation, sans montant ni devise |
| PAYMENT | payments.read | Création de l’intention, montant demandé |
| WITHDRAWAL | disbursements.read | Demande de retrait, montant brut |
| REFUND | disbursements.read | Demande de remboursement, montant brut |
| RIDER_SETTLEMENT | rider.pay.read | Date de règlement, montant payé |

## Filtres et rapports

GET /registers?source=PAYMENT&status=CAPTURED&currency=USD&page=1&limit=20

Les filtres communs sont source, status, currency (ALL, USD ou CDF), reference (fragment littéral de 3 à 100 caractères ou identifiant exact), from et to (AAAA-MM-JJ inclus, heure de Kinshasa, 366 jours maximum). Sans date de fin, la période finit aujourd’hui. La pagination accepte 1 à 100 lignes. Une devise explicite exclut les missions sans montant. Le statut de commande reprend la préparation lorsqu’elle existe, sinon le statut du panier validé.

GET /reports/activity applique les mêmes filtres sans pagination et regroupe par source, statut actuel et devise. Les montants sont des chaînes entières dans les unités du registre. Un paiement en attente n’est pas un encaissement. Ne pas additionner plusieurs sources pour calculer les recettes.

GET /registers/export reprend ces filtres sans pagination et exige registers.export en plus des droits de lecture. Export UTF-8 avec séparateur point-virgule, horodatages UTC et références protégées contre les formules. Au-delà de 5 000 lignes, réponse 413 sans fichier tronqué. Chaque export est journalisé. Importer les colonnes montant et référence comme texte pour conserver les grands nombres.

## Recherche et préférences

POST /search avec le corps JSON `{"term":"KTM"}` recherche dans tout l’historique accessible sans appliquer les préférences. Limite de 20 mouvements et 20 comptes. La recherche de compte par identifiant ou téléphone exact exige users.read. La recherche et l’affichage du nom client exigent aussi customers.read. Aucun numéro de téléphone n’est renvoyé.

GET /settings/registers renvoie les sources autorisées, les préférences, le fuseau et le droit d’export. Les opérateurs Mobile Money et leurs identifiants de logo sont visibles avec payment.operators.manage.

PUT /settings/registers enregistre les préférences de l’administrateur connecté. Valeurs initiales `{"days":30,"pageSize":20,"currency":"ALL"}`. Les filtres explicites priment. Les règles financières et la configuration des opérateurs restent gérées par leurs modules respectifs.
