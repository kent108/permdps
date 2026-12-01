import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import type { Kysely, Selectable } from 'kysely';
import { problemesIdentifiant, problemesMotDePasse, VILLES, type Ville } from '@permdps/shared';
import { insererId } from './connexion';
import { brancherJournal, routesJournal } from './journal';
import { routesOrganisation } from './organisation';
import type { Schema, TableAgents } from './db';
import { routesAbsences } from './absences';
import { routesEchanges } from './echanges';
import { routesPlanning } from './planning';
import {
  empreinteJeton, hacherMotDePasse, motDePasseProvisoire, nouveauJeton, verifierMotDePasse,
} from './secrets';

const COOKIE = 'permdps_session';
/** Déconnexion après 3 heures sans activité ; chaque requête repousse l'échéance. */
export const INACTIVITE_MS = 3 * 3600 * 1000;
/** Durée maximale d'une session, même utilisée sans interruption : ensuite, reconnexion. */
export const DUREE_MAX_SESSION_MS = 12 * 3600 * 1000;
/** On ne réécrit l'échéance qu'au plus une fois par minute, pas à chaque requête. */
const PROLONGER_APRES_MS = 60 * 1000;
const ECHECS_AVANT_BLOCAGE = 5;
const DUREE_BLOCAGE_MS = 15 * 60 * 1000;
const ERREUR_CONNEXION = 'Identifiant ou mot de passe incorrect.';

type Agent = Selectable<TableAgents>;

declare module 'fastify' {
  interface FastifyRequest { agent?: Agent; jeton?: string }
}

export interface OptionsApp {
  db: Kysely<Schema>;
  /** En ligne : cookie réservé au HTTPS et en-tête HSTS. */
  cookieSecurise?: boolean;
  journaliser?: boolean;
  /**
   * Nombre de relais (proxy de l'hébergeur) devant l'application : l'adresse du visiteur est
   * lue dans X-Forwarded-For, pour que la limite d'essais de connexion vise le bon visiteur.
   */
  relais?: number;
  /** Dossier du logo de l'organisation (facultatif, voir organisation.ts). */
  dossierOrganisation?: string;
}

/**
 * En-têtes de sécurité de toutes les réponses. La page ne charge que ses propres fichiers,
 * fontes comprises ; elle ne peut pas être affichée dans un cadre d'un autre site.
 */
const POLITIQUE_CONTENU = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** Hôte d'une origine (en-tête Origin) ; null si elle est illisible (ex. « null »). */
function hoteDe(origine: string): string | null {
  try {
    return new URL(origine).host;
  } catch {
    return null;
  }
}

/** Ce que l'API renvoie d'un agent : jamais le mot de passe ni les compteurs de sécurité. */
function vuePublique(a: Agent) {
  return {
    id: a.id, identifiant: a.identifiant, initiales: a.initiales, ville: a.ville,
    couleur: a.couleur, role: a.role, actif: !!a.actif, rotation: !!a.rotation,
    doitChangerMotDePasse: !!a.doit_changer_mot_de_passe,
  };
}

