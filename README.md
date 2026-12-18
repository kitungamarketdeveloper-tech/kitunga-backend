# Kitunga Backend

Version 0.3.0-alpha.51 — dépôt autonome NestJS pour Kitunga Market. Authentification, profils, médias, catalogue, stocks et prix rédigés ; aucun paiement réel.

## Développement local

Prérequis : Node.js 22, Corepack, Docker Compose.

```bash
corepack enable
cp .env.example .env
docker compose -f docker-compose.dev.yml up -d
pnpm install --no-frozen-lockfile
pnpm db:migrate
pnpm start:dev
```

Dans un autre terminal, `pnpm build && pnpm start:worker`.

- API : http://localhost:3000/api/v1
- Liveness : `/api/v1/health/live`
- Readiness (PostGIS + Redis) : `/api/v1/health/ready`
- Swagger : http://localhost:3000/docs (si activé)

## Tests

```bash
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build
```

Les tests HTTP utilisent des dépendances simulées. Le contrôle réel des services se fait via readiness après démarrage Docker. Le lockfile doit être généré au premier accès au registre npm, puis versionné et les installations Docker/CI rendues strictement reproductibles.

## Dokploy

Voir [guide de déploiement](docs/deployment/dokploy.md), [sauvegarde et restauration](docs/deployment/backup-restore.md), [rollback](docs/deployment/rollback.md) et [portes de recette](docs/deployment/release-gates.md). Ne pas utiliser les identifiants d'exemple en production. Conserver `PAYMENT_PROVIDER=disabled`. Le mode paiement simulé est interdit en production ; aucun connecteur réel n'existe encore. Suivi Lot B : [PROJECT_PROGRESS.md](PROJECT_PROGRESS.md).

## Transition alpha.10

Voir [Authentification Market](docs/security/market-auth.md). Les connexions PIN non-CUSTOMER sont désormais désactivées ; le parcours [Farmer](docs/security/farmer-auth.md) utilise désormais un mot de passe. Le parcours [Rider](docs/security/rider-auth.md) exige un provisionnement administratif préalable. Le parcours [Admin](docs/security/admin-auth.md) exige e-mail, mot de passe et TOTP. [Sécurité du compte](docs/security/account-security.md) : modification des secrets, double vérification SMS du changement de téléphone Market/Farmer. Cette version intermédiaire ne doit pas être déployée en production.

## Suivi

Voir [roadmap](docs/roadmap.md). Les étapes 1–3 sont amorcées ; leur validation reste en attente de l'installation et des tests complets.

## Auth (0.2.0-alpha.1)
Generate `AUTH_JWT_SECRET` and `AUTH_PEPPER` separately (`openssl rand -hex 32` twice), then set them in `.env` or Dokploy. See `docs/security/auth.md`. SMS uses Twilio when configured; see [SMS and financial PIN](docs/security/financial-pin.md). The mock is test-only and does not expose OTPs.

### Administration des comptes (v0.2.0-alpha.3)

Consulter [RBAC et amorçage du premier administrateur](docs/security/rbac.md). Les permissions administratives sont gérées via `/api/v1/admin/users`.

## Acheteurs
Voir [documentation du module Customers](docs/customers.md).

## Producteurs, livreurs et KYC
Voir [documentation](docs/partners-kyc.md). Vérification manuelle provisoire, intégration des pièces et prestataires à compléter.

## Médias
Voir [configuration S3 et limites](docs/media.md).

### Catalogue (alpha.2)
Routes `/api/v1/catalog/categories`, `/units`, `/products`, `/products/:id` et `/products/:id/images/:mediaId` (relatives à `/api/v1/catalog`). Gestion propriétaire sous `/api/v1/farmers/me/products`, supervision sous `/api/v1/admin/catalog`. Permissions `catalog.read`, `catalog.manage`. Les produits sont initialement inactifs; une catégorie active et au moins une image appartenant au producteur sont requises pour publier. La publication ne signifie pas encore que le produit est achetable : le panier et les commandes restent à intégrer. Les images restent privées dans S3, avec des liens temporaires. Deux niveaux de catégories et huit images maximum par produit. Les catégories initiales sont insérées par migration. Aucun secret dans les sources.

### Stocks
Voir [documentation Inventory](docs/inventory.md).

### Tarification
Voir [documentation Pricing](docs/pricing.md).

### Sécurité financière Farmer
Voir [PIN financier et Twilio](docs/security/financial-pin.md). Aucun retrait réel n'est exécuté à cette étape.

### Répertoire, sessions et sécurité
Voir [sessions et registre de connexion](docs/security/sessions.md). Les métadonnées sont réservées aux utilisateurs concernés et administrateurs habilités.

### Comptes professionnels
Voir [dossiers et éligibilité B2B](docs/business-accounts.md).

### Profil Farmer et lieu de collecte
Voir [profil producteur](docs/farmer-profile.md). Le numéro Mobile Money reste indépendant et sera traité à l'étape 17.

