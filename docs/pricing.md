# Tarification (étape 11)
Chaque produit peut avoir un tarif courant par segment (B2C/B2B), devise (USD/CDF) et unité de vente. Les versions antérieures sont conservées. Les paliers sont croissants en quantité et non croissants en prix ; le dernier palier atteint s'applique à la totalité des unités vendues. Le montant unitaire saisi est une chaîne d'entier en unités minimales : centimes USD ou centimes CDF (échelle 2 par devise, décision provisoire à confirmer avec le prestataire). Les montants sont enregistrés comme entiers JSON, bornés à 9 000 000 000 000 000, et les calculs utilisent BigInt. Aucun taux de change automatique. Les montants du devis sont retournés sous forme de chaînes.

Exemple : produit dont le stock est en KG, vente en CAISSE de 20 KG, `stockPerSale:20`, devise USD, paliers `[{"minQuantity":1,"unitAmount":"4000"},{"minQuantity":5,"unitAmount":"3500"}]`. Cinq caisses consomment 100 KG et coûtent 17500 centimes (175 USD). Quantités et facteurs de conversion entiers uniquement. Pas de conversion globale entre unités ; le producteur renseigne le facteur pour chaque offre. L'unité de stock est figée dès le premier tarif ou mouvement.

Routes (préfixe `/api/v1`):
- GET `/catalog/products/:id/prices` : offres indicatives (y compris B2B) et stock disponible. Le catalogue inclut aussi les tarifs courants.
- POST `/pricing/quote` : acheteur authentifié avec profil; `priceId`, `quantity`. Vérifie version courante, visibilité, éligibilité, stock. Ne réserve rien et ne garantit pas le prix au checkout.
- GET et PUT `/farmers/me/products/:id/prices` : historique paginé et nouvelle version (`segment`, `currency`, `saleUnit`, `stockPerSale`, `tiers`). DELETE sur `/:priceId` retire une version courante.
- GET `/admin/pricing/products/:id` : permission `pricing.read`.
- PATCH `/admin/pricing/customers/:id/approval` : permission `pricing.approve`, corps `{requestId,approved,reason}`. Une demande professionnelle complète et courante est obligatoire. Toute modification des informations professionnelles, suspension ou changement de rôle invalide le dossier. Voir [Comptes professionnels](business-accounts.md). Aucun auto-octroi.

Checkout futur : revalider dans la transaction de commande (verrou global d'accès puis verrou client, puis stock), utiliser `quoteInTransaction`, enregistrer le prix/version et les conversions dans la ligne, réserver les stocks atomiquement. Tester la migration, les contraintes, les accès et les transactions en PostgreSQL avant recette. Les fournisseurs Mobile Money ne sont pas encore intégrés.
