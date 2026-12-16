# Boîte de notifications

Toutes les routes sous /api/v1/notifications utilisent le jeton Bearer. Le destinataire est déduit de la session. Les identifiants de ressource ne remplacent jamais les contrôles d’accès du module cible.

| Méthode | Route relative | Résultat |
|---|---|---|
| GET | /?filter=unread&limit=20 | items et nextCursor. Omettre filter pour tout afficher. Limite de 1 à 100. |
| GET | /unread-count | unread, nombre total de notifications non lues |
| POST | /{id}/read | id et readAt de la première lecture |
| POST | /read-all | updated, nombre de notifications modifiées |

Pour continuer, transmettre nextCursor dans le paramètre before avec le même filtre. Un curseur nul indique la dernière page. Le tri par date puis identifiant reste stable lorsque la notification du curseur passe en lecture. Une notification ou un curseur d’un autre compte renvoie 404.

Chaque élément contient id, kind, message, resourceType, resourceId, createdAt et readAt. Les messages sont en français.

| Événement | Destinataire | Ressource |
|---|---|---|
| PAYMENT_CONFIRMED | Client après allocation au séquestre | checkout |
| ORDER_RECEIVED | Chaque Farmer concerné | order |
| ORDER_READY, DELIVERY_STARTED, ORDER_DELIVERED | Client | order |
| MISSION_ASSIGNED | Rider affecté | mission |
| SUPPORT_REPLY, SUPPORT_RESOLVED | Demandeur | ticket |

Les déclencheurs PostgreSQL enregistrent les événements dans la transaction métier. Une annulation supprime aussi les effets sur la boîte. La clé unique associe destinataire, événement, ressource et révision. Aucun historique antérieur à la migration n’est importé. Une capture en attente de vérification ne déclenche aucune confirmation.

Les applications doivent interroger cette API pour afficher les nouveautés. Aucun push, courriel ou SMS supplémentaire. Les SMS de vérification et de remise restent gérés séparément.
