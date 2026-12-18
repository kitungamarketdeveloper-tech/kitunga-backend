# Rollback Dokploy

Procédure d’urgence pour revenir à une image backend connue, sans détruire les données. Aucun paiement commercial n’est activé (`PAYMENT_PROVIDER=disabled`).

## Image et service

1. Noter le SHA Git et le tag d’image actuellement déployés (Dokploy → déploiement en cours).
2. Vérifier qu’une sauvegarde PostgreSQL chiffrée récente existe et qu’un drill isolé a déjà réussi pour ce type de dump. Voir [backup-restore](backup-restore.md).
3. Dans Dokploy, redéployer **l’image ou le SHA précédent** déjà construit. Ne pas reconstruire à partir d’une branche sale. Ne pas fusionner la PR #9.
4. Attendre la fin du service `migrate`. Un rollback d’image **n’exécute pas** un reverse Prisma : `prisma migrate deploy` n’applique que les migrations manquantes vers l’avant.
5. Contrôler `GET /api/v1/health/live` puis `GET /api/v1/health/ready` sur l’API, et l’état `healthy` du worker (heartbeat `/tmp/kitunga-worker-heartbeat`).

## Interdiction `down -v`

Ne **jamais** exécuter `docker compose down -v`, `docker volume rm` ni un « recreate with wipe » Dokploy sur la production. Les volumes `postgres_data` et `redis_data` sont la source de vérité locale. `down -v` n’est autorisé que dans la CI jetable (recovery drill, job Compose de `ci.yml`).

Un redéploiement doit conserver les volumes. Recréer uniquement les conteneurs `api`, `worker` et, si besoin, `migrate`.

## Compatibilité des migrations

Prisma n’offre pas de down-migration dans ce dépôt. Conséquences :

- Si le SHA cible est antérieur à des migrations **déjà appliquées**, l’ancienne image ne démarre que si elle reste compatible avec le schéma actuel (colonnes ajoutées ignorées, pas de lecture de colonnes supprimées).
- Un changement destructif (DROP/RENAME, contrainte plus stricte, enum réduit) **interdit** le rollback d’image seul. Restaurer PostgreSQL depuis un dump pris **avant** la migration, sur une instance isolée, valider, puis basculer selon la procédure approuvée.
- Avant toute migration de production : dump chiffré, copie S3 du `.age`, et revue du SQL (`prisma/migrations/`) pour la rétrocompatibilité applicative.

Ne pas restaurer un dump par-dessus la base de production pour « annuler » un déploiement d’application. La restauration destructive est une procédure distincte, hors rollback d’image.

## Redis et BullMQ

Redis démarre avec AOF (`--appendonly yes`) sur `redis_data`. Un redémarrage du conteneur rejoue l’AOF ; les clés persistées reviennent.

Le worker n’utilise aujourd’hui BullMQ que pour la file d’infrastructure `kitunga.infrastructure` (job `ping`). Les traitements métier (expiration de stock, nettoyage médias, alertes GPS, délais de mission, rapprochement si prestataires activés) sont des balayages périodiques en processus : ils reprennent au prochain intervalle après `SIGTERM` / nouveau conteneur. Le heartbeat exige Redis **et** PostgreSQL.

Après rollback :

- ne pas vider Redis « pour partir d’un état propre » : cela casse le cache de tracking et les limiteurs, sans réparer le ledger ;
- si Redis est incohérent, redémarrer le service `redis` **sans** supprimer le volume, puis attendre `healthy` avant `api`/`worker` ;
- une perte du volume Redis n’efface pas PostgreSQL : les files BullMQ seront vides, les sweeps se relancent, un rapprochement métier reste nécessaire.

## Paiements et files financières

Conserver `PAYMENT_PROVIDER=disabled`. Aucun replay de webhook, aucun décaissement. Si un prestataire était un jour homologué, un rollback d’image n’annule pas les captures déjà écrites au ledger : traiter par rapprochement, pas par restore SQL de fortune.

## Après bascule

Consigner SHA avant/après, opérateur, heure UTC, résultats healthcheck et référence du dump disponible. Aucun secret dans le registre. Si `/ready` reste KO, ne pas enchaîner un second rollback aveugle : inspecter `migrate`, journaux API/worker, puis [release-gates](release-gates.md).
