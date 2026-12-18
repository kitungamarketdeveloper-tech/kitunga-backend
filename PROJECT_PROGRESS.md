# Avancement — Lot B continuité de service

Date : 2026-12-18. Branche `cursor/ops-continuity-47c9`, base `main` (SHA `280fc24`, PR #8 audit dépendances fusionnée). La PR #9 (`ops/postgres-backup-restore`) n’est **pas** fusionnée.

## État du lot

| Livrable | État |
|---|---|
| Dump PostgreSQL chiffré age + restore isolé | Fait (`scripts/backup-postgres.sh`, `scripts/check-postgres-restore.sh`) |
| Drill CI synthétique | Fait (`.github/workflows/recovery-drill.yml`) |
| Upload `.age` vers bucket S3 dédié Contabo | Fait (`scripts/upload-backup-s3.sh`, `aws s3 cp`) |
| Rétention locale 14 jours | Fait (`scripts/retain-backups.sh`) ; lifecycle S3 documenté, non appliqué dans le compte |
| Procédure objets S3 (médias / KYC) | Documentée dans `docs/deployment/backup-restore.md` |
| Rollback image Dokploy | Documenté (`docs/deployment/rollback.md`) ; interdit `down -v` |
| Portes de recette v1.0 | Reprises de `origin/docs/v1-release-gates` et enrichies |
| Dokploy + `.env.production.example` | Mis à jour (pointeurs backup, rollback, healthchecks, `PAYMENT_PROVIDER=disabled`) |
| Paiements | Non activés (`PAYMENT_PROVIDER=disabled`) |
| `dependency-audit.yml` / `package.json` | Non modifiés |

## Audit résumé

- **PR #9** : contient le socle dump/restore + drill, mais n’est pas fusionnée (consigne Lot B). Seuls les quatre fichiers propres ont été repris par contenu, puis enrichis. Aucun cherry-pick de `package.json` ni de workflow d’audit.
- **PR #8** : déjà sur `main` (audit pnpm, overrides Prisma). Le Lot B ne la casse pas.
- **PR #10** (`docs/v1-release-gates`) : le fichier `release-gates.md` est repris ici pour que la continuité de service soit autonome ; la PR #10 peut rester ouverte ou être close après revue.
- Scripts : `set -euo pipefail`, `umask 077`, refus de `xtrace`, pas de secret en argument CLI, bucket backup distinct des buckets applicatifs.
- Restore : conteneur PostGIS `--network none`, mot de passe jetable, volumes anonymes détruits uniquement pour ce conteneur.
- CI `down -v` : limité aux stacks jetables (ce drill et `ci.yml`).

## Blocages externes

Ces points ne peuvent pas être levés dans le dépôt :

1. **VPS / Dokploy** — hôte réel, cron, paquets `age` et AWS CLI, répertoire `BACKUP_DIR` hors dépôt, réseau vers Contabo.
2. **Clés age** — génération d’un couple, publication du recipient sur l’hôte, conservation hors ligne de l’identité privée, second exemplaire sécurisé.
3. **Bucket Contabo de sauvegarde** — création d’un bucket privé distinct de `S3_MEDIA_BUCKET` et `S3_KYC_BUCKET`, plus buckets de secours médias/KYC, clés IAM limitées, règle de lifecycle 14–30 jours.
4. **RPO/RTO et essai métier** — valeurs approuvées, restore sur données de recette (comptes, commandes, références médias), rollback d’image testé sur le projet Dokploy.
5. **Drill Docker local de cet agent** — Docker / age absents de l’environnement d’exécution ; `bash -n` est exécuté ici, le drill synthétique tourne en GitHub Actions.

## Hors périmètre (volontaire)

- Fusion de la PR #9.
- Activation d’un PSP.
- Modification de `dependency-audit.yml` ou des dépendances npm.
- Force-push sur `main`.