### Profil et opérations Rider
Voir [profil, zone, disponibilité et localisation Rider](docs/rider-operations.md).

### Médias et Contabo S3
Voir [configuration, images et nettoyage](docs/media.md).

### Mobile Money et WebP
Voir [destinations et opérateurs](docs/payout-destinations.md). FlexPaie reste à intégrer en phase 6.

### Catégories et unités
Voir [référentiel catalogue](docs/category-units.md).

### Publication des produits
Voir [gestion et visibilité des produits](docs/product-publication.md).

### Stocks et réservations
Voir [Inventory](docs/inventory.md). Les ajustements nécessitent maintenant un requestId UUID stable. La CI applique les migrations sur un PostgreSQL/PostGIS de test et exécute les scénarios de concurrence.

### Conditionnements et tarification
Voir [Pricing](docs/pricing.md) : plusieurs capacités d'un même emballage, devis groupés, stock commun.

### Recherche et accueil Market
Voir [Market discovery](docs/market-discovery.md).

### Favoris Market
Voir [favoris](docs/favorites.md).

### Panier Market
Voir [panier persistant](docs/cart.md). Les paniers sont séparés par segment et devise ; la validation finale et la réservation du stock seront réalisées au checkout.

### Checkout et commandes
Voir [checkout et commandes](docs/orders.md). Les réservations sont groupées par validation client et les commandes ventilées par Farmer ; paiement désactivé en attente des frais de livraison et du PSP.

### Géolocalisation et collecte
Voir [géographie des commandes](docs/order-geography.md). Distances géodésiques PostGIS issues des snapshots ; pas de routage externe ni de tarification encore.

### Zones et frais de livraison
Voir [configuration et devis de livraison](docs/delivery-pricing.md). Aucun tarif ou polygone réel préchargé ; paiement désactivé.

### Préparation des commandes Farmer
Voir [préparation](docs/order-preparation.md). Les transitions opérationnelles exigent PAID_ESCROW ; aucune route ne permet encore de confirmer un paiement.

### Affectation des missions Rider
Voir [missions](docs/rider-missions.md). Affectation manuelle, proximité PostGIS, occupation exclusive, acceptation et réaffectation atomiques. Paiement réel toujours requis.

### Collecte et livraison
Voir [parcours de collecte et livraison](docs/collection-delivery.md). Double confirmation Rider/Farmer, arrivée GPS, aucune livraison définitive sans OTP.

### Tracking GPS et ETA
Voir [tracking des missions](docs/mission-tracking.md). REST, Socket.IO, cache Redis, historique PostGIS/PostgreSQL et moteur OSRM privé facultatif.

### Confirmation de livraison et incidents
Voir [OTP de livraison](docs/delivery-confirmation.md). Code SMS distinct de l'authentification, preuve logistique immuable et blocage à cinq échecs ; aucune libération financière.

### Ledger comptable
Voir [ledger à double entrée](docs/ledger.md). Écritures internes uniquement, API administrative en lecture, aucun paiement réel ni crédit manuel.

### Portefeuilles et commissions
Voir [wallets et commissions](docs/wallet-commissions.md). Soldes issus du ledger, règles versionnées, snapshots de commission avant paiement. Aucun taux commercial préchargé, aucun retrait ou paiement actif.

### Paiements électroniques
Voir [paiements et webhooks](docs/payments.md). Interface PSP, initiation unique, vérification indépendante, capture ledger et traitement des confirmations tardives. Aucun adaptateur commercial activé ; mock local reste en attente, tests synthétiques uniquement.

### Séquestre par commande
Voir [gestion du séquestre](docs/escrow.md). Allocation après capture vérifiée, libération après preuve OTP, blocage après cinq échecs. PSP commercial non activé.

### Retraits Farmer et remboursements
Voir [décaissements](docs/disbursements.md). PIN financier à usage unique, tarifs versionnés, réservation et rapprochement par statut vérifié, remboursement de captures tardives non allouées. Aucun PSP commercial activé.

### Rapprochement PSP
Voir [rapprochement](docs/reconciliation.md). Relevés normalisés, anomalies immuables, contrôles des projections ledger et worker de vérification sans réémission. PSP commercial non activé.

### Assistance
Consulter le [guide des tickets privés](docs/support.md) pour les rôles, les routes et les transitions.

### Notifications
Voir la [boîte de notifications](docs/notifications.md) pour les événements, la pagination et le suivi des lectures.

### Alertes administratives
Consulter le [registre des alertes](docs/alerts.md) pour les priorités, la prise en charge et les permissions.

### Tableaux de bord
Voir les [indicateurs par rôle](docs/dashboard.md) pour les périodes, les montants et les droits.

### Registres et rapports
Voir le [guide des registres, exports et recherches](docs/registers.md).

### Journal d’audit
Consulter les [règles d’accès et de traçabilité](docs/audit.md).

### Rôles et sécurité des sessions
Voir [la matrice des droits et le registre des sessions Admin](docs/admin-security.md).
