> Transition alpha.5 : la connexion Admin par PIN est désactivée. Le bootstrap et les accès administratifs seront adaptés lors de l’étape 07. Ne pas utiliser cette version en production.

# RBAC et administration des comptes

Les quatre rôles applicatifs sont CUSTOMER, FARMER, RIDER, ADMIN. Les comptes enrôlés sont CUSTOMER par défaut. Un ADMIN ordinaire n'a aucun droit administratif sans habilitation explicite. Le super-administrateur initial est provisionné exclusivement par commande serveur, jamais par HTTP. L'opérateur doit contrôler l'identité du titulaire du numéro avant cette opération.

Après migrations et inscription du titulaire via le flux OTP, exécuter dans le conteneur API (ou un shell serveur autorisé) :

```sh
BOOTSTRAP_ADMIN_PHONE='+243XXXXXXXXX' node dist/scripts/bootstrap-admin.js
```

Remplacer le numéro par le numéro réel. La commande refuse un second amorçage. Le titulaire doit se reconnecter après promotion. Aucun compte par défaut ni PIN prédéfini. La livraison SMS réelle reste à intégrer. La procédure de secours et le MFA renforcé pour les administrateurs restent à définir avant production.

Les endpoints `/api/v1/admin/users` exigent une session active et une permission actuelle. Liste, détail et sessions : users.read ; suspension : users.manage ; journal : audit.read ; révocation : sessions.revoke. Seul le super-administrateur peut modifier un rôle, attribuer des habilitations ou agir sur un autre administrateur. Les mutations sur soi-même et le super-administrateur sont interdites. Une modification de rôle ou de permissions et une suspension révoquent les sessions. Les raisons sont obligatoires et les opérations sont journalisées dans la même transaction. Le trigger SQL interdit UPDATE/DELETE sur access_audit ; ce n'est pas une protection contre un administrateur PostgreSQL ou TRUNCATE. L'audit global sera développé ultérieurement.

La liste est paginée et filtrable par rôle et fragment du téléphone. Les réponses excluent PIN, OTP, refresh tokens. Les consultations de sessions et d'audit retournent au maximum 100 entrées récentes. Les accès sont contrôlés côté serveur et non via les claims d'un JWT ancien.
