# Journal d’audit

GET /api/v1/admin/audit et GET /api/v1/admin/audit/{id} nécessitent une session administrateur active avec MFA et audit.read. Les réponses portent Cache-Control no-store. Le nom actuel de l’administrateur et sa recherche exigent aussi users.read. Le registre des connexions reste accessible séparément avec security.read.

## Consultation

Exemple de filtre pour les suspensions de décembre 2026

```
GET /api/v1/admin/audit?from=2026-12-01&to=2026-12-31&category=SUSPENSION&page=1&limit=20
```

- Dates inclusives à Kinshasa, 30 jours par défaut et 366 au maximum. Les horodatages des événements sont en UTC.
- Filtres exacts actorId, targetId, action et category. La recherche term porte sur les identifiants acteur et cible, le code action et le nom administratif autorisé.
- Catégories APPROVAL, REQUEST, REJECTION, SUSPENSION, SETTINGS et OTHER. La pagination accepte 1 à 100 lignes.
- summary.total, summary.administrators et summary.categories concernent toute la sélection. Le nombre d’administrateurs distincts porte uniquement sur les événements dont le rôle ADMIN est enregistré. Les événements antérieurs à la migration restent consultables avec actorRole nul.

## Intégrité et confidentialité

Les déclencheurs PostgreSQL bloquent UPDATE, DELETE et TRUNCATE sur access_audit. Une correction demande une nouvelle entrée. Le rôle provient du compte lors de l’insertion. La protection ne garantit pas l’intégrité face au propriétaire de la base capable de désactiver les déclencheurs. Aucun archivage ou effacement automatique n’est programmé.

Les deux vues du journal et l’historique par utilisateur utilisent une liste de champs autorisés. Les décisions KYC peuvent exposer les identifiants de demande et de document, sans lien de téléchargement. Les changements de compte et de préférences conservent les valeurs avant et après lorsqu’elles existent. Les interventions du support indiquent la version du ticket sans son texte. Une reprise identique de la même alerte ne génère pas de seconde entrée.

Les motifs autorisés sont limités à 500 caractères et certains motifs sensibles courants sont masqués. Ce filtrage ne garantit pas l’anonymisation des textes libres. Ne jamais saisir de secret ou de document dans un motif. Le journal couvre les opérations instrumentées et ne constitue pas une capture exhaustive de toutes les requêtes.
