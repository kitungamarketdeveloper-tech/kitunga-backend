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
TRUST_PROXY_HOPS=1
```

Utiliser `TRUST_PROXY_HOPS=1` uniquement si toutes les requêtes passent par un proxy de confiance qui remplace les en-têtes transmis par le client. Garder `0` en accès direct. Vérifier l’adresse observée pour les limites de débit, notamment quand le serveur du backoffice relaie les requêtes sans transmettre l’IP du navigateur. Voir [la configuration du proxy](../security/auth.md).

Encoder les caractères réservés dans les URL de connexion ; conserver les mots de passe bruts dans leurs variables respectives. Les valeurs ne doivent pas être commitées.

Le service migrate exécute les migrations avant le démarrage de l'API et du worker. Vérifier que ce service termine avec le code 0 après chaque déploiement, puis vérifier `/api/v1/health/ready`. Les volumes `postgres_data` et `redis_data` sont persistants ; ne pas les supprimer lors d'un redéploiement. Ne pas activer Swagger sur une instance publique de production sans contrôle d'accès.

La configuration est un socle à valider sur un serveur réel. Sauvegardes chiffrées, restauration, tests de charge, politiques réseau et publication automatique restent à implémenter avant recette.

Pour l'authentification Admin, définir EMAIL_PROVIDER=resend, RESEND_API_KEY et EMAIL_FROM (expéditeur sur domaine vérifié). Laisser disabled si non configuré. Voir [Admin Auth](../security/admin-auth.md) pour le bootstrap et TOTP. Ne jamais publier les clés.

SMS : SMS_PROVIDER=twilio, TWILIO_ACCOUNT_SID, TWILIO_API_KEY_SID et TWILIO_API_KEY_SECRET (recommandé) ou TWILIO_AUTH_TOKEN ; TWILIO_MESSAGING_SERVICE_SID ou TWILIO_FROM_NUMBER, pas les deux. Voir [configuration](../security/financial-pin.md). Vérifier permissions géographiques RDC, expéditeur et réception réelle avant production.

## Configuration complète
Utiliser `.env.production.example` comme liste de variables, sans déposer le fichier rempli dans Git. Le fichier `pnpm-lock.yaml` est versionné. La CI et Docker exigent `pnpm install --frozen-lockfile` ; il n'existe plus d'exception de bootstrap. Toute modification des dépendances doit inclure le lockfile généré avec la version pnpm du package.json. Les images de base restent identifiées par **tags stables** dans `docker-compose.yml` et `Dockerfile` (`postgis/postgis:16-3.4`, `redis:7.4-alpine`, `node:22-bookworm-slim`). Pour une reproductibilité binaire et pour éviter un retag silencieux du registre, **épingler le digest** après une pull vérifiée, sans changer le tag fonctionnel :

```sh
docker pull redis:7.4-alpine
docker image inspect --format '{{index .RepoDigests 0}}' redis:7.4-alpine
```

Reporter le digest obtenu (`image: redis:7.4-alpine@sha256:…`, idem PostGIS et l'image `node` du Dockerfile) dans l'environnement Dokploy une fois le hash enregistré. Ne pas inventer de digest dans Git. Les tags actuels restent la référence tant que ces digests n'ont pas été relevés sur un hôte de confiance.

| Service | Port interne | Exposition |
|---|---:|---|
| api | 3000 | HTTPS via proxy Dokploy |
| postgres (PostGIS) | 5432 | Réseau Compose uniquement |
| redis | 6379 | Réseau Compose uniquement |
| worker | Aucun | Interne |
| migrate | Aucun | Exécution unique |

### Contrôles et bootstrap
Après les migrations : vérifier `GET /api/v1/health/live`, `GET /api/v1/health/ready`, puis l'état healthy du worker. Le heartbeat vérifie l'accès à Redis/BullMQ et PostgreSQL ; il ne garantit pas chaque traitement métier. Le backend n'est pas prêt à recevoir des paiements commerciaux : conserver PAYMENT_PROVIDER=disabled.

Exécuter une seule fois dans le conteneur API (variables ponctuelles, pas dans Git) :
```sh
docker compose exec -e BOOTSTRAP_ADMIN_PHONE -e BOOTSTRAP_ADMIN_EMAIL -e BOOTSTRAP_ADMIN_FIRST_NAME -e BOOTSTRAP_ADMIN_LAST_NAME api node dist/scripts/bootstrap-admin.js
```
Les variables doivent être préalablement définies dans le terminal autorisé. Activer le compte via l'e-mail de sécurité et le TOTP ; ne pas réexécuter pour modifier un administrateur existant.

### Stockage et prestataires
Contabo S3 : STORAGE_PROVIDER=s3, S3_ENDPOINT=https://<endpoint régional>, S3_REGION, S3_TENANT_ID, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_MEDIA_BUCKET et S3_KYC_BUCKET distincts, privés et préexistants. Le tenant ID est exigé pour la configuration ; vérifier les politiques Contabo côté fournisseur. Les URL signées doivent être accessibles en HTTPS aux clients. Vérifier import, WebP et accès KYC privé. Les modes disabled permettent une recette d'infrastructure sans envoyer de SMS, e-mails ou paiements. Ils ne permettent pas la recette des fonctionnalités correspondantes.

### Sauvegardes et restauration
Sauvegarder PostgreSQL avec pg_dump avant chaque migration en production, chiffrer et transférer vers un espace de sauvegarde distinct. Vérifier la restauration sur une base isolée, inclure les objets S3 et les politiques de rétention. Conserver les secrets séparément, ne pas supprimer les volumes lors d'un rollback. Une migration n'est pas automatiquement réversible ; tester la compatibilité avant de revenir à une image ancienne. Ne jamais exécuter docker compose down -v sur la production (réservé à la CI jetable).
