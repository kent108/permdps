# permDPS : rapport d'audit avant mise en service

**Version auditée** : archive du 30/11/2026 (code `1e2dc1d`), version PostgreSQL. La durée maximale
de session (§ 3.2), ajoutée ensuite, est couverte par ses propres tests.
**Objet** : vérifier que l'application peut être installée sur un serveur de l'administration :
sécurité d'abord, puis dépendances, données personnelles, accessibilité, qualité et exploitation.

## 1. Synthèse

| Domaine | Résultat | Points ouverts |
|---|---|---|
| Sécurité applicative | 37 tests d'intrusion sur 37 réussis ; contrôle d'accès vérifié route par route | 1 moyen, 4 faibles, 3 informatifs (§ 3.3) |
| Dépendances | 0 vulnérabilité connue (`npm audit`) ; 268 paquets, tous du registre npm, empreintes sha512 | versions majeures plus récentes disponibles (§ 4) |
| Licences | production : MIT, ISC, BSD, BlueOak uniquement | aucun |
| Données personnelles | pas de nom ni d'e-mail ; journal effacé après un an | durée de conservation des plannings et des comptes à fixer (§ 5) |
| Accessibilité | 0 non-conformité automatique sur 10 écrans (WCAG 2.1 AA) | audit RGAA manuel et déclaration d'accessibilité à prévoir (§ 6) |
| Qualité | TypeScript strict ; 160 tests ; couverture 99,7 % (moteur), 92 % (serveur) | pas d'analyseur statique configuré (§ 7) |
| Performance | 170 ms en médiane sous 20 requêtes simultanées, aucune erreur | aucun |
| Exploitation | guide `EXPLOITATION.md` ; installation suivie et vérifiée pas à pas | liste de contrôle de mise en production (§ 9) |

**Avis** : aucun point bloquant. Le point moyen restant (authentification par mot de passe
seul) se traite par la configuration de l'environnement : accès depuis le réseau interne
uniquement (§ 10). La durée maximale de session, relevée pendant l'audit, est corrigée.

## 2. Périmètre et méthode

- **Code** : serveur (API Fastify, PostgreSQL), interface (React), moteur de règles. L'archive
  a été installée dans un dossier vierge (`npm ci`, `npm run build`) et lancée en mode
  production, derrière aucune autre protection, sur une base PostgreSQL neuve.
- **Revue du code** : chaque route de l'API, son contrôle d'accès et la vérification de
  propriété des données ; accès à la base, en-têtes, gestion des sessions et des erreurs.
