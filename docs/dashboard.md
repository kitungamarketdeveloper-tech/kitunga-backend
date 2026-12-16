# Tableaux de bord

GET /api/v1/dashboard?days=7 avec jeton Bearer. La session détermine la vue et le propriétaire des données. Les clients Market ne disposent pas de cette route. Les agrégats sont lus dans une transaction PostgreSQL en lecture répétable.

La période comprend de 1 à 90 jours calendaires, 7 par défaut, jusqu’à l’instant de consultation. Les journées commencent à minuit à Kinshasa (UTC+1). period.labels énumère les dates dans l’ordre croissant. Les séries incluent les jours sans activité. Les soldes et dossiers ouverts représentent l’état actuel, quelle que soit la période.

Les montants reprennent les unités entières du registre comptable sous forme de chaînes décimales. Garder USD et CDF séparés. Les listes récentes sont limitées à dix éléments.

## Administration

MFA obligatoire et au moins un droit de lecture parmi les quatre suivants. Les blocs sans autorisation valent null. Ne pas les afficher comme des zéros.

| Permission | Indicateurs |
|---|---|
| orders.read | ordersToday, activity, recentOrders. Une commande par producteur à l’allocation du séquestre. Le total inclut la livraison. |
| escrow.read | protectedFunds, montants bruts et frais de livraison encore protégés, ventilés entre HELD et DISPUTED. |
| missions.read | deliveries, nombre de missions livrées et clôturées sur la période. |
| disputes.read | openDisputes, nombre actuel de dossiers ouverts. |

Dans les commandes récentes, buyer exige customers.read et delivery exige missions.read. Une commande en paiement non confirmé ne figure pas dans les ventes. Un séquestre bloqué peut exister avant l’ouverture d’un dossier de litige.

## Farmer

balances reprend les soldes du portefeuille. ordersToday et recentOrders concernent les commandes du jour de ce producteur. sales indique le brut des marchandises et le net après commission, à la date de libération du séquestre. Les fonds bloqués sont exclus des ventes.

## Rider

earnings regroupe les rémunérations acquises sur la période, avec leur état actuel de règlement. paid et pending se rapportent à la date du gain, même si le règlement est ultérieur. recent donne les dernières missions rémunérées avec la référence de commande. Une mission sans rémunération comptabilisée ne génère aucun montant estimé.
