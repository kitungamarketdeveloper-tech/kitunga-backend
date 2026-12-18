# Audit de sécurité des dépendances
La CI dédiée examine le lockfile pnpm versionné sans exécuter de scripts des dépendances. Une vulnérabilité high/critical dans l'arbre de production, ou critical dans l'arbre complet, fait échouer le contrôle. Les autres résultats sont visibles et doivent être analysés; une erreur réseau ou du registre ne constitue pas un audit réussi.
Ne pas utiliser de correction forcée automatique : vérifier la portée de chaque avis, sélectionner une mise à jour compatible, régénérer le lockfile avec pnpm 10.11.0 et exécuter les tests, migrations et smoke Docker avant fusion. Aucun secret applicatif n'est requis. Ne jamais exposer de jeton de registre dans les journaux.
La protection des branches doit être configurée par l'administrateur du dépôt pour rendre ce contrôle obligatoire. Cet audit ne remplace ni la revue de code, ni les tests d'intrusion, ni un scan des images de base et des paquets système.

## Remédiation — 18 décembre 2026

Résolution ciblée sur une branche de travail isolée, à partir du registre npm (jobs 50189959788 et 50190205766).
- AWS SDK S3 et presigner : 3.887.0 → 3.1193.0.
- NestJS runtime et testing : 11.1.6 → 11.2.14 ; Swagger 11.4.8 ; CLI 11.0.24.
- Prisma et client : 6.15.0 → 6.19.3, sans changement de version majeure.
- Sharp : 0.34.5 → 0.35.6.
- Surcharges limitées à @prisma/config : deepmerge-ts 8.0.0 et effect 3.22.1. La première traverse une version majeure transitive : les migrations et la génération du client Prisma doivent être validées en CI avant fusion. Réexaminer les surcharges lors d'une future mise à jour de Prisma.

L'audit du candidat verrouillé rapporte 0 critique, 0 élevée, 1 modérée en production (uuid via BullMQ) et 7 modérées dans l'arbre complet (dont glob/minimatch via l'outillage). Les avis modérés restent à analyser. Ce résultat ne garantit pas l'absence de vulnérabilité dans l'application, le système ou les images de base. Aucune exclusion d'avis ni désactivation de l'audit n'est utilisée. La CI complète reste nécessaire avant fusion.

## Avis modéré — uuid via BullMQ (GHSA-w5hq-g745-h8pq)

- **Avis** : [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq) / CVE-2026-41907, sévérité **moderate** (CVSS 6.3).
- **Défaut** : les API `uuid` `v3()`, `v5()` et `v6()` n'appliquent pas de contrôle de bornes sur un tampon de sortie fourni par l'appelant (`buf` / `offset`). Écriture hors bornes silencieuse (CWE-787). `v4()` / `v1()` / `v7()` rejettent déjà un `RangeError`.
- **Portée dans cet arbre** : dépendance **transitive** de `bullmq@5.58.5` (`uuid@11.1.0`, affecté : `<11.1.1`). Kitunga n'appelle pas `uuid` directement ; BullMQ s'en sert surtout pour des identifiants de jobs (chemin `v4` / aléatoire, hors du défaut `v3`/`v5`/`v6` si aucun tampon externe n'est passé).
- **Correctifs amont** : `uuid@11.1.1` (même ligne 11), `12.0.1`, `13.0.1`, `14.0.0`. BullMQ a ensuite **remplacé** `uuid` par `crypto.randomUUID` / `randomBytes` à partir de **5.76.2** (uuid 14 cassait le support Node 18 encore affiché par BullMQ).
- **Pourquoi pas de force-fix ici** : une surcharge `pnpm.overrides` vers `uuid@14` ou un saut majeur de BullMQ n'a pas été validée (lockfile, worker, types). `uuid@11.1.1` serait a priori compatible avec la ligne actuelle, mais doit être régénéré avec pnpm 10.11.0, puis typecheck, tests et smoke worker **avant** fusion. Ne pas corriger à l'aveugle.

Réexaminer à la prochaine mise à jour de BullMQ. Ne pas masquer l'avis dans l'audit CI.
