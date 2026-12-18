# Homologation sandbox PSP — checklist

Ce document est une **checklist opératoire**. Il ne spécifie aucun endpoint, champ, algorithme de signature, code d'erreur ni montant CinetPay ou FlexPaie. Ces éléments proviennent exclusivement de la documentation du prestataire retenu, une fois le choix commercial fait.

Tant que l'homologation n'est pas signée, `PAYMENT_PROVIDER` reste `disabled` en production et `cinetpay` / `flexpaie` **font échouer le démarrage**. Voir [payments.md](payments.md) et le contrat TypeScript `src/modules/payments/providers/`.

## Préalables

- [ ] Prestataire choisi (CinetPay **ou** FlexPaie) et contrat / accès sandbox obtenus auprès de lui.
- [ ] Documentation officielle sandbox (initiation, statut, notification, remboursement, relevés) lue et archivée en interne, hors Git si confidentielle.
- [ ] Identifiants marchand, secrets de signature et URLs sandbox stockés hors dépôt (Dokploy / coffre), jamais dans le code ni dans un constructeur factice.
- [ ] Séquestre, ledger, idempotence d'intention et `PAYMENT_WEBHOOK_SECRET` mock compris comme **distincts** du protocole natif.
- [ ] Environnement sandbox isolé : pas de fonds réels, pas de bascule production.

## Sandbox — initiation et statut

- [ ] `start` utilise le protocole **natif** documenté par le prestataire (pas l'enveloppe Kitunga mock).
- [ ] L'identifiant d'idempotence marchand est l'id d'intention Kitunga ; un retry applicatif ne crée pas un second encaissement chez le PSP.
- [ ] Timeouts d'appel inférieurs à la durée de claim du worker de rapprochement ; un timeout reste `UNKNOWN`, jamais `FAILED` inventé.
- [ ] `check` interroge le statut de façon authentifiée ; `SUCCESS` / `FAILED` seulement si identité marchand, référence PSP, devise et montant concordent exactement avec l'intention.
- [ ] Une divergence produit une observation `MISMATCH` et laisse l'intention `UNKNOWN` (sauf déjà terminale).
- [ ] Le mock local n'est pas utilisé pour conclure l'homologation.

## Webhooks natifs

- [ ] URL sandbox HTTPS dédiée, distincte de `POST /api/v1/payments/webhooks/mock`.
- [ ] Validation de la **signature native** du prestataire (algorithme, canonicalisation, en-tête, fenêtre d'horloge : ceux de sa doc).
- [ ] Comparaison en temps constant ; rejet si secret absent ou trop court côté Kitunga.
- [ ] Une notification acceptée déclenche uniquement `check` ; elle ne transporte pas un statut que Kitunga appliquerait tel quel.
- [ ] Rejeu : même événement natif ignoré après acceptation ; événement modifié détecté (identité d'événement côté PSP, pas le hash mock).
- [ ] Corps brut conservé le temps de vérifier la signature (pas de re-sérialisation JSON inventive).

## Idempotence

- [ ] Même `requestId` + mêmes paramètres checkout → retour de l'intention existante, aucun second `start`.
- [ ] Référence PSP unique et stable ; collision avec une autre intention → refus / `UNKNOWN`, pas de crédit.
- [ ] Capture ledger `PAYMENT_CAPTURE` unique par `paymentId`.
- [ ] Worker de polling : pas de réémission d'ordre ; claim PostgreSQL respecté.
- [ ] Crash après `INITIATING` : reprise par `check`, pas par un nouvel appel d'initiation.

## Remboursements

- [ ] Circuit Kitunga actuel : remboursement intégral des captures `CAPTURED_REVIEW` non allouées uniquement (voir [disbursements.md](disbursements.md)). Toute autre forme (partiel, post-allocation, litige) est hors homologation de ce checklist.
- [ ] L'adaptateur de décaissement/remboursement utilise le protocole **natif** du prestataire pour un remboursement lié à la transaction originale — sans inventer un numéro Mobile Money de substitution.
- [ ] Idempotence du remboursement chez le PSP (identifiant Kitunga du décaissement).
- [ ] `SUCCESS` / `FAILED` de remboursement uniquement après `check` authentifié ; timeout → `UNKNOWN`, fonds restant réservés.
- [ ] Pas de retry automatique d'un remboursement `UNKNOWN` ou `FAILED`.

## Rapprochement

- [ ] Import de relevés selon le format **normalisé Kitunga** déjà en place ([reconciliation.md](reconciliation.md)) **ou** connecteur d'export natif du prestataire s'il est documenté — ne pas inventer un parseur de fichier.
- [ ] Périmètre sandbox : période close, devise unique, références croisées avec les intentions et décaissements.
- [ ] Anomalies (`AMOUNT_MISMATCH`, `MISSING_FROM_STATEMENT`, etc.) examinées ; `REVIEWED` ≠ correction financière automatique.
- [ ] Contrôles internes (intentions `UNKNOWN`, captures tardives) passés avant toute demande d'activation production.
- [ ] Le worker ne poll pas un PSP désactivé ; une fois l'adaptateur branché, timeouts < durée de claim.

## Décision d'activation (hors de cette version)

- [ ] Recette sandbox signée (paiements, notifications, un remboursement éligible, un relevé).
- [ ] Revue de secrets, rotation, et liste d'IPs / URLs autorisées côté prestataire.
- [ ] Levée **ciblée** du `throw` de boot pour le seul provider homologué ; l'autre reste refusé.
- [ ] `PAYMENT_PROVIDER` production = ce provider ; mock toujours interdit.
- [ ] Plan de bascule arrière : remettre `disabled` sans perte comptable (intentions déjà capturées restent la source de vérité ledger).

Aucune case de ce document n'autorise à activer un PSP dans le code actuel.
