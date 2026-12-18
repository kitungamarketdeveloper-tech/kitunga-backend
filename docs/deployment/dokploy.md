# Dokploy — backend

Créer un service Docker Compose dans le projet Kitunga Market, sélectionner le dépôt `kitungamarketdeveloper-tech/kitunga-backend`, branche `main`, chemin `./docker-compose.yml`. Créer le domaine HTTPS sur le service `api`, port interne 3000. Ne pas exposer PostgreSQL ni Redis.

Variables à définir (exemples de forme uniquement) :

```dotenv
POSTGRES_DB=kitunga
POSTGRES_USER=kitunga
POSTGRES_PASSWORD=<secret fort>
REDIS_PASSWORD=<secret fort>
DATABASE_URL=postgresql://kitunga:<mot-de-passe-encode-URL>@postgres:5432/kitunga?schema=public&connect_timeout=3
REDIS_URL=redis://:<mot-de-passe-encode-URL>@redis:6379
CORS_ORIGINS=https://admin.example.com
SWAGGER_ENABLED=false
LOG_LEVEL=info
PAYMENT_PROVIDER=disabled
```

Encoder les caractères réservés dans les URL de connexion ; conserver les mots de passe bruts dans leurs variables respectives. Les valeurs ne doivent pas être commitées.

Le service migrate exécute les migrations avant le démarrage de l'API et du worker. Vérifier que ce service termine avec le code 0 après chaque déploiement, puis vérifier `/api/v1/health/ready`. Les volumes `postgres_data` et `redis_data` sont persistants ; ne pas les supprimer lors d'un redéploiement. Ne pas activer Swagger sur une instance publique de production sans contrôle d'accès.

La configuration est un socle à valider sur un serveur réel. Les procédures de [sauvegarde et restauration](backup-restore.md), de [rollback d’image](rollback.md) et les [portes de recette](release-gates.md) sont rédigées ; les essais sur VPS réel, clés age et bucket Contabo de secours restent des blocages externes. Tests de charge, politiques réseau et publication automatique restent à implémenter avant recette.

Pour l'authentification Admin, définir EMAIL_PROVIDER=resend, RESEND_API_KEY et EMAIL_FROM (expéditeur sur domaine vérifié). Laisser disabled si non configuré. Voir [Admin Auth](../security/admin-auth.md) pour le bootstrap et TOTP. Ne jamais publier les clés.

SMS : SMS_PROVIDER=twilio, TWILIO_ACCOUNT_SID, TWILIO_API_KEY_SID et TWILIO_API_KEY_SECRET (recommandé) ou TWILIO_AUTH_TOKEN ; TWILIO_MESSAGING_SERVICE_SID ou TWILIO_FROM_NUMBER, pas les deux. Voir [configuration](../security/financial-pin.md). Vérifier permissions géographiques RDC, expéditeur et réception réelle avant production.

## Configuration complète
Utiliser `.env.production.example` comme liste de variables, sans déposer le fichier rempli dans Git. Le fichier `pnpm-lock.yaml` est versionné. La CI et Docker exigent `pnpm install --frozen-lockfile` ; il n'existe plus d'exception de bootstrap. Toute modification des dépendances doit inclure le lockfile généré avec la version pnpm du package.json. Les images de base restent identifiées par tags, et devront être verrouillées par digest si une reproductibilité binaire stricte est exigée.

| Service | Port interne | Exposition |
|---|---:|---|
| api | 3000 | HTTPS via proxy Dokploy |
| postgres (PostGIS) | 5432 | Réseau Compose uniquement |
| redis | 6379 | Réseau Compose uniquement |
| worker | Aucun | Interne |
| migrate | Aucun | Exécution unique |

### Contrôles et bootstrap
Après les migrations : vérifier `GET /api/v1/health/live` (processus vivant) et `GET /api/v1/health/ready` (PostgreSQL/PostGIS + Redis), puis l'état healthy du worker. Le heartbeat vérifie l'accès à Redis/BullMQ et PostgreSQL ; il ne garantit pas chaque traitement métier. Le backend n'est pas prêt à recevoir des paiements commerciaux : **conserver `PAYMENT_PROVIDER=disabled`**. Ne pas activer mock, CinetPay ni FlexPaie sur cette instance.

Exécuter une seule fois dans le conteneur API (variables ponctuelles, pas dans Git) :
```sh
docker compose exec -e BOOTSTRAP_ADMIN_PHONE -e BOOTSTRAP_ADMIN_EMAIL -e BOOTSTRAP_ADMIN_FIRST_NAME -e BOOTSTRAP_ADMIN_LAST_NAME api node dist/scripts/bootstrap-admin.js
```
Les variables doivent être préalablement définies dans le terminal autorisé. Activer le compte via l'e-mail de sécurité et le TOTP ; ne pas réexécuter pour modifier un administrateur existant.

### Stockage et prestataires
Contabo S3 : STORAGE_PROVIDER=s3, S3_ENDPOINT=https://<endpoint régional>, S3_REGION, S3_TENANT_ID, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_MEDIA_BUCKET et S3_KYC_BUCKET distincts, privés et préexistants. Le tenant ID est exigé pour la configuration ; vérifier les politiques Contabo côté fournisseur. Les URL signées doivent être accessibles en HTTPS aux clients. Vérifier import, WebP et accès KYC privé. Les modes disabled permettent une recette d'infrastructure sans envoyer de SMS, e-mails ou paiements. Ils ne permettent pas la recette des fonctionnalités correspondantes.

### Sauvegardes, restauration et rollback
Suivre [backup-restore](backup-restore.md) : `scripts/backup-postgres.sh` (dump `pg_dump -Fc` chiffré age), `scripts/upload-backup-s3.sh` vers un bucket Contabo **distinct** des médias/KYC, `scripts/retain-backups.sh` (14 jours locaux), drill isolé `scripts/check-postgres-restore.sh`. Les variables `BACKUP_*` sont d’hôte uniquement ; voir les commentaires de `.env.production.example`. Sauvegarder aussi les objets S3 (médias et KYC) vers des buckets de secours distincts.

Suivre [rollback](rollback.md) pour revenir à une image Dokploy précédente. Conserver les volumes `postgres_data` et `redis_data`. **Ne jamais exécuter `docker compose down -v` sur la production** (réservé à la CI jetable). Une migration Prisma n’est pas automatiquement réversible ; tester la compatibilité applicative avant de redéployer un SHA ancien. Redis AOF + balayages worker reprennent après redémarrage ; ne pas vider Redis pour « nettoyer ».

Healthchecks après chaque déploiement ou rollback : `/api/v1/health/live`, `/api/v1/health/ready`, worker `healthy`. Preuves de recette : [release-gates](release-gates.md).
