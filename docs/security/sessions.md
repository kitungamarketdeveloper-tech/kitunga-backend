# Users, RBAC et sessions — alpha.11

Répertoire GET /api/v1/admin/users : page, limit, role, phone, search (noms, exploitation, organisation, matricule, email, téléphone), status ACTIVE/SUSPENDED/PENDING_ACTIVATION. Le statut d'authentification est distinct du KYC et de la disponibilité Rider. Les réponses incluent l'identité initiale et la dernière activité observée, pas les hashes. Les profils métiers détaillés restent gérés séparément. La dernière activité provient des sessions, pas d'une géolocalisation ni d'une présence temps réel.

GET /api/v1/admin/users/:id/sessions : sessions.read, pagination et filtre status ACTIVE/EXPIRED/REVOKED. La réponse précédemment tableau simple devient un objet paginé (adaptation frontend à prévoir).
POST /api/v1/admin/users/:id/sessions/:sessionId/revoke : sessions.revoke, reason obligatoire. La révocation globale existante reste disponible. Comptes Admin protégés : super-admin seulement pour les mutations, pas de mutation sur soi-même ou super-admin via routes administratives.
GET /api/v1/auth/sessions : sessions personnelles, pagination/filtre et session courante.
POST /api/v1/auth/sessions/:id/revoke : uniquement une session de son propre compte.
POST /api/v1/auth/sessions/revoke-others : conserve la session courante.
GET /api/v1/admin/security/login-events : security.read, filtres role/outcome et pagination. Les identifiants sont pseudonymisés par HMAC côté stockage ; aucune empreinte n'est exposée par l'API. SUCCESS, FAILED, LOCKED, MFA_REQUIRED, REPLAY (refresh réutilisé). Les validations DTO, refus Redis en amont et erreurs d'infrastructure ne sont pas enregistrés ici ; ce n'est pas un journal réseau exhaustif.

Les sessions enregistrent IP observée par Express, user-agent fourni par le client (tronqué, caractères de contrôle supprimés), date de création, dernière activité et MFA. L'IP peut être celle du proxy ; aucun X-Forwarded-For non fiable n'est interprété et aucune identification matérielle garantie. La date de création, IP, appareil et activité historiques restent nulles si inconnues. Les mises à jour d'activité sont limitées à une par minute sur les requêtes protégées ; refresh met aussi à jour l'activité.

Révocation individuelle : annule aussi les autorisations financières non consommées et demandes liées à la session. Les JWT sont vérifiés contre la session serveur. Les autres contrôles de compte, rôle et MFA restent applicables. Les sessions et événements sont des données personnelles : accès restreint, politique de conservation/purge et configuration de proxy à valider avant production. Tests d'intégration PostgreSQL et concurrence à compléter.