- **Tests d'intrusion** : 37 contrôles automatisés contre l'application en marche (annexe A).
- **Dépendances** : `npm audit`, analyse du fichier de verrouillage (origines, empreintes,
  licences, scripts d'installation), versions disponibles.
- **Accessibilité** : axe-core 4.10 sur les critères WCAG 2.1 A et AA, ordinateur et téléphone.
- **Qualité et performance** : couverture des tests (v8), mesure de charge simple.

Limites : pas de test avec le relais HTTPS ni l'annuaire de l'administration ; tests de charge
sur un poste de travail, pas sur le serveur cible ; audit d'accessibilité automatique seulement.

## 3. Sécurité

### 3.1 Ce qui est en place

| Mesure | Détail | Vérifié par |
|---|---|---|
| Mots de passe | empreinte scrypt salée (N = 2^15), jamais en clair ; au moins 10 caractères, 4 types de caractères, sans l'identifiant ; provisoire à la création et à la réinitialisation | code, tests |
| Connexion | message identique que le compte existe ou non ; temps de réponse identique (117 ms / 117 ms) ; blocage 15 min après 5 échecs ; 10 essais par minute et par adresse | tests d'intrusion |
| Sessions | jeton aléatoire de 256 bits, stocké en base sous forme d'empreinte ; nouveau jeton à chaque connexion ; cookie `HttpOnly`, `Secure`, `SameSite=Strict` ; fin après 3 h d'inactivité et au plus tard 12 h après la connexion ; déconnexion effective côté serveur ; réinitialisation et désactivation ferment les sessions | tests d'intrusion, tests |
| Contrôle d'accès | 23 routes protégées refusent sans session ; les 18 routes d'administration refusent un agent ; un agent n'agit que sur ses propres absences et les échanges qui le concernent | tests d'intrusion, revue |
| Injections | toutes les requêtes en base sont paramétrées (aucun SQL écrit à la main) ; injections sans effet | revue, tests d'intrusion |
| XSS | aucun champ de texte libre affiché ; saisies validées (initiales, couleurs, identifiants) ; React échappe l'affichage ; CSP sans script en ligne | revue, tests d'intrusion |
| Requêtes d'un autre site | `SameSite=Strict` et contrôle de l'en-tête `Origin` sur toute modification | tests d'intrusion |
| En-têtes | CSP limitée au site, HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Cross-Origin-Opener-Policy` ; ni `Server` ni `X-Powered-By` ; API non mise en cache | tests d'intrusion |
| Erreurs | aucun détail technique renvoyé ; identifiants d'adresse invalides refusés (404) ; corps limité à 100 Ko | tests d'intrusion |
| Fichiers | aucun accès aux fichiers du serveur (traversée de répertoires, sources, configuration) ; pas de carte des sources publiée | tests d'intrusion |
| Ressources externes | aucune : fontes et scripts servis par l'application ; aucune connexion sortante | revue, navigateur |
| Traçabilité | journal des actions en base (auteur, action, objet, résultat, IP), sans mot de passe ni identifiant inconnu saisi ; effacé après un an | tests |

### 3.2 Corrigé pendant l'audit

| Constat | Correction |
|---|---|
| Une requête TRACE, POST ou PUT sur une adresse de l'interface recevait la page d'accueil (code 200) | refus 404 pour toute méthode autre que GET et HEAD |
| Un identifiant invalide ou trop grand dans l'adresse provoquait une erreur interne avec PostgreSQL | refus 404 avant l'accès à la base ; testé sur toutes les routes |
| Une origine illisible (`Origin: null`) provoquait une erreur interne | refus 403 |
| Pas de durée maximale de session : une session utilisée régulièrement ne s'arrêtait jamais (seule l'inactivité de 3 h y mettait fin) | fin au plus tard 12 h après la connexion, vérifiée à chaque requête ; 3 tests ajoutés |

### 3.3 Points ouverts

| N° | Niveau | Constat | Recommandation |
|---|---|---|---|
| S2 | Moyen | Authentification par mot de passe seul, sans second facteur ni annuaire de l'administration | n'exposer l'application que sur le réseau interne ou derrière un accès sécurisé ; étudier une connexion par l'annuaire si la politique l'exige |
| S3 | Faible | Mot de passe d'au moins 10 caractères : conforme à la recommandation CNIL avec blocage, en dessous des 12 caractères souvent retenus | passer à 12 si la politique interne l'exige (un seul paramètre) |
| S4 | Faible | Sans `DATABASE_URL`, et si les dépendances de développement sont installées, l'application démarre sur une base embarquée vide au lieu de signaler l'erreur | toujours définir `DATABASE_URL` ; après compilation, l'exécution ne nécessite pas `node_modules` (§ 4 du guide) |
| S5 | Faible | Le blocage après 5 échecs peut être déclenché volontairement pour gêner un collègue dont on connaît l'identifiant | compromis habituel ; les échecs sont visibles dans le journal |
| S6 | Faible | La limite d'essais est tenue en mémoire, par instance | une seule instance est prévue ; avec plusieurs instances, une limite par compte suffit (déjà en place) |
| S7 | Information | Le cookie de session n'a pas le préfixe `__Host-` | durcissement possible, sans effet sur l'usage |
| S8 | Information | La vérification des signatures du registre (`npm audit signatures`) n'a pas pu être faite depuis le réseau de développement | à lancer depuis le réseau du service informatique |
| S9 | Information | Un administrateur peut créer d'autres administrateurs et tout modifier | organisationnel ; chaque action est tracée dans le journal |

## 4. Dépendances et chaîne d'approvisionnement

- **Vulnérabilités** : `npm audit` : 0, en production comme en développement.
- **Origine** : 268 paquets tiers, tous téléchargés depuis `registry.npmjs.org`, chacun avec
  son empreinte sha512 dans `package-lock.json` ; versions figées (`.npmrc` : `save-exact`).
- **En production** : 91 paquets, tous inclus dans `dist/server.js` (Fastify et ses extensions,
  Kysely, pilote `pg`, React). Licences : MIT (75), ISC (6), BlueOak-1.0.0 (6), BSD-3-Clause (4).
- **Outils de compilation** : 176 paquets. Une seule licence à réciprocité (MPL-2.0, outil
  CSS `lightningcss`), utilisé à la compilation et absent de l'application livrée.
- **Scripts d'installation** : `esbuild` (choix du binaire de la plateforme) ; `fsevents` (macOS
  seulement). Aucun autre paquet n'exécute de code à l'installation.
- **Inventaire** : `sbom.cdx.json` (CycloneDX 1.5) liste tous les composants et leurs versions.
- **Versions majeures plus récentes disponibles**, sans vulnérabilité connue sur celles
  utilisées : React 19 (18 utilisé), Vite 8 (7), `@fastify/static` 11 et `@fastify/rate-limit`
  11 (10), TypeScript 7 (5.9). À planifier lors d'une maintenance, avec les tests.
- **Node.js** : 22 ou plus. Le support de Node.js 22 s'arrête en avril 2027 : prévoir Node.js 24.

## 5. Données personnelles

| Données | Finalité | Conservation |
|---|---|---|
| Identifiant de connexion, initiales, ville, couleur, rôle | comptes et planning | tant que le compte existe ; un compte se désactive, il n'est pas supprimé |
| Empreinte du mot de passe | authentification | tant que le compte existe |
| Aptitudes, alternances, absences (dates, type « congés » ou « indisponibilité », jamais de motif) | règles de planification | jusqu'à suppression par l'administrateur |
| Plannings, échanges, compteurs | organisation des astreintes, équité | jusqu'à suppression du planning |
| Journal des actions, dont adresses IP | sécurité, traçabilité | 365 jours (`JOURNAL_JOURS`), effacement automatique |
| Sessions | connexion | 3 h d'inactivité ou 12 h après la connexion |

- Aucun nom, prénom ni adresse e-mail ; aucune notification hors de l'application ; aucun
  transfert vers un tiers ni hors de l'Union européenne ; aucun cookie autre que la session.
- **R1** : les comptes désactivés et les plannings anciens sont conservés sans limite. Fixer une
  durée dans le registre des traitements (par exemple 3 ans) ; une purge automatique peut être
  ajoutée.
- **R2** : inscrire le traitement au registre et recueillir l'avis du délégué à la protection
  des données ; la nécessité d'une analyse d'impact est à apprécier par lui (données de
  gestion du personnel, sans donnée sensible).

## 6. Accessibilité

- **Résultat automatique** : 0 non-conformité aux critères WCAG 2.1 A et AA sur 10 écrans :
  connexion ; administrateur : Planning (avec et sans éditeur de bloc), À traiter, Équité,
  Agents, Journal ; agent sur téléphone : Mes astreintes, Planning du service, Mes absences.
- **Corrigé pendant l'audit** : le panneau défilant du Planning n'était pas atteignable au clavier.
- **Limites** : un test automatique couvre une partie seulement des critères du RGAA. Pour un
  service public, intranet compris, prévoir un audit RGAA complet (clavier, lecteur d'écran,
  contrastes en situation) et publier une déclaration d'accessibilité.

## 7. Qualité du code

- TypeScript en mode strict (`strict`, `noUncheckedIndexedAccess`) dans les trois parties.
- Taille : moteur de règles 908 lignes, serveur 1 888, interface 4 288 ; tests 2 036 lignes.
- Tests : 160 (77 moteur, 83 serveur), tous au vert ; ils tournent sur PostgreSQL embarqué.
- Couverture des lignes : 99,7 % pour le moteur de règles, 92,3 % pour le serveur.
- Architecture : règles métier en fonctions pures, séparées de l'API ; accès à la base isolé
  dans un seul fichier (`server/src/connexion.ts`) ; évolutions du schéma par migrations.
- **Q1** (information) : pas d'analyseur statique (ESLint ou équivalent) configuré ; le service
  informatique peut appliquer le sien.

## 8. Performance

Mesurée sur un poste de travail chargé, base PostgreSQL embarquée, 9 agents et un trimestre publié :

| Requête | Débit | Médiane | 95e centile | Erreurs |
|---|---|---|---|---|
| Planning publié (`/api/planning`), 20 simultanées | 113 / s | 170 ms | 230 ms | 0 |
| Page d'accueil, 20 simultanées | 537 / s | 35 ms | 51 ms | 0 |

Largement suffisant pour une équipe de quelques dizaines de personnes.

## 9. Exploitation : liste de contrôle de mise en production

- [ ] Base PostgreSQL dédiée, utilisateur propriétaire, connexion chiffrée si la base est distante.
- [ ] `DATABASE_URL` défini (sinon voir S4) ; `HOST=127.0.0.1` si le relais est sur la même machine.
- [ ] Relais HTTPS avec certificat ; HTTP redirigé vers HTTPS.
- [ ] Application en service (exemple systemd dans `EXPLOITATION.md`), compte dédié sans droits.
- [ ] Premier administrateur créé, variables `ADMIN_*` retirées ensuite.
- [ ] Sauvegarde quotidienne (`pg_dump`) et restauration testée.
- [ ] Supervision de `GET /api/sante` ; collecte et conservation des journaux techniques.
- [ ] `npm audit` et `npm audit signatures` relancés avant chaque mise à jour.
- [ ] Accès limité au réseau interne (S2).
- [ ] Registre des traitements et durées de conservation (R1, R2).
- [ ] Logo de l'organisation, si autorisé (`EXPLOITATION.md`, § 8 bis).

## 10. Plan d'action recommandé

| Priorité | Action | Effort |
|---|---|---|
| Avant la mise en production | S2 : accès depuis le réseau interne uniquement | configuration |
| Avant la mise en production | R1, R2 : registre, durées de conservation | organisationnel |
| Avant la mise en production | S3 : 12 caractères si la politique interne l'exige | très court |
| Après la mise en service | audit RGAA complet et déclaration d'accessibilité | moyen |
| Maintenance | versions majeures des dépendances, Node.js 24 avant avril 2027 | moyen |

## Annexe A. Tests d'intrusion (37 contrôles, tous réussis)

| Domaine | Contrôle |
|---|---|
| En-têtes (×3 adresses) | CSP stricte ; HSTS, `nosniff`, `X-Frame-Options`, `Referrer-Policy` ; ni `Server` ni `X-Powered-By` |
| En-têtes | réponses de l'API non mises en cache |
| Session | cookie `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/` |
| Session | nouveau jeton à chaque connexion (pas de fixation de session) |
| Session | jeton long et aléatoire (43 caractères) |
| Session | après déconnexion, le jeton ne vaut plus rien côté serveur |
| Session | changer de mot de passe garde la session courante (les autres sont fermées) |
| Accès | sans session, les 23 routes protégées refusent (401) |
| Accès | un agent est refusé sur les 18 routes d'administration (403) |
| Accès | un cookie inventé est refusé |
| Accès | un agent ne supprime pas l'absence d'un autre |
| Accès | un agent n'agit pas sur un échange qui ne le concerne pas |
| Requêtes | modification envoyée depuis un autre site refusée |
| Requêtes | injection SQL dans l'identifiant de connexion sans effet |
| Requêtes | injection SQL dans un paramètre d'adresse sans effet |
| Requêtes | balise HTML ou valeur exotique refusées à la saisie |
| Requêtes | JSON invalide refusé sans détail interne |
| Requêtes | corps trop volumineux refusé (413) |
| Requêtes (×7 adresses) | aucun accès aux fichiers du serveur (`../`, encodages, sources, `.env`) |
| Requêtes | méthode TRACE refusée |
| Requêtes | contrôle de santé sans information de configuration |
| Connexion | temps de réponse identique pour un compte existant ou non |
| Connexion | au-delà de 10 essais par minute, refus (429) |
