# Sauvegarde et restauration

Exécuter depuis le répertoire Compose sur un hôte autorisé disposant de Bash, Docker Compose, age, OpenSSL et, pour la copie distante, AWS CLI. Les variables `BACKUP_*` sont lues uniquement par les scripts d’exploitation ; Nest et Dokploy ne les injectent pas dans l’API.

## PostgreSQL chiffré

Définir `BACKUP_DIR` (répertoire privé hors dépôt) et `BACKUP_RECIPIENT` (clé publique age). Lancer `bash scripts/backup-postgres.sh`. Le dump logique (`pg_dump -Fc`) exclut les schémas d’image PostGIS (`tiger`, `tiger_data`, `topology`) et est chiffré en flux, sans fichier SQL clair. Le fichier final `kitunga-<UTC>.dump.age` n’est publié qu’après succès du pipeline, sans écrasement. La restauration isolée utilise `pg_restore --clean --if-exists` pour tolérer les objets déjà présents sur l’image PostGIS.

Transférer ensuite le fichier chiffré vers un stockage distinct du VPS (`bash scripts/upload-backup-s3.sh`). Planifier une sauvegarde quotidienne et une sauvegarde avant chaque `migrate deploy` via le planificateur de l’hôte, sans exposer les secrets dans les journaux ni dans `set -x`. La clé privée age doit rester hors du VPS de production, sauvegardée séparément.

Pour tester : définir `BACKUP_FILE`, `BACKUP_IDENTITY_FILE` (clé privée locale protégée), `RESTORE_CONFIRM=ISOLATED_RESTORE_ONLY`, puis `bash scripts/check-postgres-restore.sh`. Le script crée un conteneur PostGIS jetable sans réseau ni port publié, restaure dans une base neuve, vérifie `_prisma_migrations` et PostGIS, puis supprime uniquement ce conteneur et ses volumes anonymes. Aucun accès en écriture à la base de production. Vérifier ensuite les comptes, commandes, paiements (toujours `PAYMENT_PROVIDER=disabled` en production) et références de médias sur une recette dédiée. Ne jamais restaurer directement en production sans procédure approuvée.

Le workflow `.github/workflows/recovery-drill.yml` rejoue un dump synthétique chiffré et refuse un fichier corrompu. `docker compose down -v` n’y est autorisé que parce que la stack CI est jetable. Voir [rollback](rollback.md).

## Copie distante S3 (dumps `.age`)

Utiliser un **bucket Contabo distinct** des buckets médias et KYC. Variables d’hôte :

| Variable | Rôle |
|---|---|
| `BACKUP_S3_ENDPOINT` | Endpoint HTTPS Contabo Object Storage |
| `BACKUP_S3_BUCKET` | Bucket dédié aux dumps chiffrés |
| `BACKUP_S3_ACCESS_KEY_ID` | Clé limitée à ce bucket |
| `BACKUP_S3_SECRET_ACCESS_KEY` | Secret correspondant |
| `BACKUP_S3_REGION` | Région de signature |

Le script appelle `aws s3 cp` avec `--endpoint-url`, adressage path-style et checksums `WHEN_REQUIRED` (compatibilité S3 Contabo). Il refuse un bucket identique à `S3_MEDIA_BUCKET` ou `S3_KYC_BUCKET` si ces variables sont présentes. Aucun secret n’est journalisé, passé en argument visible, ni écrit dans un fichier d’exemple rempli.

## Rétention

`bash scripts/retain-backups.sh` supprime les fichiers locaux `kitunga-*.dump.age` plus anciens que `BACKUP_RETENTION_DAYS` (défaut 14). Les autres fichiers du répertoire sont ignorés. Ce script **ne supprime pas** les objets S3.

Configurer une règle de cycle de vie sur le bucket de sauvegarde (exemple Contabo / S3, à appliquer dans la console, sans y coller de clés) :

- expiration des objets `kitunga-*.dump.age` après 14 jours, ou 30 jours si la copie locale est plus courte ;
- ne pas activer de transition vers un autre classeur tant que Contabo ne le documente pas pour le compte ;
- versioning facultatif : si activé, définir aussi l’expiration des versions non courantes.

Consigner RPO/RTO approuvés avant production. Surveiller les échecs du cron (code de sortie non nul, dump vide, upload refusé).

## Objets S3 (médias et KYC)

Les dumps PostgreSQL ne contiennent pas les fichiers médias ni les pièces KYC. Sauvegarder les deux buckets applicatifs vers **deux buckets de secours distincts**, eux-mêmes distincts du bucket des dumps `.age`.

Prérequis : AWS CLI ou rclone, identifiants en lecture seule sur la source et en écriture seulement sur la destination de secours. Ne jamais réutiliser les clés applicatives `S3_ACCESS_KEY_ID` pour la copie de secours si un jeu limité peut être émis.

### Sync AWS CLI

```sh
# Médias → bucket de secours (jamais l’inverse en premier).
aws s3 sync "s3://${S3_MEDIA_BUCKET}" "s3://${BACKUP_MEDIA_BUCKET}" \
  --endpoint-url "$S3_ENDPOINT" \
  --only-show-errors

aws s3 sync "s3://${S3_KYC_BUCKET}" "s3://${BACKUP_KYC_BUCKET}" \
  --endpoint-url "$S3_ENDPOINT" \
  --only-show-errors
```

### Sync rclone

```sh
rclone sync contabo:media-bucket contabo-backup:media-backup --checksum
rclone sync contabo:kyc-bucket contabo-backup:kyc-backup --checksum
```

Les remote rclone se configurent hors dépôt (`rclone config`), sans committer de secrets. Vérifier après coup le nombre d’objets et quelques SHA connus côté recette.

### Restauration des objets

Restaurer d’abord PostgreSQL en isolé et contrôler que les références `media` / `kyc_documents` existent. Recopier ensuite les objets vers des buckets **neufs ou de recette**, pas vers la production, avec `aws s3 sync` ou `rclone sync` dans le sens backup → cible de recette. Un sync inverse (production → backup) ne doit pas écraser le secours. Les URL signées existantes expirent ; les clients doivent redemander un téléchargement.

Ce socle ne sauvegarde pas les secrets applicatifs ni Redis/BullMQ. Voir [rollback](rollback.md) pour la reprise des tâches et [release-gates](release-gates.md) pour les preuves exigées. Aucun transfert distant ni calendrier n’est activé automatiquement.
