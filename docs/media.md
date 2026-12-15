# Media / Contabo S3

Configurer `STORAGE_PROVIDER=s3`, `S3_ENDPOINT` (HTTPS, URL fournie par Contabo), `S3_REGION` (région de signature), `S3_TENANT_ID`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_MEDIA_BUCKET` et `S3_KYC_BUCKET`. Créer au préalable deux buckets privés distincts, limiter les droits du compte S3 à ces buckets, interdire la lecture anonyme. Le tenant ID est conservé comme paramètre de configuration pour la politique de bucket Contabo ; il n'est pas ajouté arbitrairement à l'URL ni aux identifiants S3. Référence : https://docs.contabo.com/docs/storage/object-storage/.

- POST /api/v1/media : multipart, `purpose` (PROFILE/PRODUCT/KYC) et `file`. JPEG/PNG/WebP, PDF uniquement pour KYC, 10 Mio maximum. La signature initiale du fichier est contrôlée, pas une analyse antivirus ni une validation exhaustive du format.
- GET /api/v1/media : médias prêts du propriétaire (100 maximum).
- GET /api/v1/media/:id/download : URL de téléchargement signée, valable 60 secondes.
- DELETE /api/v1/media/:id : suppression du média propriétaire hors KYC. Réessayer si statut DELETING.
- POST /api/v1/farmers/me/kyc ou /riders/me/kyc : `evidenceReference` doit être l'identifiant d'un média KYC prêt appartenant au demandeur.
- GET /api/v1/admin/kyc/:id/evidence/download : permission kyc.read, accès enregistré au journal. Ne pas journaliser les URL signées ; leur possession permet de les utiliser jusqu'à expiration.

Les fichiers PRODUCT et PROFILE sont privés et prêts à être associés aux futures entités ; pas encore de galerie publique ni de liaison au profil. Les anciens dossiers alpha.4 à référence opaque ne sont pas automatiquement migrés vers un fichier réel. Les états PENDING/DELETING permettent le rapprochement ; pas de worker de nettoyage automatique à ce stade. Les pièces KYC ne sont pas supprimables par l'utilisateur ; définir une politique de rétention et d'effacement administratif. Avant production : tests S3 avec les vrais buckets, contrôle antivirus/quarantaine, limitation des uploads concurrents et quotas volumétriques, réconciliation des échecs, vérification des politiques de bucket et sauvegardes. Aucun compte Contabo réel n'a été utilisé.
