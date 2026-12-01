import type { FastifyInstance } from 'fastify';
import type { Kysely } from 'kysely';
import type { Schema } from './db';
import type { Garde } from './planning';

/**
 * Journal des actions : chaque requête qui modifie quelque chose (tout sauf GET) est
 * enregistrée après sa réponse, réussie ou refusée : date, auteur, action, objet, résultat,
 * adresse IP. Jamais de mot de passe ni de contenu saisi. Conservé un an par défaut
 * (`JOURNAL_JOURS`), puis effacé automatiquement.
 */
export const CONSERVATION_JOURS = Number(process.env.JOURNAL_JOURS) > 0 ? Number(process.env.JOURNAL_JOURS) : 365;

/** Libellé de chaque action, d'après la route appelée. */
const ACTIONS: Record<string, string> = {
  'POST /api/connexion': 'Connexion',
  'POST /api/deconnexion': 'Déconnexion',
  'POST /api/mot-de-passe': 'Changement de mot de passe',
  'POST /api/agents': 'Création d’un compte',
  'PATCH /api/agents/:id': 'Modification d’un compte',
  'POST /api/agents/:id/reinitialiser': 'Réinitialisation du mot de passe',
  'POST /api/agents/:id/aptitudes': 'Ajout d’une aptitude',
  'DELETE /api/aptitudes/:id': 'Suppression d’une aptitude',
  'POST /api/agents/:id/indisponibilites': 'Ajout d’une absence (par l’administrateur)',
  'DELETE /api/indisponibilites/:id': 'Suppression d’une absence (par l’administrateur)',
  'POST /api/agents/:id/alternances': 'Ajout d’une alternance',
  'DELETE /api/alternances/:id': 'Suppression d’une alternance',
  'POST /api/mes-absences': 'Saisie d’une absence',
  'DELETE /api/mes-absences/:id': 'Retrait d’une absence',
  'POST /api/indisponibilites/:id/accepter': 'Congé accepté',
  'POST /api/indisponibilites/:id/refuser': 'Congé refusé',
  'PUT /api/quotas': 'Modification des quotas de congés',
  'PUT /api/reprises': 'Modification des compteurs de départ',
  'POST /api/periodes': 'Génération d’un brouillon',
  'POST /api/periodes/:id/publier': 'Publication d’un planning',
  'POST /api/periodes/:id/regenerer': 'Régénération d’un planning',
  'DELETE /api/periodes/:id': 'Suppression d’un planning',
  'PATCH /api/blocs/:id': 'Modification d’un bloc',
  'PUT /api/creneaux': 'Modification d’un créneau',
  'POST /api/echanges': 'Proposition d’échange',
  'POST /api/echanges/:id/accepter': 'Échange accepté par le collègue',
  'POST /api/echanges/:id/refuser': 'Échange refusé par le collègue',
  'POST /api/echanges/:id/annuler': 'Échange annulé',
  'POST /api/echanges/:id/valider': 'Échange validé',
  'POST /api/echanges/:id/rejeter': 'Échange rejeté',
};

/** Type d'objet visé, d'après le premier segment de la route (/api/agents/:id → agent). */
const OBJETS: Record<string, string> = {
  agents: 'agent', periodes: 'periode', blocs: 'bloc', echanges: 'echange', indisponibilites: 'absence',
  'mes-absences': 'absence', aptitudes: 'aptitude', alternances: 'alternance',
};

/** Ce qu'un gestionnaire de route peut préciser pour le journal. */
export interface InfoJournal {
  /** Auteur, quand il n'est pas connecté (connexion). */
  agentId?: number;
  /** Objet créé, ex. « agent:12 ». */
  cible?: string;
  /** Précision courte, sans donnée saisie (ex. « mot de passe incorrect »). */
  detail?: string;
}

declare module 'fastify' {
  interface FastifyRequest { journal?: InfoJournal }
}

export function brancherJournal(app: FastifyInstance, db: Kysely<Schema>) {
  app.addHook('onResponse', async (req, reply) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;
    const route = req.routeOptions?.url;
    if (!route?.startsWith('/api/')) return;
    const cle = `${req.method} ${route}`;
    const id = (req.params as { id?: string } | undefined)?.id;
    const objet = OBJETS[route.split('/')[2] ?? ''];
    try {
      await db.insertInto('journal').values({
        date: new Date().toISOString(),
        agent_id: req.agent?.id ?? req.journal?.agentId ?? null,
        action: (ACTIONS[cle] ?? cle).slice(0, 80),
        statut: reply.statusCode,
        cible: req.journal?.cible ?? (id && objet ? `${objet}:${id}` : null),
        detail: req.journal?.detail?.slice(0, 255) ?? null,
        ip: req.ip.slice(0, 64),
      }).execute();
    } catch (erreur) {
      // Le journal ne doit jamais faire échouer l'action elle-même.
      req.log.error(erreur);
    }
  });
}

const PAR_PAGE = 100;

/** Consultation par l'administrateur : du plus récent au plus ancien, par pages. */
export function routesJournal(app: FastifyInstance, db: Kysely<Schema>, exiger: Garde) {
  app.get<{ Querystring: { avant?: string; agent?: string; echecs?: string } }>(
    '/api/journal', { preHandler: exiger({ admin: true }) }, async (req) => {
      const entier = (v?: string) => (v && /^[1-9]\d{0,8}$/.test(v) ? Number(v) : null);
      const avant = entier(req.query.avant);
      const agent = entier(req.query.agent);
      let q = db.selectFrom('journal').selectAll().orderBy('id', 'desc').limit(PAR_PAGE + 1);
      if (avant) q = q.where('id', '<', avant);
      if (agent) q = q.where('agent_id', '=', agent);
      if (req.query.echecs === '1') q = q.where('statut', '>=', 400);
      const lignes = await q.execute();
      return {
        conservationJours: CONSERVATION_JOURS,
        suite: lignes.length > PAR_PAGE,
        lignes: lignes.slice(0, PAR_PAGE).map((l) => ({
          id: l.id, date: l.date, agentId: l.agent_id === null ? null : String(l.agent_id),
          action: l.action, statut: l.statut, cible: l.cible, detail: l.detail, ip: l.ip,
        })),
      };
    });
}

/** Efface les lignes plus anciennes que la durée de conservation. */
export async function purgerJournal(db: Kysely<Schema>, jours = CONSERVATION_JOURS): Promise<void> {
  const limite = new Date(Date.now() - jours * 86_400_000).toISOString();
  await db.deleteFrom('journal').where('date', '<', limite).execute();
}
