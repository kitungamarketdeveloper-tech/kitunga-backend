# Authentification Rider — alpha.7

Référence : KITUNGA MARKET — Rider.pdf, pages 6–9. Pas d'inscription autonome. Le terme employé dans les écrans ne tranche pas le statut juridique du livreur.

POST /api/v1/admin/riders/provision : permission riders.provision, phone, firstName, lastName, employeeCode, reason. Le numéro et le matricule sont uniques. Aucun mot de passe ni OTP n'est communiqué à l'administrateur. Un ancien compte actif déjà de rôle RIDER sans identité peut être provisionné ; les comptes d'autres rôles ne peuvent pas être convertis par cette API. La modification générique du rôle vers/depuis RIDER est interdite. Utiliser la suspension pour désactiver un compte. Une identité initiale ne vaut pas KYC, disponibilité ou autorisation de mission ; ces étapes seront intégrées ultérieurement.

Routes /api/v1/auth/rider :
- POST /activation/request (phone)
- POST /activation/verify (phone, otp)
- POST /activation/complete (phone, ticket, password)
- POST /login (phone, password)
- POST /password/recovery/request (phone)
- POST /password/recovery/verify (phone, otp)
- POST /password/recovery/reset (phone, ticket, password)
- POST /refresh (refreshToken)
- POST /logout (Bearer)
- GET /me (Bearer)

L'écran de première activation réutilise la vérification SMS et la saisie d'un nouveau mot de passe. Il faut se connecter ensuite ; aucune session avant activation. L'administrateur crée le compte, puis invite le Rider à lancer l'activation depuis son téléphone ; aucune invitation SMS automatique pour le moment. Activation et récupération utilisent des scopes HMAC différents. OTP quatre chiffres valable cinq minutes, cinq erreurs puis verrouillage de quinze minutes, ticket opaque cinq minutes à usage unique. Mot de passe de 8 à 128 caractères (politique provisoire). Les secrets restent côté serveur. L'activation et la récupération révoquent les sessions précédentes.

Les comptes hérités Rider doivent être provisionnés explicitement ; leurs anciens mots de passe et sessions sont invalidés par migration. Matricule saisi par Admin (décision provisoire). Le profil initial est distinct du profil partenaire complet. L'API de provisionnement est codée mais ne pourra pas être utilisée normalement avant l'étape 07 Admin Auth. SMS réel non intégré ; mock de test seulement. CI ne remplace pas les tests de concurrence PostgreSQL ni de livraison SMS. Ne pas déployer en production.
