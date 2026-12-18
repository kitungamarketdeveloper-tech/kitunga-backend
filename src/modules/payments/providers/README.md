# Adaptateurs PSP commerciaux

Ce répertoire documente le contrat TypeScript à implémenter pour CinetPay et
FlexPaie. Il ne contient **aucune** implémentation, aucun client, aucun secret
et aucune simulation de protocole.

## État actuel

- `PAYMENT_PROVIDER=disabled` en production.
- `mock` interdit en production ; le mock local reste `PENDING` et n'expose
  aucun succès via l'API.
- `cinetpay` et `flexpaie` sont des valeurs d'environnement reconnues mais
  **refusées au démarrage** par `validateEnvironment` jusqu'à homologation
  sandbox et branchement d'un adaptateur réel.
- Le webhook `POST /api/v1/payments/webhooks/mock` n'est pas le format
  CinetPay ni FlexPaie.

Voir [payments.md](../../../../docs/payments.md) et
[payments-homologation.md](../../../../docs/payments-homologation.md).

## Contrat (`native-provider.ts`)

`NativePaymentProvider` étend `PaymentProvider` avec trois opérations natives :

| Méthode | Rôle | Interdit |
|---|---|---|
| `start` | Initier un paiement chez le PSP, protocole documenté par le prestataire | Inventer un endpoint, un champ ou une signature |
| `check` | Relire le statut de façon authentifiée | Déduire SUCCESS d'une notification ou d'un timeout |
| `verifyNotification` | Valider la notification **native** (corps brut + en-têtes) | Réutiliser l'enveloppe HMAC Kitunga mock |

Une classe concrète ne doit être ajoutée qu'après :

1. choix du prestataire et lecture de **sa** documentation sandbox ;
2. secrets et identifiants marchand hors Git ;
3. checklist d'homologation (webhooks, idempotence, remboursements, rapprochement) ;
4. suppression du `throw` de boot **uniquement** pour le provider homologué.

Ne pas ajouter de constructeur factice (`new CinetPayProvider(apiKey)` etc.) :
les identifiants, URLs et algorithmes de signature sont ceux du prestataire.
