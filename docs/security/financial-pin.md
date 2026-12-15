# PIN financier Farmer et Twilio — alpha.10

## Twilio SMS
L'adaptateur SmsSender commun utilise POST https://api.twilio.com/2010-04-01/Accounts/{AccountSid}/Messages.json, Basic Auth, formulaire To/Body/ValidityPeriod et MessagingServiceSid ou From. Voir https://www.twilio.com/docs/messaging/api/message-resource et https://www.twilio.com/docs/usage/requests-to-twilio. Il conserve la génération locale des OTP quatre chiffres. Le fournisseur ne vérifie pas les OTP. Configuration :

- SMS_PROVIDER=twilio
- TWILIO_ACCOUNT_SID=AC...
- TWILIO_API_KEY_SID=SK... et TWILIO_API_KEY_SECRET (recommandés), OU TWILIO_AUTH_TOKEN (laisser la paire API vide).
- TWILIO_MESSAGING_SERVICE_SID=MG... OU TWILIO_FROM_NUMBER au format E.164.
- Aucun identifiant réel dans le dépôt. Mock réservé aux environnements non production, disabled sans configuration.
- Vérifier les permissions géographiques RDC, le compte et l'expéditeur autorisé. Envoi accepté par Twilio ne signifie pas livraison au téléphone. Timeout 10 s, pas de retry automatique, erreurs génériques, validité 300 s, limites Redis partagées (6 SMS/5 min/destinataire et 200/min global, ajustement futur). Aucun SMS réel exécuté ; tests HTTP simulés. Callback de livraison et supervision à intégrer étape 45.

## API /api/v1/farmers/me/financial-pin
GET / : état configuré, verrouillage, protection.
POST /verification/request : purpose SETUP ou RECOVERY, password.
POST /verification/confirm : purpose, password, otp, newPin.
POST /change : password, currentPin, newPin.
POST /authorize : pin, intentId UUID, destinationId UUID, amountMinor entier positif sous forme de chaîne (centièmes de USD/CDF comme Pricing), currency USD/CDF.

PIN 4 chiffres, HMAC avec scope financier puis Argon2id ; jamais utilisé pour la connexion. Création et récupération exigent session Farmer active, mot de passe et OTP SMS lié au compte/numéro/session/usage. 5 erreurs OTP ou PIN puis verrouillage 15 min ; les renvois conservent les erreurs. Récupération impose une protection 24 h. Changement avec PIN courant et mot de passe conserve une protection existante. Les changements de numéro/mot de passe et la récupération du mot de passe invalident les demandes et autorisations et imposent 24 h de protection si le PIN existe. Suspension/révocation administrative invalide les autorisations en attente ; changement de rôle supprime l'ancien PIN. La déconnexion ou la révocation rend toute autorisation de la session inutilisable.

Authorize produit un secret opaque de 120 s pour un montant exact, devise, intention et destination. Une seule autorisation non consommée par producteur à la fois. Le hash seul est stocké. Le service expose consumeInTransaction uniquement côté serveur : contrôle compte/session, protection et liaison exacte, mise à jour atomique consumedAt. Le futur retrait devra appeler ce service dans la même transaction que la réservation du solde, avant les verrous portefeuille. Les identifiants d'intention/destination ne sont PAS encore vérifiés contre un registre métier, car destinations, ledger et payouts n'existent pas. Une autorisation n'est ni une demande de retrait ni une garantie d'éligibilité ; aucun endpoint public de consommation ou décaissement. Le module de retrait devra vérifier KYC, destination vérifiée, frais, solde, montant total débité, unicité de l'intention, idempotence et état financier avant toute exécution. Tests PostgreSQL/Redis, politique de récupération et délai de protection à valider avant recette.

Alpha.18 : authorize et consumeInTransaction contrôlent également destination VERIFIED appartenant au producteur, opérateur actif, révision de profil et KYC courant, délai de protection expiré. Le registre métier des intentions de retrait et la réservation des fonds restent à développer.
