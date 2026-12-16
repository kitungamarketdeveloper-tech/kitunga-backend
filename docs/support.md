# Assistance — API v1

Toutes les routes requièrent un jeton Bearer. Les clients, Farmers et Riders accèdent uniquement à leurs tickets. Les administrateurs utilisent les mêmes routes avec MFA et support.read. Répondre ou résoudre exige aussi support.manage. Les agents ne peuvent pas créer de ticket au nom d’un tiers.

## Ouvrir un ticket

POST /api/v1/support/tickets

```json
{"category":"DELIVERY","subject":"Livraison retardée","body":"Comment suivre mon colis ?"}
```

Catégories ACCOUNT, ORDER, PAYMENT, DELIVERY et OTHER. Objet de 3 à 150 caractères, texte de 1 à 4 000 caractères après suppression des espaces de début et de fin. Conserver id et version de la réponse. Ne jamais transmettre de PIN, mot de passe ou OTP.

## Consulter les échanges

- GET /api/v1/support/tickets?status=OPEN&page=1&limit=20 renvoie les tickets par dernière modification décroissante. Le filtre est facultatif.
- GET /api/v1/support/tickets/{id}?page=1&limit=20 renvoie le ticket et ses événements par version croissante. La limite maximale est de 100. Un ticket inaccessible au demandeur renvoie 404.

## Répondre ou changer de statut

POST /api/v1/support/tickets/{id}/events

```json
{"version":1,"action":"REPLY","body":"Nous vérifions la livraison."}
```

Chaque action comporte un message visible des deux parties. Le premier message porte la version 1. Une écriture réussie incrémente la version. En cas de 409, relire le ticket et vérifier que l’action reste pertinente.

| État initial | Auteur | Action | Nouvel état |
|---|---|---|---|
| OPEN ou WAITING_USER | Agent | REPLY | WAITING_USER |
| OPEN ou WAITING_USER | Demandeur | REPLY | OPEN |
| OPEN ou WAITING_USER | Agent | RESOLVE | RESOLVED |
| RESOLVED | Demandeur | REOPEN | OPEN |
| Tout état sauf CLOSED | Demandeur | CLOSE | CLOSED |

La clôture est définitive. Un ticket ne déclenche ni litige, ni remboursement, ni notification externe. Le module accepte uniquement du texte.
