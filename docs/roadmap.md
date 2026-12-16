# Roadmap backend révisée — 50 étapes

Référentiels : CONT-KIT-001.pdf et parcours KITUNGA MARKET Admin, Market-1, Farmer, Rider. Le code déjà rédigé reste à valider en exécution. Les divergences contractuelles (authentification, statut Rider, OTP, collecte) restent à arbitrer ; paiement CinetPay ou FlexPaie à choisir. Aucun changement au backoffice.

| Étapes | Travaux | État |
|---|---|---|
| 01–03 | Fondations NestJS, PostgreSQL/PostGIS, Redis, Docker, configuration | Code existant |
| 04 | Auth Market : inscription, PIN et récupération | Amendement alpha.5 rédigé |
| 05 | Auth Farmer : téléphone/mot de passe, inscription SMS, récupération | Implémenté alpha.6, Backend CI #2 réussie |
| 06 | Auth Rider : provisionnement administratif, activation et récupération SMS | Implémenté alpha.7, Backend CI #3 réussie |
| 07 | Auth Admin/MFA/Email | Implémenté alpha.8, Backend CI #4 réussie |
| 08 | Récupération, changement de téléphone Market/Farmer et changement des secrets | Implémenté alpha.9, Backend CI #5 réussie |
| 09 | PIN financier Farmer et adaptateur SMS Twilio | Implémenté alpha.10, Backend CI #6 réussie |
| 10 | Users/RBAC/sessions, registre de connexion | Implémenté alpha.11, Backend CI #7 réussie |
| 11 | Profils acheteurs, contacts et adresses de livraison | Implémenté alpha.12, Backend CI #8 réussie |
| 12 | Organisations et éligibilité B2B | Implémenté alpha.13, Backend CI #9 réussie |
| 13 | Profil Farmer et lieu de collecte | Implémenté alpha.14, Backend CI #10 réussie |
| 14 | Profils Rider, disponibilité et localisation | Implémenté alpha.15, Backend CI #11 réussie |
| 15 | Media, Contabo S3, liaisons et nettoyage | Implémenté alpha.16, Backend CI #12 réussie |
| 16 | KYC multipièces Farmer/Rider et compléments | Farmer/Rider alpha.17, CI #13 réussie ; complément B2B alpha.18, CI #14 réussie |
| 17 | Destinations de reversement Mobile Money, logos et WebP | Implémenté alpha.18, CI #14 réussie |
| 18 | Catégories, sous-catégories et unités autorisées | Implémenté alpha.19, CI #15 réussie |
| 19 | Catalogue, galerie et publication KYC | Implémenté alpha.20, CI #16 réussie |
| 20 | Stock, ajustements idempotents et réservations transactionnelles | Implémenté alpha.21 ; CI #17 : migration Admin bloquante corrigée alpha.22, migrations et tests PostgreSQL validés par CI #18 |
| 21 | Conditionnements multiples, tarifs et devis groupés | Implémenté alpha.22, CI #18 réussie |
| 22 | Recherche, filtres et accueil Market | Implémenté alpha.23, CI #19 réussie ; popularité transactionnelle à compléter après commandes |
| 23 | Favoris Market par compte | Implémenté alpha.24, CI #20 réussie |
| 24 | Panier persistant, contexte, révision et devis | Implémenté alpha.25, CI #21 réussie |
| 25 | Checkout et commandes multiproducteurs | Implémenté alpha.26, CI #22 réussie ; frais, paiement et orchestration logistique ultérieurs |
| 26 | Géolocalisation, lieux de collecte et livraison, distances PostGIS | Implémenté alpha.27, CI #23 réussie ; itinéraires routiers et ETA ultérieurs |
| 27 | Zones et frais de livraison | Implémenté alpha.28, CI #24 réussie ; prix géodésique provisoire, paiement désactivé |
| 28 | Préparation Farmer, incidents et historique | Implémenté alpha.29, CI #25 réussie ; activation conditionnée au séquestre réel (étapes 33–36) |
| 29 | Affectation des missions Rider, proximité et réaffectation | Implémenté alpha.30, CI #26 : typecheck/tests OK, migration SQL corrigée alpha.31 et validée par CI #27 ; activation conditionnée à PAID_ESCROW |
| 30 | Collecte et livraison, double confirmation, arrivée GPS | Implémenté alpha.31, CI #27 : migrations et 238 tests unitaires OK, 1 test PostgreSQL en échec (ordre de validation des coordonnées), correction alpha.32 validée par CI #28 ; confirmation finale OTP et séquestre ultérieurs |
| 31 | Tracking GPS, WebSocket, historique et ETA OSRM | Implémenté alpha.32, CI #28 réussie ; OSRM privé à configurer et recette terrain restante |
| 32 | Confirmation OTP, preuve de livraison et incidents | Implémenté alpha.33, CI #29 réussie ; activation conditionnée au séquestre réel |
| 33 | Ledger comptable à double entrée, comptes et journal immuable | Implémenté alpha.34, CI #30 : migrations et tests unitaires OK, contrepassation PostgreSQL en échec ; correctif de contrepassation alpha.35 validé dans CI #31 ; aucun flux financier réel activé |
| 34 | Portefeuilles Farmer et commissions versionnées | Implémenté alpha.35, CI #31 : migrations et 265 tests unitaires réussis, 18/19 tests PostgreSQL ; refus synchrone dans test wallet corrigé alpha.36, CI #32 réussie ; gel avant paiement et alimentation réelle aux étapes 35–36 |
| 35 | Cycle de paiement, notifications signées et vérification PSP, capture ledger | Implémenté alpha.36, adaptateur mock non productif uniquement ; PSP réel à sélectionner et homologuer, CI #32 réussie |
| 36 | Séquestre par commande, libération OTP et blocage | Implémenté alpha.37, CI #33 réussie ; paiement réel non activé |
| 37 | Retraits Farmer, PIN, réservations et remboursements de captures tardives | Implémenté alpha.38, CI #34 réussie ; adaptateur mock uniquement, litiges et remboursements après allocation à l'étape 41 |
| 38 | Rapprochement PSP, relevés normalisés, contrôles et interrogations périodiques | Implémenté alpha.39, CI #35 échec du scellement ; correctif alpha.40 à vérifier ; connecteur de relevés commercial et rapprochement bancaire restant |
| 39 | Forfaits Rider et acquisition comptable | Implémenté alpha.40, CI à vérifier |
| 40 | Règlement Rider documenté | Implémenté alpha.41, CI à vérifier |
| 41–42 | Litiges et avis vérifiés | CI #38 et #39 réussies. Exécution financière des litiges incomplète |
| 43 | Tickets d’assistance | Alpha.44, CI #40 réussie |
| 44 | Notifications internes | Alpha.45, CI #41 réussie |
| 45 | Alertes administratives | Alpha.46, CI #42 réussie |
| 46 | Tableaux de bord Admin, Farmer et Rider | Alpha.47, CI #44 réussie |
| 47 | Registres, rapports, paramètres et recherche | Alpha.48, CI #45 réussie |
| 48 | Audit et traçabilité | Alpha.49, validation en cours |
| 49–50 | Tests, performances, sécurité, Dokploy, sauvegardes et recette | À faire |

Prochaine étape 49 — Tests, performances et sécurité. Le backend doit être stabilisé avant le backoffice. Les tests complets restent requis pour toutes les étapes.
