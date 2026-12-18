# Authentification Admin — alpha.8

Référence parcours Admin : écrans d'accès et code de sécurité. Choix technique : TOTP 6 chiffres, 30 secondes, fenêtre +/- 1 pas, anti-rejeu persistant, secret aléatoire 160 bits chiffré AES-256-GCM avec clé dérivée d'AUTH_PEPPER et AAD userId. Ne pas modifier AUTH_PEPPER sans procédure de migration des secrets. Le téléphone reste obligatoire au provisionnement pour compatibilité avec le modèle User, mais n'est pas un identifiant de connexion Admin.

## Bootstrap

Après migration, dans un shell serveur autorisé, fournir BOOTSTRAP_ADMIN_PHONE, BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_FIRST_NAME, BOOTSTRAP_ADMIN_LAST_NAME puis exécuter node dist/scripts/bootstrap-admin.js. Aucun mot de passe dans les variables, aucune identité par défaut. Un super-admin hérité non provisionné peut être repris uniquement avec son téléphone existant. Le script refuse un deuxième bootstrap. Les administrateurs secondaires sont créés via POST /api/v1/admin/accounts/provision (super-admin uniquement, téléphone, email, nom, prénom, raison). Le rôle ne peut être obtenu via une modification générique. L'administrateur secondaire n'a aucun droit sans attribution.

## Routes /api/v1/auth/admin

| Méthode | Route | Corps |
|---|---|---|
| POST | /activation/request | email |
| POST | /activation/verify | email, code |
| POST | /activation/mfa/setup | email, ticket |
| POST | /activation/complete | email, ticket, password, code |
| POST | /login | email, password |
| POST | /mfa/verify | email, ticket, code |
| POST | /mfa/recovery | email, password, code |
| POST | /password/recovery/request | email |
| POST | /password/recovery/verify | email, code |
| POST | /password/recovery/reset | email, ticket, password |
| POST | /refresh | refreshToken |
| POST | /logout | Bearer |
| GET | /me | Bearer |

Activation : demande et vérification email, configuration TOTP (URI otpauth/secret à afficher uniquement durant l'enrôlement), confirmation avec code TOTP et mot de passe. La réponse 200 de `/activation/complete` contient `{recoveryCodes: string[]}` **une seule fois** — dix codes `XXXX-XXXX` (hexadécimal). Ils ne sont plus jamais renvoyés. Le frontend doit les afficher pour copie hors ligne puis les oublier. Les codes sont stockés uniquement en HMAC-SHA256 (`digest` pepper, scope `admin:recovery:<userId>`). Le frontend génère localement le QR et ne transmet jamais le secret à un service tiers. Aucun JWT avant vérification MFA de la connexion. Le premier code TOTP utilisé à l'activation ne peut être réutilisé pour la connexion ; attendre le code suivant. Mot de passe 12–128 caractères (politique provisoire), Argon2id + pepper. Code email et ticket 5 minutes, 5 erreurs puis verrouillage 15 minutes. Limites Redis IP/identifiant.

Mot de passe oublié : vérification email, nouveau mot de passe, révocation des sessions ; le secret TOTP et le compteur anti-rejeu sont préservés. La perte du dispositif TOTP n'est **pas** récupérable par simple email.

## Perte du TOTP — codes de récupération

`POST /mfa/recovery` accepte email, mot de passe et un code unused `XXXX-XXXX`. Vérifications : mot de passe Argon2id, consommation d'un seul code (comparaison HMAC en temps constant sur tous les codes unused), invalidation de `totpEncrypted` et `lastTotpStep`, révocation de toutes les sessions, audit `ADMIN_MFA_RECOVERY`. Un challenge `MFA_RESET` est créé et la réponse 200 renvoie `{ticket, expiresIn}` pour le re-setup TOTP.

Un administrateur déjà activé, avec mot de passe, mais sans TOTP (état post-recovery) n'est pas éligible à `LOGIN` ni à la récupération de mot de passe email. Il peut appeler `/activation/mfa/setup` puis `/activation/complete` avec le ticket `MFA_RESET`. Complete vérifie le mot de passe existant (sans le remplacer), enregistre le nouveau secret TOTP, invalide les codes unused restants, émet un **nouveau** jeu de dix codes (à nouveau une seule fois) et journalise `ADMIN_MFA_REENROLLED`. Si le ticket expire avant le complete, un autre code unused peut relancer `/mfa/recovery`. Le dernier code consommé sans complete laisse le compte sans TOTP : conserver les codes hors ligne.

JWT d'accès 15 min, session Admin maximum 8 h non prolongeable par refresh. Les gardes refusent toute session ADMIN dépourvue de preuve MFA. Toute opération d'administration continue d'exiger le RBAC.

## Email

EMAIL_PROVIDER=disabled|mock|resend, RESEND_API_KEY, EMAIL_FROM. Mock interdit en production. Adaptateur HTTPS POST https://api.resend.com/emails avec timeout 10 s. Domaine expéditeur vérifié et clé d'envoi requise. Aucun envoi réel testé. L'activation par email n'envoie pas automatiquement de message au provisionnement ; le titulaire lance la demande. Le code est envoyé par email et n'apparaît pas dans les réponses. Aucun secret n'est à committer.

Tests d'intégration PostgreSQL/Redis, envoi réel, audit de sécurité et recette restent nécessaires.
