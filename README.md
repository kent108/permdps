# permDPS

Site de gestion des astreintes d'un service : planning, échanges, absences et équité.

## Fonctionnement

**Blocs.** Le planning est découpé en blocs **semaine** (lundi → jeudi) et **week-end**
(vendredi → dimanche), chacun avec un titulaire d'astreinte.

- **Nuit** (18h → 8h) : le titulaire, pour les trois villes.
- **Jour en semaine** (8h → 18h) : le titulaire sur sa ville. S'il n'est pas de la ville
  principale, un agent de la ville principale assure une perm de jour (renfort), en général
  une personne différente chaque jour.
- **Week-end** : le titulaire prend son astreinte le vendredi ; du vendredi 18h au lundi 8h,
  il assure jour et nuit pour les trois villes.
- Un agent d'astreinte sur un bloc ne l'est pas sur le bloc voisin.

**Agents.** Chaque agent a une ville, une couleur et ses initiales. L'administrateur gère
leurs aptitudes (jour et nuit, jour seulement, aucune), datées. Les agents saisissent leurs
absences (congés ou indisponibilité, sans motif) ; un quota par ville renvoie les demandes en
trop à l'administrateur.

**Génération.** L'administrateur génère un **brouillon** pour une période (par exemple un
trimestre), le corrige bloc par bloc ou créneau par créneau, puis le **publie**. Rien n'est
visible des agents avant. La génération respecte les aptitudes, absences et alternances,
équilibre nuits, week-ends et renforts au prorata du temps de présence, rattrape les écarts
passés (y compris les compteurs repris du tableur) et espace les blocs d'un même agent.

**Échanges.** Un agent propose un jour, une nuit ou un bloc entier à un collègue éligible ;
le collègue accepte, puis l'administrateur valide.

**Suivi.** Page « À traiter » (créneaux à pourvoir, échanges et congés à valider), bilan
d'équité, export PDF du planning et du tableau mensuel.

**Comptes.** Pas de nom ni d'e-mail : un identifiant et un mot de passe d'au moins
10 caractères, provisoire à la création et à changer à la première connexion.
L'administrateur réinitialise les mots de passe. Notifications dans l'application uniquement.

## Technique

| | |
|---|---|
| Langage | TypeScript (workspaces npm) |
| `shared/` | Moteur de règles en fonctions pures (éligibilité, génération, équité), testé avec Vitest |
| `server/` | API Fastify, requêtes Kysely, PostgreSQL (pilote `pg`) ; PostgreSQL embarqué (PGlite) en développement et pour les tests |
| `web/` | React, Vite, Tailwind CSS |
| Exécution | Node.js 22 ou plus, PostgreSQL (testé en version 19) ; une seule application sert l'API et l'interface compilée |

## Commandes

```bash
npm ci                 # installe exactement les versions du package-lock.json
npm run dev:server     # API sur http://localhost:3000 (base embarquée dans data/)
npm run dev:web        # interface sur http://localhost:5173
npm test               # tests du moteur et de l'API
npm run build          # compile l'interface (web/dist) et le serveur (dist/server.js)
npm start              # lance la version compilée
```

Installation, configuration, sauvegarde et sécurité en production : voir `EXPLOITATION.md`.

Rapport d'audit (sécurité, dépendances, données personnelles, accessibilité, qualité) : voir `AUDIT.md`.

Configuration par variables d'environnement : voir `server/.env.example`. En production,
`DATABASE_URL` désigne la base PostgreSQL (dédiée à l'application) ; les tables sont créées
et mises à jour au démarrage.

Le serveur compilé (`dist/server.js`) contient ses dépendances : en production, il suffit
de Node.js, de `package.json`, de `dist/` et de `web/dist/`.

`sbom.cdx.json` (si présent) liste tous les composants et leurs versions, au format CycloneDX.
