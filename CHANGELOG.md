# Sécurité — proxy, récupération MFA Admin, contrat PSP

- `TRUST_PROXY_HOPS` (0–5, défaut 0) active Express `trust proxy` pour `req.ip` derrière Dokploy (1 hop typique).
- Codes de récupération MFA Admin (`XXXX-XXXX`) à l'activation, endpoint `/auth/admin/mfa/recovery`, re-setup TOTP (`MFA_RESET`).
- Contrat TypeScript CinetPay/FlexPaie sans implémentation ; checklist d'homologation sandbox. Refus de boot inchangé.
- Avis uuid/BullMQ (GHSA-w5hq-g745-h8pq) documenté sans force-fix ; recommandation d'épinglage des images par digest.

# 0.3.0-alpha.49 — Audit et traçabilité

- Journal en lecture seule, filtres, compteurs, détail et rôle enregistré à l’insertion.
- Protection des champs sensibles et historique des prises en charge, préférences et interventions du support.

# 0.3.0-alpha.48 — Registres et rapports

- Registre filtré, rapport par type, statut et devise, export CSV journalisé, recherche et préférences individuelles.

# 0.3.0-alpha.47 — Tableaux de bord

- Indicateurs Admin, Farmer et Rider selon la session. Périodes en heure de Kinshasa et devises séparées.
- Tests de visibilité, ventes libérées, rémunérations et règlements Rider sur PostgreSQL.

# 0.3.0-alpha.46 — Alertes administratives

- Registre des incidents, litiges et écarts de rapprochement avec reprise des dossiers ouverts.
- Prise en charge exclusive, synthèse filtrée selon les permissions et clôture pilotée par le dossier source.

# 0.3.0-alpha.45 — Notifications internes

- Boîte personnelle, pagination par curseur, compteur et suivi des lectures.
- Publication transactionnelle pour les commandes, missions, livraisons et tickets. Tests PostgreSQL intégrés au parcours de livraison.

# 0.3.0-alpha.44 — Assistance

- Tickets privés Market, Farmer et Rider, file de traitement des agents et historique des échanges.
- Contrôle des accès, des transitions et des écritures concurrentes. CI #39 réussie pour alpha.43.

# 0.3.0-alpha.43 — Avis vérifiés

- Avis produit et Farmer par commande livrée, agrégats publics et modération motivée.
- CI #38 réussie ; CI de cette version à vérifier.

# 0.3.0-alpha.42 — Litiges

- Dossiers, échanges, gel de libération et décisions à double contrôle. Remboursements de fonds alloués non exécutables à ce stade.

# 0.3.0-alpha.41 — Règlements Rider

- Enregistrement atomique des règlements externes documentés, par Rider et devise, avec prévention des doubles règlements.
- CI #36 réussie ; nouvelle CI à vérifier.

# 0.3.0-alpha.40 — Rémunérations Rider

- Forfaits versionnés USD/CDF, acquisition comptable sur preuve OTP et séquestre libéré, historique Rider.
- Correctif de scellement des relevés par identité de transaction PostgreSQL.

# 0.3.0-alpha.39 — Rapprochement PSP

- Import idempotent de relevés normalisés par prestataire/devise, comparaison des références, montants, statuts, périodes et écritures exactes.
- Rapports immuables, registre des anomalies, examen motivé, contrôles internes et worker de vérification périodique sans réémission.
- CI #34 réussie ; nouvelle CI à confirmer. Relevés commerciaux, rapprochement bancaire et résolution des écarts restent à homologuer.

# 0.3.0-alpha.38 — Retraits Farmer et remboursements

- Frais fixes et limites versionnés par devise, devis de retrait, destination vérifiée et PIN financier consommé atomiquement avec réservation du solde disponible.
- Décaissement sur instruction administrative, état incertain sans réémission, règlement ou restauration sur preuve de statut, journaux exacts et observations immuables.
- Remboursement intégral d'une capture tardive non allouée, double contrôle administratif et référence de paiement originale. Pas de remboursement après allocation ni résolution financière de litige dans cette version.
- CI #33 réussie ; nouvelle CI à confirmer. Adaptateur mock sans succès artificiel en API, aucun transfert commercial.

