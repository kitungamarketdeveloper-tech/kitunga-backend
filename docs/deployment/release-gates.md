# Recette v1.0 — portes de validation

Aucune mise en production automatique. Conserver `PAYMENT_PROVIDER=disabled` jusqu’à validation du prestataire et des rapprochements. Les procédures d’exploitation associées sont [backup-restore](backup-restore.md), [rollback](rollback.md) et [dokploy](dokploy.md). Le drill CI `.github/workflows/recovery-drill.yml` prouve un dump synthétique ; il ne remplace pas un essai sur données de recette.

| Porte | Preuve attendue |
|---|---|
| Backend | CI et audit sur le SHA déployé |
| Admin | CI et audit sur le SHA déployé |
| PostgreSQL | restauration chiffrée réussie, copie distante sur bucket dédié, contrôle métier |
| Redis/BullMQ | reprise des tâches et rapprochement après interruption, volume conservé |
| S3 | objets privés, WebP, KYC, restauration vers buckets de recette et références cohérentes |
| Auth | MFA admin, révocation, SMS Twilio et email Resend réels |
| Paiements | sandbox prestataire, signatures, idempotence, remboursements et rapprochement — **non ouvert** tant que `PAYMENT_PROVIDER=disabled` |
| Google | clés restreintes, facturation, carte et itinéraires réels |
| Supervision | mesure SSE/REST en recette, reconnexion, charge représentative |
| Mobiles | parcours Market, Farmer et Rider sur appareils réels |
| Exploitation | alertes, rétention locale 14 jours + lifecycle S3, RPO/RTO approuvés, rollback image testé sans `down -v` |

Consigner pour chaque porte le SHA, environnement, date, opérateur, résultat et référence de preuve. Aucun secret, cookie ou donnée personnelle dans le registre. Un contrôle non exécuté reste non validé. Les écarts de trajet globaux nécessitent une politique de conservation des itinéraires compatible avec les conditions Google et des seuils métier approuvés.

Déployer d’abord en recette isolée, avec données synthétiques et comptes de test. Ne pas ouvrir les paiements commerciaux ni publier les applications avant validation des portes. Les procédures de sauvegarde et de restauration doivent couvrir les objets S3 et les tâches en plus de la base SQL. La PR #9 (`ops/postgres-backup-restore`) n’est pas fusionnée : le socle d’exploitation de ce dépôt reprend uniquement ses scripts et sa doc, sans `package.json` ni `dependency-audit.yml`.
