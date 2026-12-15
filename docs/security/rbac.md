# RBAC et administration des comptes

Les quatre rôles applicatifs sont CUSTOMER, FARMER, RIDER, ADMIN. Les inscriptions Market et Farmer sont distinctes ; les Rider et Admin sont provisionnés. Un ADMIN ordinaire n'a aucun droit sans habilitation explicite. Le premier super-administrateur est provisionné uniquement par commande serveur ; consulter [Admin Auth](admin-auth.md). Les sessions ADMIN doivent avoir passé le MFA.

Les endpoints `/api/v1/admin/users` exigent une session active et une permission actuelle. Liste, détail et sessions : users.read ; suspension : users.manage ; journal : audit.read ; révocation : sessions.revoke. Seul le super-administrateur peut modifier les rôles autorisés (hors Rider/Admin), attribuer des habilitations ou agir sur un autre administrateur. Les mutations sur soi-même et le super-administrateur sont interdites. Une modification de rôle ou de permissions et une suspension révoquent les sessions. Les raisons sont obligatoires et les opérations sont journalisées dans la même transaction. Le trigger SQL interdit UPDATE/DELETE sur access_audit ; ce n'est pas une protection contre un administrateur PostgreSQL ou TRUNCATE. L'audit global sera développé ultérieurement.

La liste est paginée et filtrable par rôle et fragment du téléphone. Les réponses excluent PIN, OTP, refresh tokens. Les consultations de sessions et d'audit retournent au maximum 100 entrées récentes. Les accès sont contrôlés côté serveur et non via les claims d'un JWT ancien.

Alpha.11 : sessions.read et security.read sont requis respectivement pour les sessions administratives et le registre des connexions. Les comptes secondaires doivent recevoir ces permissions explicitement. Voir [sessions](sessions.md).
