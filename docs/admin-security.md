# Rôles et sécurité des sessions

Les deux lectures sous /api/v1/admin/security exigent une session ADMIN active avec MFA. Le serveur revérifie les droits dans la transaction de lecture et renvoie Cache-Control no-store.

## GET /access-matrix

Droit requis `users.read`. Pour chaque ligne de rows, afficher une coche dans les colonnes indiquées par roles. Les colonnes sont ADMIN, FARMER, CUSTOMER et RIDER. CUSTOMER regroupe les acheteurs, y compris les grossistes. Le producteur gère ses propres produits et le livreur intervient sur ses missions.

adminPermission identifie le droit administratif associé. grantedToCurrentAdmin indique si le compte connecté le détient. Même un super administrateur ne reçoit pas les opérations réservées à l’acheteur ou au livreur. Les catégories, les commissions et les règles de retrait ont des droits distincts.

Cette matrice de référence est en lecture seule. Les contrôles propres à chaque opération restent applicables, notamment la propriété des ressources et l’état des dossiers.

## GET /sessions?status=ACTIVE&page=1&limit=20

Droits cumulés `security.read` et `sessions.read`. Seul `users.read` en complément autorise le nom actuel. Le registre porte sur les comptes dont le rôle actuel est ADMIN. Les champs inconnus restent nuls. Traiter userAgent comme du texte brut.

- status accepte ACTIVE, EXPIRED ou REVOKED. La révocation est prioritaire sur l’expiration. Sans filtre, tous les états sont inclus.
- total compte les sessions filtrées. La taille de page va de 1 à 100. current signale la session en cours.
- summary.mfaVerifiedAt indique la vérification de la session qui consulte le registre.
- summary.activeSessions compte les sessions non révoquées et non expirées. verifiedActiveSessions limite ce nombre aux comptes actifs avec une preuve MFA sur la session.
- summary.failedLogins24h compte les événements ADMIN de résultat FAILED aux étapes PASSWORD ou MFA entre since inclus et asOf exclu. Les verrouillages et les renouvellements de jetons sont exclus.

Le résumé couvre toutes les pages, indépendamment du filtre. Une liste vide donne items vide et total égal à zéro. Pour la révocation, utiliser la route existante POST /api/v1/admin/users/{userId}/sessions/{sessionId}/revoke avec le droit sessions.revoke et un motif.
