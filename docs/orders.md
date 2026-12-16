# Checkout et commandes — alpha.26

## Périmètre
Un checkout client contient une commande par Farmer, dans un seul segment et une seule devise, avec un destinataire commun. Ce découpage est une décision provisoire d'architecture, pas une validation du modèle logistique final. Le prix des marchandises est calculé en unités monétaires minimales, entier exact (BigInt, chaînes dans les réponses). Les frais de livraison et le montant à payer sont null : jamais de frais fictifs à zéro ni de paiement activé. Aucun ordre de préparation ou d'expédition n'est autorisé, aucun PSP appelé, aucun ledger créé.

## API /api/v1
- POST /customers/me/orders/checkout : {segment,currency,expectedRevision,addressId,requestId}. requestId UUID stable pour une même intention. Rejeu avec même contexte, révision et adresse retourne le checkout existant même si le panier est ensuite modifié, replayed=true. Autres paramètres avec la même clé : 409. Un seul checkout ouvert par client (tous contextes). Expiration provisoire de 15 min. 
- GET /customers/me/orders et GET /customers/me/orders/:id : historique paginé et détail du checkout du client, avec ses commandes Farmer, lignes et adresse de livraison historique. L'adresse privée de collecte n'est pas renvoyée au client.
- POST /customers/me/orders/:id/cancel : annulation idempotente du checkout non payé, libération atomique des réservations ; si délai écoulé, clôture EXPIRED. Un checkout terminé ne peut pas être réactivé.
- GET /farmers/me/orders et GET /farmers/me/orders/:id : commandes du Farmer exclusivement (id de FarmerOrder). Pas d'adresse ni contact client, ni d'autres commandes du checkout. preparationAllowed=false. Ces entrées sont provisoires, non des commandes à préparer.
- GET /admin/orders et GET /admin/orders/:id : vue groupée, permission orders.read, session MFA active. Admin en lecture seulement. 
- Listes : page,limit,status (état stocké),reference (recherche partielle). EXPIRY_PENDING est un état calculé signalant que le délai est écoulé mais que la libération n'a pas encore été confirmée ; le filtre AWAITING_DELIVERY_QUOTE inclut ces lignes jusqu'à clôture. 
- Cache privé no-store. Aucun accès Rider avant affectation. Références KTC######## (checkout) et KT######## (commande) issues de séquences PostgreSQL, trous possibles après rollback. Les UUID et contrôles de propriété, pas les références publiques, constituent l'identification d'accès.

## Transaction
Verrou global, client, session. Vérification session et idempotence, fermeture éventuelle d'un ancien checkout expiré, quoteForCheckoutInTransaction (prix acceptés, révision, KYC, B2B, stock cumulé), snapshot d'adresse appartenant au client et de chaque lieu de collecte, création du checkout, commandes et lignes, réservation agrégée par produit avec référence unique, liaison des réservations, vidage du panier et incrément de révision. Toute erreur annule l'ensemble, hors valeurs de séquence. Snapshots de libellés, provenance, catégorie, unités, capacité, prix unitaire et total, palier, adresse/collecte. Les versions de prix et références produit sont conservées. Le panier est vidé dès création ; annulation ou expiration ne restaure pas automatiquement les lignes (choix provisoire, le client peut recomposer un panier). 

## Expiration
Worker toutes les minutes, jusqu'à 100 checkouts échus par sweep. CheckoutExpiryService libère toutes les réservations dans une transaction sous verrou global et marque EXPIRED, avec audit. Le sweep générique Inventory ignore les holds rattachés à un checkout. Si une libération échoue, aucune clôture partielle ; le worker réessaie au prochain passage. CANCELLED et EXPIRED sont terminaux. Le stock réservé n'est pas consommé. 
La migration impose actuellement les seuls statuts AWAITING_DELIVERY_QUOTE/CANCELLED/EXPIRED et les montants de livraison/paiement null. Les prochaines migrations devront étendre explicitement les transitions, les devis de livraison, le traitement des paiements tardifs, les garanties de réservation après confirmation et les statuts individuels Farmer ; ne pas contourner ces contraintes. Le TTL devra être revu avec les délais de paiement. Les triggers empêchent la modification ou suppression des lignes, commandes et liaisons historiques ; les données métier restent protégées par les services transactionnels. 

CI PostgreSQL jetable : tests de création multiproducteur, rejeu concurrent, calcul, snapshots, confidentialité, annulation groupée et échecs de validation. Tests de charge, expiration checkout réelle, orchestration de paiement, géolocalisation, zones, frais et recette complète restent à faire. Aucun déploiement en production.

Alpha.27 : GET /customers/me/orders/:id/logistics et GET /admin/orders/:id/logistics exposent la disponibilité des points GPS et, côté admin uniquement, la distance géodésique par Farmer. Calcul sur snapshots immuables ; voir order-geography.md.

Alpha.28 : POST /customers/me/orders/:id/delivery-quote calcule et fige les frais avant paiement ; état DELIVERY_QUOTED, toujours non payé. Annulation et expiration couvrent les deux états ouverts. Voir delivery-pricing.md ; les contraintes décrites pour alpha.26 sont étendues par la migration alpha.28.

Alpha.29 : état de préparation indépendant sur chaque FarmerOrder, inclus dans les vues Market/Farmer/Admin ; voir order-preparation.md. Les mutations sont interdites tant que le checkout n'est pas PAID_ESCROW. Ce statut reste inaccessible à ce stade du projet.
