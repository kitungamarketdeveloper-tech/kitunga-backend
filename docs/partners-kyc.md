# Producteurs, livreurs et KYC

Les rôles FARMER/RIDER sont attribués par l'administration (pas d'auto-élévation). Chaque utilisateur peut disposer d'un profil par rôle, mais seul son rôle courant permet l'accès. Les champs producteur couvrent une exploitation et un numéro de reversement +243 (M-Pesa, Orange Money, Airtel Money). Les champs livreur couvrent un véhicule et son immatriculation facultative. La liste des documents exigés reste à valider.

## Routes sous /api/v1
- GET/PUT farmers/me et riders/me : profil.
- GET/POST farmers/me/kyc et riders/me/kyc : historique (100 dernières demandes) et soumission.
- GET admin/farmers, admin/riders et /:id : répertoire et détail.
- GET admin/kyc et admin/kyc/:id : dossiers et détails ; PATCH admin/kyc/:id/review : décision.

Permissions : farmers.read, riders.read, kyc.read, kyc.review. Les dossiers contiennent des données personnelles : ne jamais les publier sur GitHub. La référence de preuve est opaque, déclarative et non vérifiée par le serveur ; elle sert provisoirement à une vérification hors système. Aucun téléchargement de pièces, contrôle d'identité automatisé ou vérification opérateur n'est implémenté. Le responsable KYC doit vérifier les preuves et le titulaire du numéro avant toute attestation. Ne pas utiliser ce seul module pour autoriser un transfert réel.

Une demande est liée à une révision et à un instantané du profil. Toute modification réelle ou changement de rôle incrémente la révision et rend les anciennes validations inapplicables. Une demande en cours devient SUPERSEDED. L'approbation ou le rejet exige un motif et est journalisé. Le booléen payoutVerified représente une attestation manuelle, pas une preuve opérateur. Le moteur financier devra vérifier le rôle, le compte actif, la révision, l'approbation, le numéro et les exigences du prestataire au moment du reversement.

Les mutations utilisent provisoirement le verrou transactionnel global des habilitations, choix simple pour garantir la cohérence avec les changements de rôle. À mesurer lors des tests de charge. L'upload sécurisé des pièces relève de la phase Media/S3 suivante.

Alpha.14 : inscription autonome Farmer ; Rider provisionné par Admin. Voir [profil Farmer](farmer-profile.md). Le numéro de reversement n'est plus modifiable via PUT farmers/me ; les valeurs existantes sont conservées, le futur workflow est à l'étape 17. Un profil Farmer complet est exigé pour une nouvelle soumission KYC ou une décision. Les validations de pièces privées et le téléchargement existent déjà via le module Media, mais le KYC multipièces reste à développer. Aucun paiement réel.

Alpha.15 : identité Rider sous contrôle Kitunga, zone et disponibilité indépendantes du KYC. Voir [opérations Rider](rider-operations.md). Les profils Rider incomplets ou incohérents ne peuvent être soumis ni validés.
