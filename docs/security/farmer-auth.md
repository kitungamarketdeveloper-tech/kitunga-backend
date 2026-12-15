# Authentification Farmer (alpha.6)

Référence : KITUNGA MARKET — Farmer.pdf, pages 7–12. Préfixe /api/v1/auth/farmer.

| Méthode | Route | Corps |
|---|---|---|
| POST | /otp/request | phone |
| POST | /otp/verify | phone, otp |
| POST | /enroll | phone, ticket, password, firstName, lastName, farmName |
| POST | /login | phone, password |
| POST | /password/recovery/request | phone |
| POST | /password/recovery/verify | phone, otp |
| POST | /password/recovery/reset | phone, ticket, password |
| POST | /refresh | refreshToken |
| POST | /logout | Bearer |
| GET | /me | Bearer |

Le frontend vérifie la confirmation du mot de passe avant l'envoi. Mot de passe 8 à 128 caractères (politique provisoire). Le téléphone est unique globalement. OTP 4 chiffres, 5 minutes, 5 erreurs puis verrouillage 15 minutes ; renvoi soumis aux limites Redis, ne remet pas à zéro les erreurs. Ticket opaque de 5 minutes, consommé dans une transaction. Le PIN financier n'est pas encore disponible ; le champ pinHash hérité est rempli par un hash aléatoire inutilisable pour la connexion Market. Les secrets sont hachés avec pepper + Argon2id. Les sessions utilisent les JWT et refresh rotatifs communs, mais le refresh est limité au rôle de l'application.

L'inscription crée une identité initiale, sans inventer d'adresse, de coordonnées ni de destination Mobile Money. Le profil professionnel détaillé et KYC sont à compléter via les routes partenaires existantes ; /me préfère le profil complet lorsque présent. Les Farmer hérités peuvent définir leur mot de passe par récupération SMS. Le changement du numéro, PIN financier, Rider et Admin sont reportés aux étapes suivantes. Les comptes restent mono-rôle. La migration ne détruit aucun compte existant.

SMS : mock uniquement en tests, aucun code dans les réponses ou les logs ; fournisseur réel à intégrer. Les tests unitaires ne démontrent pas la concurrence réelle de PostgreSQL, ni la livraison SMS. Ne pas déployer en production à ce stade.
