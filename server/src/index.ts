import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import { problemesIdentifiant, problemesMotDePasse } from '@permdps/shared';
import { construireApp } from './app';
import { creerAdmin } from './comptes';
import { baseServeur } from './connexion';
import { migrer, ouvrirBase } from './db';
import { purgerJournal } from './journal';

// Pas de « await » au niveau du fichier : l'hébergeur charge ce fichier avec require().
async function demarrer() {
  if (!process.env.DATABASE_URL) mkdirSync('data', { recursive: true });
  const db = await ouvrirBase();
  await migrer(db);
  // Journal des actions : les lignes trop anciennes sont effacées au démarrage puis chaque jour.
  await purgerJournal(db);
  setInterval(() => { purgerJournal(db).catch((e) => console.error(e)); }, 86_400_000).unref();

  // Premier démarrage sur l'hébergement : crée l'administrateur à partir des variables
  // d'environnement s'il n'en existe aucun. Le mot de passe devra être changé à la connexion.
  const { ADMIN_IDENTIFIANT, ADMIN_INITIALES, ADMIN_MOT_DE_PASSE } = process.env;
  if (ADMIN_IDENTIFIANT && ADMIN_INITIALES && ADMIN_MOT_DE_PASSE
    && !await db.selectFrom('agents').select('id').where('role', '=', 'admin').executeTakeFirst()) {
    const problemes = [...problemesIdentifiant(ADMIN_IDENTIFIANT, ADMIN_INITIALES), ...problemesMotDePasse(ADMIN_MOT_DE_PASSE, ADMIN_IDENTIFIANT)];
    if (problemes.length) throw new Error(`Administrateur initial refusé : ${problemes.join(' ')}`);
    await creerAdmin(db, { identifiant: ADMIN_IDENTIFIANT, initiales: ADMIN_INITIALES, ville: 'Valence' }, ADMIN_MOT_DE_PASSE);
    console.log(`Administrateur ${ADMIN_IDENTIFIANT} créé. Retirez maintenant ADMIN_MOT_DE_PASSE des variables d'environnement.`);
  }

  // En ligne (serveur de base de données, ou « npm start » qui passe --production) : cookie réservé au HTTPS et
  // écoute sur toutes les interfaces. Inutile de définir NODE_ENV sur l'hébergement.
  const production = process.env.NODE_ENV === 'production' || process.argv.includes('--production')
    || baseServeur();
  // En ligne, l'hébergeur place un relais (proxy) devant l'application : TRUST_PROXY=0 si ce n'est pas le cas.
  const relais = Number(process.env.TRUST_PROXY ?? (production ? 1 : 0));
  // Logo de l'organisation (facultatif) : dossier « organisation » à côté de dist/, ou ORGANISATION_DIR.
  const dossierOrganisation = process.env.ORGANISATION_DIR
    ? resolve(process.env.ORGANISATION_DIR)
    : fileURLToPath(new URL('../organisation', import.meta.url));
  const app = await construireApp({ db, cookieSecurise: production, journaliser: true, relais, dossierOrganisation });

  // Vérification de l'hébergement : ne dit rien de la configuration.
  app.get('/api/sante', async () => {
    await db.selectFrom('agents').select('id').limit(1).execute();
    return { ok: true };
  });

  // En production, le même serveur sert l'interface compilée, rangée à côté de lui
  // (dist/server.js → web/dist), quel que soit le dossier courant.
  const interfaceWeb = process.env.WEB_DIR
    ? resolve(process.env.WEB_DIR)
    : fileURLToPath(new URL('../web/dist', import.meta.url));
  if (existsSync(interfaceWeb)) {
    await app.register(fastifyStatic, { root: interfaceWeb });
    app.setNotFoundHandler((req, reply) => {
      // L'interface n'est servie qu'en lecture (GET, HEAD) : toute autre méthode (TRACE, POST…)
      // sur une adresse inconnue reçoit un refus, pas la page d'accueil.
      if (req.url.startsWith('/api/') || !['GET', 'HEAD'].includes(req.method)) {
        return reply.code(404).send({ erreur: 'Introuvable.' });
      }
      return reply.sendFile('index.html');
    });
  }

  // HOST=127.0.0.1 quand un relais HTTPS tourne sur la même machine : l'application n'est alors
  // pas joignable directement depuis le réseau.
  await app.listen({ port: Number(process.env.PORT ?? 3000), host: process.env.HOST || (production ? '0.0.0.0' : '127.0.0.1') });
}

demarrer().catch((erreur) => {
  console.error(erreur);
  process.exit(1);
});