export async function construireApp({ db, cookieSecurise = false, journaliser = false, relais = 0, dossierOrganisation }: OptionsApp) {
  // Seuls les `relais` derniers intermédiaires sont crus : un visiteur ne peut pas se faire passer pour un autre.
  const app = Fastify({
    logger: journaliser, bodyLimit: 100 * 1024,
    trustProxy: (_adresse: string, rang: number) => rang < relais,
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: false });

  app.addHook('onSend', async (req, reply) => {
    reply.header('Content-Security-Policy', POLITIQUE_CONTENU);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    reply.header('Cross-Origin-Opener-Policy', 'same-origin');
    if (cookieSecurise) reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    // Les réponses de l'API (plannings, absences) ne restent pas dans le cache d'un poste partagé.
    if (req.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
  });

  // Défense en profondeur contre les requêtes envoyées depuis un autre site (en plus du
  // cookie SameSite=Strict) : une requête qui modifie quelque chose doit venir de ce site.
  app.addHook('onRequest', async (req, reply) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;
    const origine = req.headers.origin;
    if (origine && hoteDe(origine) !== req.headers.host) {
      return reply.code(403).send({ erreur: 'Requête refusée.' });
    }
  });

  // Un identifiant dans l'adresse est un entier positif, comme les clés en base : sinon la
  // ressource n'existe pas (la base n'a pas à recevoir « abc » ou un nombre hors limites).
  app.addHook('preValidation', async (req, reply) => {
    const id = (req.params as { id?: string } | undefined)?.id;
    if (id !== undefined && !/^[1-9]\d{0,8}$/.test(id)) return reply.code(404).send({ erreur: 'Introuvable.' });
  });

  // Une erreur inattendue est journalisée en entier, mais le visiteur ne reçoit qu'un message
  // générique (jamais de détail SQL ni de chemin de fichier).
  app.setErrorHandler((erreur: Error & { statusCode?: number }, req, reply) => {
    const code = erreur.statusCode ?? 500;
    if (code < 500) return reply.code(code).send({ erreur: code === 413 ? 'Requête trop volumineuse.' : 'Requête invalide.' });
    req.log.error(erreur);
    return reply.code(500).send({ erreur: 'Erreur interne. Réessayez plus tard.' });
  });

  // Empreinte factice : un identifiant inconnu prend autant de temps qu'un mauvais mot de passe.
  const empreinteFactice = await hacherMotDePasse(nouveauJeton());

  function poserCookie(reply: FastifyReply, jeton: string, dureeMs = INACTIVITE_MS) {
    reply.setCookie(COOKIE, jeton, {
      httpOnly: true, sameSite: 'strict', secure: cookieSecurise, path: '/', maxAge: Math.round(dureeMs / 1000),
    });
  }

  async function ouvrirSession(reply: FastifyReply, agentId: number) {
    // Ménage : les sessions expirées ne restent pas en base.
    await db.deleteFrom('sessions').where('expire_le', '<', new Date().toISOString()).execute();
    const jeton = nouveauJeton();
    await db.insertInto('sessions').values({
      empreinte: empreinteJeton(jeton), agent_id: agentId,
      expire_le: new Date(Date.now() + INACTIVITE_MS).toISOString(),
      ouverte_le: new Date().toISOString(),
    }).execute();
    poserCookie(reply, jeton);
  }

  /** Vérifie la session ; tant que le mot de passe provisoire n'est pas changé, seules quelques routes répondent. */
  function exiger(options: { admin?: boolean; avantChangement?: boolean } = {}) {
    return async (req: FastifyRequest, reply: FastifyReply) => {
      const jeton = req.cookies[COOKIE];
      const ligne = jeton && await db.selectFrom('sessions').innerJoin('agents', 'agents.id', 'sessions.agent_id')
        .selectAll('agents').select(['sessions.expire_le', 'sessions.ouverte_le'])
        .where('sessions.empreinte', '=', empreinteJeton(jeton)).executeTakeFirst();
      // Fin de session : 3 heures sans activité, ou 12 heures après la connexion.
      const finie = ligne && (ligne.expire_le < new Date().toISOString()
        || !(Date.parse(ligne.ouverte_le) + DUREE_MAX_SESSION_MS > Date.now()));
      if (!jeton || !ligne || finie || !ligne.actif) {
        return reply.code(401).send({ erreur: 'Connexion requise.', ...(jeton && { expiree: true }) });
      }
      const { expire_le: echeance, ouverte_le: ouverture, ...agent } = ligne;
      req.agent = agent;
      req.jeton = jeton;
      // Activité : la session repart pour 3 heures, sans dépasser 12 heures après la connexion.
      const nouvelle = Math.min(Date.now() + INACTIVITE_MS, Date.parse(ouverture) + DUREE_MAX_SESSION_MS);
      if (nouvelle - Date.parse(echeance) > PROLONGER_APRES_MS) {
        await db.updateTable('sessions').where('empreinte', '=', empreinteJeton(jeton))
          .set({ expire_le: new Date(nouvelle).toISOString() }).execute();
        poserCookie(reply, jeton, nouvelle - Date.now());
      }
      if (agent.doit_changer_mot_de_passe && !options.avantChangement) {
        return reply.code(403).send({ erreur: 'Changez d’abord votre mot de passe provisoire.' });
      }
      if (options.admin && agent.role !== 'admin') {
        return reply.code(403).send({ erreur: 'Réservé à l’administrateur.' });
      }
    };
  }

  // --- Connexion -------------------------------------------------------------

  app.post<{ Body: { identifiant?: string; motDePasse?: string } }>('/api/connexion', {
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const identifiant = String(req.body?.identifiant ?? '').trim().toLowerCase();
    const motDePasse = String(req.body?.motDePasse ?? '');
    const agent = await db.selectFrom('agents').selectAll().where('identifiant', '=', identifiant).executeTakeFirst();

    // Pour le journal : jamais l'identifiant saisi s'il ne correspond à aucun compte.
    req.journal = agent ? { agentId: agent.id } : { detail: 'identifiant inconnu' };
    if (agent?.bloque_jusqua && agent.bloque_jusqua > new Date().toISOString()) {
      req.journal.detail = 'compte bloqué temporairement';
      return reply.code(429).send({ erreur: 'Trop d’essais. Réessayez dans quelques minutes.' });
    }
    const ok = await verifierMotDePasse(motDePasse, agent?.mot_de_passe ?? empreinteFactice);
    if (!agent || !ok || !agent.actif) {
      if (agent) {
        const echecs = agent.echecs_connexion + 1;
        req.journal.detail = !agent.actif ? 'compte désactivé'
          : echecs >= ECHECS_AVANT_BLOCAGE ? 'mot de passe incorrect : compte bloqué 15 minutes' : 'mot de passe incorrect';
        await db.updateTable('agents').where('id', '=', agent.id).set({
          echecs_connexion: echecs >= ECHECS_AVANT_BLOCAGE ? 0 : echecs,
          bloque_jusqua: echecs >= ECHECS_AVANT_BLOCAGE ? new Date(Date.now() + DUREE_BLOCAGE_MS).toISOString() : null,
        }).execute();
      }
      return reply.code(401).send({ erreur: ERREUR_CONNEXION });
    }

    await db.updateTable('agents').where('id', '=', agent.id).set({ echecs_connexion: 0, bloque_jusqua: null }).execute();
    await ouvrirSession(reply, agent.id);
    return vuePublique(agent);
  });

  app.post('/api/deconnexion', { preHandler: exiger({ avantChangement: true }) }, async (req, reply) => {
    await db.deleteFrom('sessions').where('empreinte', '=', empreinteJeton(req.jeton!)).execute();
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/moi', { preHandler: exiger({ avantChangement: true }) }, async (req) => vuePublique(req.agent!));

  app.post<{ Body: { ancien?: string; nouveau?: string } }>('/api/mot-de-passe', {
    preHandler: exiger({ avantChangement: true }),
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const agent = req.agent!;
    const nouveau = String(req.body?.nouveau ?? '');
    if (!await verifierMotDePasse(String(req.body?.ancien ?? ''), agent.mot_de_passe)) {
      return reply.code(400).send({ erreur: 'Mot de passe actuel incorrect.' });
    }
    const problemes = problemesMotDePasse(nouveau, agent.identifiant);
    if (await verifierMotDePasse(nouveau, agent.mot_de_passe)) problemes.push('Doit être différent de l’actuel.');
    if (problemes.length) return reply.code(400).send({ erreur: 'Mot de passe trop faible.', problemes });

    await db.updateTable('agents').where('id', '=', agent.id)
      .set({ mot_de_passe: await hacherMotDePasse(nouveau), doit_changer_mot_de_passe: 0 }).execute();
    // Les autres appareils sont déconnectés.
    await db.deleteFrom('sessions').where('agent_id', '=', agent.id)
      .where('empreinte', '!=', empreinteJeton(req.jeton!)).execute();
    return { ok: true };
  });

  // --- Comptes (administrateur) ---------------------------------------------

  type CorpsAgent = { identifiant?: string; initiales?: string; ville?: string; couleur?: string; role?: string; actif?: boolean; rotation?: boolean };

  function erreursAgent(b: CorpsAgent, partiel: boolean): string[] {
    const e: string[] = [];
    if (!partiel || b.identifiant !== undefined) e.push(...problemesIdentifiant(String(b.identifiant ?? ''), b.initiales));
    if ((!partiel || b.initiales !== undefined) && !/^[A-Z]{2,4}$/.test(String(b.initiales ?? ''))) e.push('Initiales : 2 à 4 lettres majuscules.');
    if ((!partiel || b.ville !== undefined) && !VILLES.includes(b.ville as Ville)) e.push('Ville inconnue.');
    if ((!partiel || b.couleur !== undefined) && !/^#[0-9A-Fa-f]{6}$/.test(String(b.couleur ?? ''))) e.push('Couleur au format #RRGGBB.');
    if ((!partiel || b.role !== undefined) && !['agent', 'admin'].includes(String(b.role))) e.push('Rôle : agent ou admin.');
    return e;
  }

  app.get('/api/agents', { preHandler: exiger({ admin: true }) }, async () =>
    (await db.selectFrom('agents').selectAll().orderBy('ville').orderBy('initiales').execute()).map(vuePublique));

  app.post<{ Body: CorpsAgent }>('/api/agents', { preHandler: exiger({ admin: true }) }, async (req, reply) => {
    const b = req.body ?? {};
    const erreurs = erreursAgent(b, false);
    if (erreurs.length) return reply.code(400).send({ erreur: 'Données invalides.', problemes: erreurs });
    const identifiant = b.identifiant!.toLowerCase();
    if (await db.selectFrom('agents').select('id').where('identifiant', '=', identifiant).executeTakeFirst()) {
      return reply.code(409).send({ erreur: 'Cet identifiant existe déjà.' });
    }
    const provisoire = motDePasseProvisoire();
    const id = await insererId(db.insertInto('agents').values({
      identifiant, initiales: b.initiales!, ville: b.ville!, couleur: b.couleur!.toUpperCase(), role: b.role!,
      mot_de_passe: await hacherMotDePasse(provisoire), doit_changer_mot_de_passe: 1,
      echecs_connexion: 0, bloque_jusqua: null, actif: 1, cree_le: new Date().toISOString(),
      // Un agent prend des astreintes ; un admin non, sauf si on le précise.
      rotation: (b.rotation ?? b.role === 'agent') ? 1 : 0,
    }));
    req.journal = { cible: `agent:${id}`, detail: `rôle ${b.role}` };
    const agent = await db.selectFrom('agents').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
    // Le mot de passe provisoire n'est montré qu'une fois, à remettre en main propre.
    return reply.code(201).send({ agent: vuePublique(agent), motDePasseProvisoire: provisoire });
  });

  app.patch<{ Params: { id: string }; Body: CorpsAgent }>('/api/agents/:id', { preHandler: exiger({ admin: true }) }, async (req, reply) => {
    const id = Number(req.params.id);
    const actuel = await db.selectFrom('agents').selectAll().where('id', '=', id).executeTakeFirst();
    if (!actuel) return reply.code(404).send({ erreur: 'Agent introuvable.' });
    const b = { ...req.body };
    const erreurs = erreursAgent({ ...b, initiales: b.initiales ?? actuel.initiales }, true);
    if (erreurs.length) return reply.code(400).send({ erreur: 'Données invalides.', problemes: erreurs });
    if (b.identifiant !== undefined && await db.selectFrom('agents').select('id')
      .where('identifiant', '=', b.identifiant.toLowerCase()).where('id', '!=', id).executeTakeFirst()) {
      return reply.code(409).send({ erreur: 'Cet identifiant existe déjà.' });
    }
    if (id === req.agent!.id && (b.actif === false || b.role === 'agent')) {
      return reply.code(400).send({ erreur: 'Vous ne pouvez pas retirer vos propres droits.' });
    }
    await db.updateTable('agents').where('id', '=', id).set({
      ...(b.identifiant !== undefined && { identifiant: b.identifiant.toLowerCase() }),
      ...(b.initiales !== undefined && { initiales: b.initiales }),
      ...(b.ville !== undefined && { ville: b.ville }),
      ...(b.couleur !== undefined && { couleur: b.couleur.toUpperCase() }),
      ...(b.role !== undefined && { role: b.role }),
      ...(b.actif !== undefined && { actif: b.actif ? 1 : 0 }),
      ...(b.rotation !== undefined && { rotation: b.rotation ? 1 : 0 }),
    }).execute();
    if (b.actif === false) await db.deleteFrom('sessions').where('agent_id', '=', id).execute();
    // Ce qui a changé (noms des champs, et la valeur pour le rôle et l'activation).
    const champs: Record<string, string> = { identifiant: 'identifiant', initiales: 'initiales', ville: 'ville', couleur: 'couleur', rotation: 'rotation' };
    req.journal = { detail: [
      ...Object.keys(champs).filter((k) => b[k as keyof CorpsAgent] !== undefined).map((k) => champs[k]!),
      ...(b.role !== undefined ? [`rôle ${b.role}`] : []),
      ...(b.actif !== undefined ? [b.actif ? 'réactivé' : 'désactivé'] : []),
    ].join(', ') };
    return vuePublique(await db.selectFrom('agents').selectAll().where('id', '=', id).executeTakeFirstOrThrow());
  });

  app.post<{ Params: { id: string } }>('/api/agents/:id/reinitialiser', { preHandler: exiger({ admin: true }) }, async (req, reply) => {
    const id = Number(req.params.id);
    if (!await db.selectFrom('agents').select('id').where('id', '=', id).executeTakeFirst()) {
      return reply.code(404).send({ erreur: 'Agent introuvable.' });
    }
    const provisoire = motDePasseProvisoire();
    await db.updateTable('agents').where('id', '=', id).set({
      mot_de_passe: await hacherMotDePasse(provisoire), doit_changer_mot_de_passe: 1, echecs_connexion: 0, bloque_jusqua: null,
    }).execute();
    await db.deleteFrom('sessions').where('agent_id', '=', id).execute();
    return { motDePasseProvisoire: provisoire };
  });

  // --- Aptitudes et indisponibilités (administrateur) -----------------------
  // Datées, fin facultative, jamais de motif.

  type Periode = { debut?: string; fin?: string | null };

  function erreursPeriode({ debut, fin }: Periode): string[] {
    const date = (d: unknown) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
    if (!date(debut)) return ['Date de début invalide.'];
    if (fin && !date(fin)) return ['Date de fin invalide.'];
    if (fin && fin < debut!) return ['La date de fin précède la date de début.'];
    return [];
  }

  const chevauche = (a: { debut: string; fin: string | null }, debut: string, fin: string | null) =>
    a.debut <= (fin ?? '9999-12-31') && debut <= (a.fin ?? '9999-12-31');

  async function agentExiste(id: number) {
    return !!await db.selectFrom('agents').select('id').where('id', '=', id).executeTakeFirst();
  }

  const vuePeriode = (p: { id: number; agent_id: number; debut: string; fin: string | null; niveau?: string; type?: string; statut?: string }) => ({
    id: p.id, agentId: p.agent_id, debut: p.debut, fin: p.fin, ...(p.niveau && { niveau: p.niveau }), ...(p.type && { type: p.type }),
    ...(p.statut && { statut: p.statut }),
  });

  app.get('/api/disponibilites', { preHandler: exiger({ admin: true }) }, async () => ({
    aptitudes: (await db.selectFrom('aptitudes').selectAll().orderBy('debut').execute()).map(vuePeriode),
    indisponibilites: (await db.selectFrom('indisponibilites').selectAll().orderBy('debut').execute()).map(vuePeriode),
    alternances: (await db.selectFrom('alternances').selectAll().orderBy('debut').execute())
      .map((a) => ({ ...vuePeriode(a), parite: a.parite, blocs: a.blocs })),
  }));

  /** Alternance : pas d'astreinte, à la génération, sur les blocs des semaines paires ou impaires. */
  app.post<{ Params: { id: string }; Body: Periode & { parite?: string; blocs?: string } }>('/api/agents/:id/alternances', {
    preHandler: exiger({ admin: true }),
  }, async (req, reply) => {
    const agentId = Number(req.params.id);
    if (!await agentExiste(agentId)) return reply.code(404).send({ erreur: 'Agent introuvable.' });
    const { parite, blocs, debut, fin = null } = req.body ?? {};
    const erreurs = erreursPeriode({ debut, fin });
    if (!['paire', 'impaire'].includes(String(parite))) erreurs.push('Semaines paires ou impaires.');
    if (!['semaine', 'weekend', 'tous'].includes(String(blocs))) erreurs.push('Blocs : semaine, week-end ou les deux.');
    if (erreurs.length) return reply.code(400).send({ erreur: 'Alternance invalide.', problemes: erreurs });
    const ligne = { agent_id: agentId, parite: parite!, blocs: blocs!, debut: debut!, fin: fin || null };
    const id = await insererId(db.insertInto('alternances').values(ligne));
    return reply.code(201).send({ ...vuePeriode({ id, ...ligne }), parite, blocs });
  });

  app.delete<{ Params: { id: string } }>('/api/alternances/:id', { preHandler: exiger({ admin: true }) }, async (req) => {
    await db.deleteFrom('alternances').where('id', '=', Number(req.params.id)).execute();
    return { ok: true };
  });

  app.post<{ Params: { id: string }; Body: Periode & { niveau?: string } }>('/api/agents/:id/aptitudes', {
    preHandler: exiger({ admin: true }),
  }, async (req, reply) => {
    const agentId = Number(req.params.id);
    if (!await agentExiste(agentId)) return reply.code(404).send({ erreur: 'Agent introuvable.' });
    const { niveau, debut, fin = null } = req.body ?? {};
    const erreurs = erreursPeriode({ debut, fin });
    if (!['jour', 'aucune'].includes(String(niveau))) erreurs.push('Restriction : « jour » (pas de nuit) ou « aucune » astreinte.');
    if (erreurs.length) return reply.code(400).send({ erreur: 'Restriction invalide.', problemes: erreurs });
    const existantes = await db.selectFrom('aptitudes').selectAll().where('agent_id', '=', agentId).execute();
    if (existantes.some((a) => chevauche(a, debut!, fin || null))) {
      return reply.code(409).send({ erreur: 'Une autre restriction couvre déjà une partie de ces dates.' });
    }
    const id = await insererId(db.insertInto('aptitudes').values({ agent_id: agentId, niveau: niveau!, debut: debut!, fin: fin || null }));
    return reply.code(201).send(vuePeriode({ id, agent_id: agentId, niveau, debut: debut!, fin: fin || null }));
  });

  app.delete<{ Params: { id: string } }>('/api/aptitudes/:id', { preHandler: exiger({ admin: true }) }, async (req) => {
    await db.deleteFrom('aptitudes').where('id', '=', Number(req.params.id)).execute();
    return { ok: true };
  });

  app.post<{ Params: { id: string }; Body: Periode & { type?: string } }>('/api/agents/:id/indisponibilites', {
    preHandler: exiger({ admin: true }),
  }, async (req, reply) => {
    const agentId = Number(req.params.id);
    if (!await agentExiste(agentId)) return reply.code(404).send({ erreur: 'Agent introuvable.' });
    const { debut, fin = null } = req.body ?? {};
    const erreurs = erreursPeriode({ debut, fin });
    if (erreurs.length) return reply.code(400).send({ erreur: 'Indisponibilité invalide.', problemes: erreurs });
    const type = req.body?.type ?? 'indispo';
    if (!['indispo', 'conges'].includes(type)) return reply.code(400).send({ erreur: 'Type : indisponibilité ou congés.' });
    // Saisie par l'admin : acceptée d'office, quota ou pas.
    const id = await insererId(db.insertInto('indisponibilites').values({
      agent_id: agentId, debut: debut!, fin: fin || null, type, statut: 'acceptee', cree_le: new Date().toISOString(),
    }));
    return reply.code(201).send(vuePeriode({ id, agent_id: agentId, debut: debut!, fin: fin || null, type, statut: 'acceptee' }));
  });

  app.delete<{ Params: { id: string } }>('/api/indisponibilites/:id', { preHandler: exiger({ admin: true }) }, async (req) => {
    await db.deleteFrom('indisponibilites').where('id', '=', Number(req.params.id)).execute();
    return { ok: true };
  });

  brancherJournal(app, db);
  routesJournal(app, db, exiger);
  routesOrganisation(app, dossierOrganisation);
  routesPlanning(app, db, exiger);
  routesEchanges(app, db, exiger);
  routesAbsences(app, db, exiger);

  return app;
}
