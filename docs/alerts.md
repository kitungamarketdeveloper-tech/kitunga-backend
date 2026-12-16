# Alertes administratives

Les administrateurs doivent avoir une session MFA et la permission alerts.read. Chaque source exige aussi le droit de lecture indiqué ci-dessous. La synthèse et le registre appliquent les mêmes restrictions.

| Source | Permission | Priorité | Clôture automatique |
|---|---|---|---|
| INCIDENT | missions.read | 1 si blocage OTP, 2 sinon | Résolution de l’incident |
| DISPUTE | disputes.read | 1 | Clôture du litige |
| RECONCILIATION | reconciliation.read | 2 | Enregistrement de la revue de l’écart |

## Consulter le registre

GET /api/v1/admin/alerts?status=ACTIVE&page=1&limit=20

La réponse contient items, total, page et limit. Limite maximale de 100. Filtres facultatifs source, priority et status. ACTIVE regroupe OPEN et ACKNOWLEDGED par défaut. CLOSED donne accès à l’historique. Les dossiers de priorité 1 apparaissent en premier, puis les plus anciens de chaque priorité. sourceId désigne l’incident, le litige ou l’écart. Consulter le dossier avec ses propres autorisations pour obtenir le détail.

GET /api/v1/admin/alerts/summary renvoie les effectifs actifs par source, priorité et statut. Les groupes vides sont omis.

## Prendre en charge

POST /api/v1/admin/alerts/{id}/acknowledge exige aussi alerts.acknowledge. Le premier agent enregistre son identifiant et la date. Un nouvel appel du même agent conserve la date initiale. Un autre agent ou une alerte clôturée entraîne une réponse 409. Une alerte inconnue ou hors périmètre renvoie 404 pour un agent habilité à une autre source.

La prise en charge ne modifie pas le dossier, ne valide aucune opération financière et ne réserve pas le traitement du dossier source. Seule une décision du module concerné ferme l’alerte. Une revue de rapprochement atteste un examen et ne garantit aucune correction comptable.

## Déploiement

La migration reprend les dossiers encore ouverts. Les déclencheurs PostgreSQL publient ensuite une seule alerte par source et identifiant dans la transaction métier. Les dossiers déjà clos avant migration ne sont pas importés. Ce registre interne ne déclenche aucun SMS ou push.
