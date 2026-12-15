# Acheteurs — alpha.12

Préfixe /api/v1. Comptes CUSTOMER actifs uniquement pour les routes personnelles. Identifiant utilisateur dérivé de la session ; téléphone de connexion modifiable exclusivement par le flux sécurisé Account Security.

## Profil

GET /customers/me : profil, téléphone du compte (user.phone), modes déclarés.
PUT /customers/me : displayName modifiable, firstName/lastName et email facultatifs, businessName/businessType, language fr/ln/sw.
PUT fusionne désormais les champs transmis (compatibilité : les champs omis ne sont plus effacés). null explicite efface les champs personnels facultatifs et les deux champs professionnels. Le nom affiché reste obligatoire ; si aucun nom affiché n'existe, une identité personnelle fournie peut servir de valeur initiale. L'email est un contact non vérifié, pas un identifiant ni un canal de récupération. Aucun rôle ni téléphone de connexion dans le DTO. Le changement des champs professionnels invalide une approbation de prix B2B existante, pas une simple modification du nom affiché/email. L'éligibilité B2B reste distincte du mode déclaré ; étape 12 à enrichir.

## Adresses

GET/POST /customers/me/addresses ; GET/PUT/DELETE /customers/me/addresses/:id ; PUT /customers/me/addresses/:id/default.
Champs obligatoires à la création et au remplacement : label, city, commune, neighborhood (quartier), street (avenue/rue), parcelNumber (chaîne, accepte par ex. 12B), recipientName, recipientPhone (+243). Champs facultatifs : landmark (repère), instructions, latitude/longitude (deux valeurs WGS84 ou aucune). L'omission/null des champs facultatifs lors d'un PUT d'adresse les efface. Le destinataire peut être une autre personne ; son téléphone est un contact de livraison, pas un numéro de connexion ou de retrait vérifié. Pas de GPS inventé ni de géocodage automatique. La couverture, la tarification et l'éventuelle exigence de GPS au checkout seront traitées aux étapes 26–27.

Première adresse par défaut, sélection explicite et remplacement automatique lors de la suppression du défaut. Limite 20 adresses par compte. Index unique partiel existant et verrous globaux puis customer sérialisent les mutations et contrôles de compte. Accès aux adresses d'autrui renvoie 404. La migration préserve les anciennes adresses ; nouveaux champs inconnus restent NULL, la réponse complete=false signale le besoin de complément. hasCoordinates indique seulement une paire GPS valide, pas une couverture confirmée.

## Préparation des commandes

CustomersService.snapshotInTransaction(tx, customerId, addressId) exporté au backend seulement. Vérifie compte, propriété et complétude, renvoie un objet de valeurs (sans lien mutable), incluant sourceAddressId, contact et coordonnées. Le futur checkout devra l'appeler avant les verrous de stock/ledger, contrôler zone/frais et enregistrer cet instantané dans la même transaction que la commande. L'absence de GPS peut être refusée par les règles de livraison à venir. Aucun endpoint de commande ajouté ici ; pas encore de persistance d'instantané.

## Administration

GET /admin/customers?page=1&limit=20&segment=B2B&search=... et GET /admin/customers/:id ; permission customers.read. Recherche inclut email de contact, nom, téléphone et établissement. Le répertoire /admin/users est aussi enrichi. Aucun secret retourné. Pas de modification administrative du profil dans cette version.

Tests de politique, DTO et propriété simulés ; tests PostgreSQL/PostGIS réels, concurrence des adresses par défaut, géocodage et validation de zones restent à réaliser.

Alpha.13 : les informations professionnelles et la soumission du dossier sont décrites dans [Comptes professionnels](business-accounts.md). Le profil conserve les deux modes déclarés et retourne aussi business.status/eligible.
