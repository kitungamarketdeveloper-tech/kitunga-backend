# Décision cartographique — Google Maps Platform

Google Maps JavaScript API pour le backoffice et SDK Google Maps pour les apps natives. Google Routes API pour les itinéraires prévus; PostgreSQL conserve uniquement les points GPS collectés par Kitunga pour l'historique réel. MapLibre et le relais de tuiles OSM ne sont pas retenus.

## Calcul administrateur explicite

POST /api/v1/admin/missions/:id/route. Le corps ne fournit aucune coordonnée: l'origine et la destination sont déterminées par le backend à partir de la mission, du dernier point GPS frais et de l'étape de collecte/livraison. ADMIN actif, MFA, missions.read, riders.location.read, journalisation, revalidation après l'appel externe. Pas de calcul pour chaque trame GPS.

Réponse AVAILABLE: missionId, targetType, originObservedAt, route (provider GOOGLE_ROUTES, travelMode DRIVE, roadDistanceMeters, durationSeconds, encodedPolyline, calculatedAt, estimatedArrivalAt). UNAVAILABLE: reason et route null. DRIVE est la référence automobile; ne pas prétendre qu'il s'agit d'un itinéraire moto. Tester la couverture TWO_WHEELER en RDC avant activation.

Variables: GOOGLE_ROUTES_API_KEY exclusivement backend; clé Google Cloud restreinte à Routes API et aux IP de sortie. Limites initiales: 6 calculs/minute/utilisateur, 30/minute et 1000 par fenêtre de 24 h au projet. Configurer également quotas Google Cloud et alertes de facturation. Ces limites sont à valider au pilote. Les coordonnées de l'origine et destination sont transmises à Google pour le calcul, sans adresse personnelle ni identifiant de mission. Ne pas stocker les polylignes Google dans PostgreSQL ou Redis; afficher les résultats selon les conditions Google applicables. Informer les utilisateurs dans la politique de confidentialité.

## Compatibilité

ROUTING_OSRM_URL demeure provisoirement pour les endpoints de tracking individuel existants, sans changement de contrat Market/Rider. Le nouvel endpoint Google ne dépend pas d'OSRM et ne bascule pas silencieusement vers OSRM. Migration des clients et suppression de l'ancien fournisseur après recette. Le calcul de tarification existant n'est pas modifié automatiquement.

## Frontend à intégrer

Clé web distincte GOOGLE_MAPS_BROWSER_KEY restreinte au domaine du backoffice et à Maps JavaScript API; GOOGLE_MAPS_MAP_ID pour les Advanced Markers. Ne jamais exposer la clé Routes côté navigateur. Le relais SSE continue de transporter les positions. Route Google et parcours GPS réel doivent être affichés séparément. Tests Google Cloud avec compte de facturation et clés restrictives nécessaires avant mise en service.

Documentation : https://developers.google.com/maps/documentation/routes/compute_route_directions
https://developers.google.com/maps/api-security-best-practices
https://developers.google.com/maps/documentation/routes/policies
