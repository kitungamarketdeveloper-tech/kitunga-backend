# Profil Farmer et lieu de collecte — alpha.14

GET /api/v1/farmers/me retourne le profil, téléphone de connexion (user.phone), statut de complétude, lieu de collecte (pickup) et état KYC. Une inscription autonome sans PartnerProfile retourne l'identité initiale et des champs inconnus null ; pas d'adresse inventée.
PUT /api/v1/farmers/me remplace les champs de profil et collecte suivants :
- firstName, lastName, farmName, pickupCity, commune, address requis.
- farmDescription, pickupLandmark, pickupInstructions facultatifs.
- latitude/longitude WGS84 facultatives, toutes les deux ou aucune. Omission/null efface les données optionnelles. Les coordonnées Rider restent obligatoires.

Un lieu de collecte principal par producteur est retenu à cette étape. La distinction entre collecte directe et bureau Kitunga sera arbitrée lors des étapes 26–30. Les coordonnées peuvent être absentes ; les futures règles de couverture/mission pourront exiger une localisation vérifiée. La description n'est pas encore une page publique. La photo de profil sera traitée dans Media. Le numéro de téléphone de connexion suit Account Security ; aucun changement par cette route.

Le numéro de reversement et l'opérateur existants sont préservés mais non modifiables par ce DTO. Le profil peut désormais être créé sans configuration Mobile Money. Les nouvelles destinations et leur vérification sont réservées à l'étape 17. Les champs payoutPhone/payoutOperator reçus dans PUT sont refusés par le ValidationPipe global. Le KYC actuel est lié à la révision de profil ; les changements réels incrémentent cette révision, annulent les demandes en attente, rendent les anciennes approbations non courantes et invalident les autorisations financières non consommées. L'identité initiale est synchronisée. Une approbation KYC existante n'est pas une autorisation de décaissement. Les demandes KYC Farmer nouvelles et leur revue exigent le profil complet ; attestation payoutVerified refusée sans destination renseignée. Le modèle documentaire complet sera revu à l'étape 16.

GET /api/v1/admin/farmers (farmers.read) inclut les utilisateurs FARMER même sans profil professionnel et permet la recherche par nom, ferme, téléphone, commune, ville. GET /admin/farmers/:id détail avec KYC. Les comptes suspendus restent visibles pour l'administration. professionalProfileCompleted indique la complétude des données, pas une validation KYC ni une autorisation de vente ou de mission.

PartnersService.pickupSnapshotInTransaction(tx,farmerId) est interne, vérifie compte actif et lieu complet sous verrou global et renvoie des valeurs détachées (type FARMER_PICKUP, identifiant, révision, lieu et indications). Le futur checkout/mission devra persister cet instantané et vérifier KYC, couverture, disponibilité, GPS et règles métier dans la transaction ; aucun mouvement ni mission n'est créé ici.

Migration : conserve les anciens profils, GPS et destinations ; ajoute les champs inconnus à NULL. Le profil historique sans ville reste incomplet jusqu'à actualisation. Tests unitaires de politique et service simulé ; migration PostgreSQL, concurrence et validation terrain à réaliser avant production.
