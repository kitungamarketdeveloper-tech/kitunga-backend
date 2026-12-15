# Sécurité du compte — alpha.9

Routes authentifiées, préfixe /api/v1/auth/account.

| Méthode | Route | Corps |
|---|---|---|
| POST | /phone/change/request | newPhone, currentSecret |
| POST | /phone/change/confirm | changeId, newPhone, currentSecret, oldCode, newCode |
| POST | /credential/change | currentSecret, newSecret, mfaCode (Admin uniquement) |

## Changement de téléphone

Market et Farmer seulement. Le Rider est provisionné par Kitunga : changement de téléphone sous contrôle administratif à définir, pas de contournement public. Admin utilise l'email de connexion ; changement d'email/téléphone administratif hors périmètre. Le compte doit être actif, la session valide, le PIN/mot de passe correct, le nouveau numéro libre. Deux OTP distincts de quatre chiffres (ancien et nouveau numéro), valables cinq minutes, liés à une demande et à la session. Cinq erreurs puis verrouillage quinze minutes, renvois limités et sans remise à zéro des erreurs. La réponse request contient changeId et expiresIn, pas les codes. Une défaillance d'envoi invalide la demande. Confirmation atomique sous verrous admin/numéros/session et contrôle de l'unicité. Le PIN Market est re-haché pour le nouveau numéro (le scope historique dépend du téléphone), le mot de passe Farmer reste lié à l'identifiant utilisateur.

Tous les challenges concernés et sessions sont invalidés. Le client doit se reconnecter avec le nouveau numéro. Le numéro de retrait Mobile Money, les contacts des adresses et les instantanés historiques ne sont pas modifiés. Aucun numéro complet dans le nouvel événement d'audit. Perte de l'ancien numéro : procédure de support avec contrôle d'identité à définir ; aucune récupération automatique à partir du seul nouveau numéro.

## Modification des identifiants

Market : PIN quatre chiffres ; Farmer et Rider : mot de passe 8–128 ; Admin : mot de passe 12–128 et nouveau TOTP non rejoué. Le secret courant est vérifié, le nouveau doit être différent. Limites Redis par compte et IP. Révocation de toutes les sessions, même la session initiatrice. La récupération des identifiants oubliés reste sur les endpoints dédiés des étapes 04–07. Le PIN financier n'est pas couvert.

Tests de politique et validation DTO inclus. SMS réel, concurrence PostgreSQL, récupération après perte de téléphone/TOTP et tests d'intégration complets restent nécessaires avant production.
