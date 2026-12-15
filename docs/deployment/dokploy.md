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

La configuration est un socle à valider sur un serveur réel. Sauvegardes chiffrées, restauration, tests de charge, politiques réseau et publication automatique restent à implémenter avant recette.

Pour l'authentification Admin, définir EMAIL_PROVIDER=resend, RESEND_API_KEY et EMAIL_FROM (expéditeur sur domaine vérifié). Laisser disabled si non configuré. Voir [Admin Auth](../security/admin-auth.md) pour le bootstrap et TOTP. Ne jamais publier les clés.

SMS : SMS_PROVIDER=twilio, TWILIO_ACCOUNT_SID, TWILIO_API_KEY_SID et TWILIO_API_KEY_SECRET (recommandé) ou TWILIO_AUTH_TOKEN ; TWILIO_MESSAGING_SERVICE_SID ou TWILIO_FROM_NUMBER, pas les deux. Voir [configuration](../security/financial-pin.md). Vérifier permissions géographiques RDC, expéditeur et réception réelle avant production.
