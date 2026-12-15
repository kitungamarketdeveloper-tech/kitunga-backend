# Authentification Market — étape 04/50

Référence : KITUNGA MARKET — Market-1.pdf, pages 7–11. Les parcours Farmer/Rider (mot de passe) et Admin (e-mail/MFA) sont à implémenter séparément.

Toutes les routes ci-dessous sont préfixées par `/api/v1/auth/market` ; l'ancien préfixe `/api/v1/auth` reste un alias provisoire pour Market.

| Méthode | Route | Corps / résultat |
|---|---|---|
| POST | /otp/request | phone ; 202, renvoi possible dans les limites |
| POST | /otp/verify | phone, otp ; ticket à usage unique |
| POST | /enroll | phone, pin, ticket, displayName ; crée compte et profil dans une transaction |
| POST | /login | phone, pin ; tokens |
| POST | /pin/recovery/request | phone ; 202 générique si fournisseur activé |
| POST | /pin/recovery/verify | phone, otp ; ticket de récupération |
| POST | /pin/recovery/reset | phone, pin, ticket ; 204, reconnexion nécessaire |
| POST | /refresh | refreshToken |
| POST | /logout | JWT |
| GET | /me | JWT |

Le frontend collecte le nom affiché, le téléphone et la confirmation du PIN avant l'OTP. Le PIN et le nom sont transmis à la finalisation de l'inscription après vérification SMS. Le nom affiché n'est pas arbitrairement découpé en nom/prénom. Les anciens profils sont migrés sans perte des champs existants.

Récupération : OTP de quatre chiffres, validité cinq minutes, cinq échecs puis blocage de quinze minutes ; renvoi limité à trois par cinq minutes par numéro et préserve les échecs avant blocage. Ticket aléatoire 256 bits valable cinq minutes, scopes HMAC indépendants de l'inscription et liés au téléphone. Le reset vérifie le compte actif et son identité, consomme le ticket, change le PIN Argon2id, révoque les sessions, efface les tentatives de connexion et inscrit une trace d'audit, dans une même transaction. Les changements administratifs de rôle ou suspensions invalident les défis. Le SMS simulé est réservé aux tests, le vrai fournisseur reste à intégrer.

**Transition alpha :** seul CUSTOMER peut ouvrir ou renouveler une session PIN. La migration révoque les sessions non-CUSTOMER existantes. Les anciens comptes professionnels et administratifs ne sont pas supprimés, mais n'ont plus de connexion opérationnelle avant les étapes 05–07. Ne pas déployer cette version comme une mise à jour de production ; l'ancien bootstrap Admin ne permet pas une connexion à cette version. Aucun code de récupération n'est exposé dans les réponses HTTP. La récupération complète des autres rôles, le changement de téléphone et l'édition des informations personnelles sont prévus aux étapes 08 et 11.

Tests locaux : politique pure et primitives cryptographiques ; tests NestJS/Prisma/PostgreSQL/Redis à exécuter dès que les dépendances sont disponibles. Les contrôles d'envoi/réception et de concurrence nécessitent des tests d'intégration. Les échecs de transport SMS invalident le défi correspondant sans dévoiler l'existence du compte ; une supervision d'envoi est à intégrer avec le fournisseur.
