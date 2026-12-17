# Supervision des livraisons

## Contrat

- REST `GET /api/v1/admin/tracking/fleet?after=<uuid>`: 200 missions non clôturées par page, tri stable par identifiant, `nextAfter` indique une suite. Pas de pagination par offset.
- Socket.IO namespace `/tracking`, événement `subscribe:fleet`, réponse `tracking:fleet` toutes les 10 secondes: instantané borné aux 1 000 premières missions non clôturées. Si `nextAfter` est non nul, le flux n'est pas exhaustif. Utiliser le registre REST pour la suite. Un instantané est un remplacement, non un delta.
- Chaque réponse contient `asOf`, `items`, `nextAfter`. Aucun GPS périmé ou inéligible n'est affiché. Seuls les champs sélectionnés sont exposés. Ni données client, ni adresse, ni identifiants de session.
- ADMIN actif, MFA, `missions.read` et `riders.location.read`, contrôlés dans la transaction de lecture à chaque réponse. Session révoquée = arrêt de diffusion. Audit à chaque lecture REST et à l'ouverture d'un abonnement. Limite REST 60/minute.
- La vue REST et le flux sont bornés pour limiter les lectures et la taille des réponses. La capacité réelle sous charge reste à mesurer. Au-delà de 1 000 missions, ne pas présenter le flux comme une couverture exhaustive. Relais BFF, agrégation multi-pages et cartographie définitive restent à intégrer.

## Non-régression

Les contrats de tracking individuel Market et Rider restent inchangés. La validation d'accès est partagée avec le service individuel.
