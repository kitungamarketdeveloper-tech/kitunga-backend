# Producteurs, livreurs et KYC — alpha.17

Les comptes FARMER sont inscrits via SMS, les comptes RIDER provisionnés par Kitunga. Le KYC documentaire est distinct de la vérification de destination de retrait. Le client professionnel B2B conserve son circuit de déclaration et validation (alpha.13) ; les pièces documentaires B2B restent à intégrer.

## Règles versionnées (v2)
- FARMER : IDENTITY, FARM_ATTESTATION, FARM_PHOTO.
- RIDER : IDENTITY, RIDER_PHOTO ; VEHICLE_DOCUMENT obligatoire pour MOTORCYCLE/CAR, facultatif pour BICYCLE/OTHER.
- OTHER facultatif (une pièce). Types et exigences provisoires, non présentés comme obligations légales ; référentiel défini en code, pas modifiable dynamiquement par l'admin.
- Un seul média par type et chaque média distinct dans le dossier. Médias KYC READY, propriété du demandeur. JPEG/PNG/WebP pour les photos ; PDF également accepté pour les justificatifs non photographiques. Pas de reconnaissance faciale, OCR ni vérification automatisée d'identité.
- Profil professionnel complet requis. Les preuves sont liées à la révision du profil, à la version de politique et à un instantané sans coordonnées de reversement.

## API /api/v1
GET /farmers/me/kyc/requirements et /riders/me/kyc/requirements : exigences courantes. POST /farmers/me/kyc ou /riders/me/kyc : {documents:[{kind,mediaId}]} remplace evidenceReference unique ; champ legacy conservé en DB uniquement. GET /.../kyc : historique (100 dernières demandes), GET /.../kyc/:id : détail du dossier du propriétaire.
GET /admin/kyc et GET /admin/kyc/:id (kyc.read) : liste/détail, filtres par rôle/statut. PATCH /admin/kyc/:id/documents/:documentId/review (kyc.review) : {decision:APPROVED|REJECTED,reason}. PATCH /admin/kyc/:id/review (kyc.review) : {decision:APPROVED|REJECTED|CHANGES_REQUESTED,reason}. Toutes les pièces soumises, y compris facultatives, doivent être approuvées et disponibles avant approbation finale. Un dossier PENDING courant peut être révisé ; une décision finale fige ses pièces. Les modifications de décision individuelle avant clôture sont auditées. Demande de complément/rejet autorise une nouvelle soumission complète, liée à la précédente ; les pièces rejetées de la dernière demande de même révision doivent être remplacées. Les états historiques restent inchangés. Aucun auto-octroi de conformité.
GET /admin/kyc/:id/documents/:documentId/download (kyc.read) : URL S3 signée 60 s, journalisée, dossier et propriété contrôlés. Ancienne route evidence/download limitée aux dossiers historiques v1. Le propriétaire peut télécharger ses médias via /media/:id/download. Aucun lien public KYC.

## Migration et contrôles
Les dossiers v1 sont conservés ; les demandes PENDING historiques deviennent SUPERSEDED et la révision des profils avec approbation ou demande courante est incrémentée. Une nouvelle validation est nécessaire ; aucun dossier à pièce unique n'est assimilé à un dossier complet. Les Riders sans mission sont rendus indisponibles et les autorisations financières Farmer non consommées concernées invalidées. Les comptes ne sont pas suspendus automatiquement. Les anciennes décisions restent consultables. Les modifications de profil/changement de rôle rendent les approbations anciennes non applicables. Les nouveaux dossiers ne peuvent plus attester payoutVerified : ce champ legacy reste false pour les nouvelles décisions. Destination vérifiée à l'étape 17. Aucun retrait ni paiement réel.

Tests de politique et service simulé ; migration PostgreSQL effective, tests de concurrence, analyse antivirus, politique de rétention, obligations documentaires, exigences B2B et contrôle KYC lors de la publication du catalogue/checkout à finaliser avant production.

Alpha.18 : complément documentaire B2B disponible, voir business-accounts.md ; destinations de retrait séparées, voir payout-destinations.md.