# 0.3.0-alpha.37 — Séquestre par commande

- Allocation atomique du net Farmer sur capture vérifiée, commission et livraison réservées côté client jusqu'à remise.
- Libération par commande avec preuve OTP, clôture du checkout quand toutes les commandes sont libérées ; fonds Farmer bloqués sur OTP_LOCKED.
- Contraintes SQL sur journaux exacts, snapshots, preuve, interdiction de contrepassation générique liée au domaine ; registre et reprise de capture existante sans paiement supplémentaire.
- CI #32 réussie. Nouvelle CI à confirmer, PSP commercial non activé.

# 0.3.0-alpha.36 — Paiements électroniques et webhooks

- Intentions uniques par checkout, consentement au total, gel des commissions, opérateurs actifs, journalisation et contrôle d'accès.
- Interface PSP, notifications HMAC locales, vérification de statut indépendante, capture comptable idempotente, consommation des réservations sur capture valide et traitement des captures tardives.
- Aucun prestataire commercial connecté ; mock non productif toujours en attente, succès simulés exclusivement par injection dans les tests. Aucune activation PAID_ESCROW.
- Correction du refus synchrone dans WalletService.read (CI #31). Nouvelle CI à confirmer.

# 0.3.0-alpha.35 — Portefeuilles Farmer et commissions

- Wallet USD/CDF, quatre compartiments comptables, mouvements propres au Farmer, consultations administratives RBAC.
- Commission fixe et/ou proportionnelle, versionnement et snapshots immuables par commande Farmer à l'initiation future du paiement ; aucun taux préchargé ni crédit artificiel.
- Correction additive du conflit d'alias OLD dans ledger_seal (CI #30). Tests unitaires et intégration PostgreSQL, nouvelle CI à confirmer.

# 0.3.0-alpha.34 — Ledger comptable à double entrée

- Plan de comptes par devise et périmètre, journal scellé et lignes immuables, références uniques et hash canonique d'idempotence.
- Équilibre débit/crédit obligatoire au niveau PostgreSQL, totaux transactionnels et protection des soldes, contrepassation exacte, consultation administrative avec MFA et RBAC.
- Aucun mouvement réel ni écriture manuelle via API. Tests unitaires et intégration PostgreSQL ; CI #29 réussie, nouvelle CI à confirmer.

# 0.3.0-alpha.33 — Confirmation OTP et incidents

- OTP de remise SMS 4 chiffres au destinataire historique, HMAC, expiration, renvois bornés et cinq tentatives cumulées ; verrouillage sans contournement administratif.
- Preuve de livraison, clôture DELIVERED et libération atomique du Rider, interdiction d'une nouvelle affectation. Incidents opérationnels et résolution motivée hors verrou OTP.
- Aucun paiement ni mouvement financier ajouté. CI #28 réussie, nouvelle CI à confirmer.

# 0.3.0-alpha.32 — Tracking GPS et ETA

- Historique GPS par mission à partir des mises à jour existantes, rétention 30 jours, cache Redis court, API privées Market/Rider/Admin et Socket.IO.
- Diffusion Market uniquement après départ vers destinataire, coordonnées arrondies ; vérification répétée session, rôle, propriété, statut financier et occupation.
- Adaptateur OSRM configurable, délai borné, aucun itinéraire ni ETA fictif si moteur absent ou en échec.
- Correction du contrôle déterministe des coordonnées du checkout multiproducteur (CI #27 : migrations et 238 tests unitaires réussis, 1 test PostgreSQL en échec). Nouvelle CI à vérifier.

# 0.3.0-alpha.31 — Collecte et livraison

- Cycle Rider jusqu'à AWAITING_OTP, transfert confirmé par Rider et Farmer, contrôles GPS, révisions et événements immuables.
- Occupation maintenue jusqu'à confirmation finale ; révocation/réaffectation interdites dès déclaration de prise en charge. Vue Market/Farmer/Admin enrichie sans divulgation des coordonnées Rider.
- Correction de syntaxe PL/pgSQL dans migration alpha.30 (CI #26 bloquée avant intégration PostgreSQL), tests de transitions et refus, nouvelle CI à confirmer.

# 0.3.0-alpha.30 — Affectation des missions Rider

- Registre des commandes prêtes, candidats KYC v2 disponibles et géolocalisés, affectation administrative et acceptation/refus Rider.
- Révocation et réaffectation atomiques, unicité des missions actives, occupation synchronisée, historique immuable et confidentialité.
- Garde PAID_ESCROW/READY maintenue ; tests unitaires et PostgreSQL de refus, éligibilité et isolation. CI #25 réussie ; nouvelle CI à confirmer.

# 0.3.0-alpha.29 — Préparation Farmer

- Statuts de préparation individuels, commandes à préparer, blocage motivé et reprise administrative ; historique append-only, révisions et rejeu idempotent.
- Double verrou de sécurité service/PostgreSQL : préparation et affectation conditionnées à PAID_ESCROW ; aucun paiement artificiel ni transition financière ajoutée.
- Tests de politique et refus sur PostgreSQL, validation positive de bout en bout dépendante du futur module financier. CI #24 réussie ; nouvelle CI à confirmer.

# 0.3.0-alpha.28 — Zones et frais de livraison

- Zones polygonales PostGIS administrables, priorité et révision, grilles versionnées par trajet/segment/devise, frais fixes et géodésiques avec bornes.
- Devis immuable par checkout, total consolidé, état DELIVERY_QUOTED, annulation/expiration groupées conservées, paiement désactivé.
- Contrôles de couverture, tests unitaires et PostgreSQL ; CI #23 précédente réussie, nouvelle CI à confirmer.

# 0.3.0-alpha.27 — Géolocalisation des commandes

- Fonctions PostGIS WGS84, index spatiaux des adresses, points Farmer et positions Rider ; modèle de lecture par snapshots de commande.
- Distance géodésique par commande Farmer, contrôle des coordonnées manquantes, endpoints logistiques privés, aucune distance routière ou ETA inventée.
- Tests unitaires et PostgreSQL, contrôle de confidentialité et stabilité des distances historiques. CI #22 précédente réussie ; nouvelle CI à confirmer.

# 0.3.0-alpha.26 — Checkout et commandes

- Checkout idempotent par client, révision panier et adresse, références KTC/KT, commandes séparées par Farmer et snapshots immuables.
- Réservation de stock atomique, annulation et expiration groupées, lecture privée Market/Farmer/Admin ; paiement et préparation désactivés tant que les frais et le PSP ne sont pas disponibles.
- Tests unitaires et PostgreSQL ; CI #21 précédente réussie, nouvelle CI à vérifier.

# 0.3.0-alpha.25 — Panier Market

- Panier persistant par client/segment/devise, conditionnements distincts, quantités absolues, révision optimiste et regroupement Farmer.
- Recalcul des paliers, stock cumulé, détection des versions tarifaires modifiées, réacceptation explicite ; contrôle KYC et B2B, masquage des produits indisponibles.
- Devis strict interne pour checkout, aucun débit ni réservation au panier. Migration et tests unitaires/PostgreSQL ; CI à confirmer.

# 0.3.0-alpha.24 — Favoris Market

- Favoris privés persistants par client et produit, communs B2C/B2B, mutations idempotentes, limite 500.
- Liste paginée avec offres par contexte, disponibilité/MOQ et éligibilité B2B distinctes ; masquage des détails des produits non publics, retrait toujours possible.
- Lecture groupée des états favoris, migration additive, tests de politique et intégration PostgreSQL. CI à confirmer.

# 0.3.0-alpha.23 — Recherche et accueil Market

- Recherche publique multi-termes insensible aux accents français, filtres d'offres, disponibilité par MOQ, pagination et tri déterministes.
- Accueil centralisé, recommandations éditoriales auditées, nouveautés, carousels ciblés et programmés. Popularité transactionnelle non disponible avant commandes.
- Index PostgreSQL trigrammes et tarifs, tests DTO et intégration réelle du catalogue. CI #18 précédente réussie ; nouvelle CI à confirmer.

# 0.3.0-alpha.22 — Conditionnements et tarification

- Identité tarifaire incluant la capacité, enregistrement groupé atomique, versions courantes indépendantes et audit.
- Devis groupé (devise et segment uniques), contrôle du stock cumulé par produit, offres avec minimum et maximum d'achat.
- Correction de la faute SQL dans la migration Admin (CI #17 : 191 tests unitaires réussis, migrations bloquées), normalisation du bloc DECLARE Farmer. Historique préproduction corrigé ; ne pas réécrire les migrations appliquées en production.
- Tests unitaires et intégration PostgreSQL étendue ; nouvelle CI à confirmer.

# 0.3.0-alpha.21 — Stocks et réservations transactionnelles

- Ajustements idempotents via requestId, liste Farmer, historique des réservations et seuils audités.
- Réservation atomique multi-produits dans transaction de commande, règlement idempotent, contrôle SQL différé du solde réservé, transitions terminales immuables.
- CI avec PostGIS et migrations réelles sur base jetable ; tests concurrence, rollback, expiration et KYC. Résultats à confirmer.

# 0.3.0-alpha.20 — Publication des produits

- Galerie de cinq images distinctes, brouillons, pause, publication explicite et modération motivée.
- Contrôle de conformité KYC courant lors de publication, visibilité commune catalogue/images/prix/réservations.
- Marqueur de conformité synchronisé transactionnellement par triggers PostgreSQL ; anciennes publications désactivées sans suppression de données.
- Tests unitaires et service simulé, CI et migrations réelles à vérifier.

# 0.3.0-alpha.19 — Catégories et unités de vente

- Catégories hiérarchiques (deux niveaux), ordre, description, image référencée et unités autorisées modifiables.
- Cageot ajouté au référentiel, contrôles des unités au produit, tarif et devis ; retrait interdit si unité utilisée.
- Migration additive préservant les identifiants et les unités historiques utilisées, tests unitaires et services simulés ; CI à confirmer.

# 0.3.0-alpha.18 — Mobile Money, WebP et KYC B2B

- Référentiel M-Pesa, Orange Money, Airtel Money avec logos administrables et compression WebP centralisée (originaux KYC préservés).
- Destinations de retrait vérifiées par mot de passe, OTP et revue manuelle du titulaire ; délai de protection, contrôles d'autorisation et invalidation.
- Complément documentaire B2B : justificatifs privés, examen individuel et verrouillage de l'approbation tarifaire.
- Aucun décaissement réel ni appel FlexPaie. CI et intégration réelle à confirmer.

# 0.3.0-alpha.17 — KYC multipièces

- Dossiers Farmer/Rider versionnés, liste de justificatifs selon profil, revue individuelle et décision motivée.
- Demande de complément, nouvelle soumission et historique ; contrôle de propriété des médias et téléchargement privé par document.
- Révalidation des dossiers historiques à pièce unique ; séparation de l'attestation Mobile Money.
- Tests unitaires et service simulé. CI et migrations réelles à confirmer. KYC documentaire B2B restant.

# 0.3.0-alpha.16 — Médias et Contabo S3

- Liaisons de photos de profil, images de catégories et carousels, affichage signé des images publiques publiées.
- Permissions, séparation KYC, quotas volumétriques et limites de transfert ; interdiction de supprimer les médias liés.
- Worker de rapprochement PENDING/DELETING, migration additive et tests simulés ; CI à confirmer.

# 0.3.0-alpha.15 — Profil Rider et opérations

- Répertoire complet et identité administrative protégée ; profil et véhicule distincts de la disponibilité.
- Zone attribuée par administration, état de disponibilité, dernière position déclarée horodatée et permission de consultation dédiée.
- Contrôles de conformité et de fraîcheur avant affectation future, arrêt du suivi hors service et réinitialisation lors d'une suspension ou modification de profil.
- Migration additive, tests de politique et documentation ; CI à confirmer. Le moteur de missions reste à développer.

# 0.3.0-alpha.14 — Profil Farmer et collecte

- Consultation de l'identité dès l'inscription et profil professionnel enrichi (description, ville, repère, instructions, GPS facultatif par paire).
- Dissociation de la configuration Mobile Money, préservation des données historiques et synchronisation d'identité.
- Répertoire incluant les producteurs inscrits sans profil complet ; révision KYC et invalidation des autorisations financières lors d'une modification.
- Helper d'instantané de collecte, tests de politique et service simulé, migration additive ; CI à confirmer.

# 0.3.0-alpha.13 — Organisations et éligibilité B2B

- Profil professionnel enrichi et types grossiste, détaillant, institution.
- Dossier versionné, soumission, file de revue, approbation/rejet/révocation avec motif et contrôle de requête obsolète.
- Contrôle d'éligibilité B2B dans le devis, invalidation sur modification, suspension ou changement de rôle.
- Migration additive ; approbations historiques à revoir, tests de politique, CI à confirmer.

# 0.3.0-alpha.12 — Profils et adresses Market

- Nom affiché modifiable, identité personnelle et email de contact facultatifs ; mise à jour non destructive et invalidation B2B si changement d'organisation.
- Carnet d'adresses enrichi : ville, commune, quartier, avenue/rue, parcelle, destinataire, téléphone et instructions. GPS facultatif par paire ; signalement des anciennes adresses incomplètes.
- Lecture individuelle, contrôles de propriété, adresse par défaut conservée et helper d'instantané de livraison pour le futur checkout.
- Migration additive, tests de politique et documentation. CI à confirmer.

# 0.3.0-alpha.11 — Users, RBAC et sessions

- Répertoire enrichi des identités, recherche et filtre de statut.
- Sessions avec métadonnées observées, activité, révocation individuelle et personnelle, droits distincts.
- Registre des connexions et échecs des quatre rôles, MFA et refresh rejoué. Aucun secret dans les réponses.
- Migration additive, tests de politique et d'appartenance de session, documentation. CI à confirmer.

# 0.3.0-alpha.10 — PIN financier et Twilio SMS

- Adaptateur Twilio Programmable Messaging HTTP, configuration Docker, limites globales et par destinataire, erreurs masquées.
- PIN Farmer indépendant, création/récupération avec mot de passe et OTP, changement et verrouillage.
- Autorisation de retrait à usage unique liée à la session, au montant, à la devise, à l'intention et à la destination ; consommation interne transactionnelle préparée.
- Protection de 24 h après récupération ou modification sensible du compte ; invalidation des autorisations. Aucun paiement réel.
- Migration additive, tests de politique et tests HTTP Twilio simulés.

# 0.3.0-alpha.9 — Sécurité du compte

- Changement de téléphone Market/Farmer avec secret actuel et double OTP, lié à la session et au numéro cible.
- Modification des secrets de connexion des quatre rôles, TOTP frais obligatoire pour Admin.
- Révocation des sessions, invalidation des challenges, prévention des doublons et audit des mutations.
- Migration additive, tests de politique, documentation. CI et intégration réelle à confirmer.

# 0.3.0-alpha.8 — Authentification Admin

- Provisionnement du premier super-admin par CLI, comptes secondaires par super-admin, activation email et enrôlement TOTP.
- Connexion mot de passe puis MFA, secret TOTP chiffré, protection anti-rejeu, sessions Admin de 8 h et garde MFA obligatoire.
- Récupération email sans suppression du MFA, révocation des sessions, audit, limites Redis et migration additive.
- Adaptateur Resend HTTP et configuration Docker ; envoi réel non testé. Tests unitaires ajoutés.

# 0.3.0-alpha.7 — Authentification Rider

- Provisionnement administratif avec permission riders.provision, matricule unique, identité initiale et audit.
- Activation et récupération distinctes par SMS ; aucun endpoint d'inscription publique.
- Mot de passe Argon2id, verrouillage, tickets à usage unique, révocation et refresh limité au rôle.
- Migration additive, reprise explicite des comptes Rider existants, tests de politique et documentation.
- Accès Admin, fournisseur SMS réel et tests PostgreSQL à compléter.

# 0.3.0-alpha.6 — Authentification Farmer

- Inscription autonome avec identité initiale, OTP et mot de passe Argon2id.
- Récupération par SMS, scopes distincts, limite de tentatives, tickets à usage unique et révocation des sessions.
- Refresh et routes d'identité séparés Market/Farmer ; invalidation des identifiants Farmer lors d'un changement de rôle.
- Migration additive, tests de politiques et documentation. SMS réel et tests d'intégration PostgreSQL à compléter.

# 0.3.0-alpha.5 — Alignement parcours Market

- Inscription avec nom affiché et profil acheteur créé atomiquement.
- Récupération du PIN par SMS avec scopes et ticket distincts, révocation des sessions et audit.
- Routes Market explicites et restriction de la connexion PIN aux acheteurs ; autres parcours en attente.
- Migration additive et feuille de route 50 étapes.
- Publication GitHub effectuée ; Backend CI #1 réussie.

## 0.3.0-alpha.4
- Tarifs B2C/B2B par devise et unité, paliers, historique, devis exact et éligibilité administrative B2B.
- Intégration catalogue, contrôle des stocks, migration et tests de politique.
- Validation runtime en attente.

## 0.3.0-alpha.3
- Stocks physiques et réservés, seuils, mouvements immuables, réservations internes et expiration périodique.
- API producteur et administration, migration SQL, tests de politique.
- Validation runtime et concurrence PostgreSQL en attente.

## 0.3.0-alpha.1
- Stockage S3 privé, upload, URL signées, suppression des médias hors KYC.
- Vérification de propriété des pièces KYC et journalisation de leur consultation.
- Validation runtime et intégration Contabo en attente.

# v0.2.0-alpha.4

- Profils producteurs/livreurs, dossiers KYC versionnés, décisions administratives et permissions.
- Migration partenaires et KYC ; invalidation des validations lors des modifications.
- Vérification documentaire et opérateur non intégrées ; validation runtime en attente.

# v0.2.0-alpha.3

- Profils acheteurs B2C/B2B, établissements HORECA, préférences linguistiques.
- Adresses géolocalisées, adresse par défaut, lecture administrative protégée.
- Migration PostGIS et tests de politique; validation intégrée en attente.

# v0.2.0-alpha.2

- Gestion administrative des utilisateurs, RBAC granulaire, révocation de sessions et audit des accès.
- Script serveur de création du premier super-administrateur.
- Tests unitaires de la politique RBAC rédigés. Compilation et tests intégrés en attente.

# Changelog

## 0.1.0 (socle non validé)
- Structure NestJS et configuration d'environnement.
- PostgreSQL/PostGIS, Redis, worker BullMQ d'infrastructure.
- Health endpoints, Swagger, validation et journalisation.
- Docker Compose, CI et tests initiaux.

## 0.2.0-alpha.1
- Auth enrollment OTP, PIN login, rotating refresh tokens, session revocation and rate limiting.
- Database migration for users, enrollments, sessions and login attempts.
- SMS abstraction only; production delivery and full integration tests pending.

## 0.3.0-alpha.2 — Catalogue
- Catégories à deux niveaux, unités, produits producteurs, galeries et publication.
- Catalogue public filtré, modération et permissions administratives.
- Protection des médias référencés contre la suppression.
- Prix et stocks reportés aux étapes suivantes. Tests d'intégration non exécutés.
