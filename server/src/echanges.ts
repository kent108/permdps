import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Kysely, Selectable } from 'kysely';
import {
  candidatsEchange, cleCreneau, creneauxACeder, creneauxDuPlanning,
  type Creneau, type TypeEchange,
} from '@permdps/shared';
import { insererId } from './connexion';
import type { Schema, TableEchanges } from './db';
import { absencesATraiter } from './absences';
import { chargerAffectations, chargerContexte, tousLesBlocs, type Garde } from './planning';

const EN_COURS = ['attente_agent', 'attente_admin'];
const TYPES: TypeEchange[] = ['jour', 'nuit', 'bloc'];

const maintenant = () => new Date().toISOString();
const aujourdhui = () => maintenant().slice(0, 10);

/**
 * Échanges entre agents : A propose → B accepte → l'admin valide.
 * Les règles sont vérifiées à chaque étape, car le planning a pu changer entre-temps.
 */
export function routesEchanges(app: FastifyInstance, db: Kysely<Schema>, exiger: Garde) {
  /** Le planning publié tel qu'il est maintenant (échanges validés compris). */
  async function etat() {
    const publiees = (await db.selectFrom('periodes').select('id').where('statut', '=', 'publiee').execute()).map((p) => p.id);
    const tous = await tousLesBlocs(db);
    const blocs = tous.filter((b) => publiees.includes(b.periodeId));
    const ctx = await chargerContexte(db);
    const creneaux = creneauxDuPlanning(blocs, ctx.agents, await chargerAffectations(db));
    const verrouilles = new Set((await db.selectFrom('echanges').select('cles').where('statut', 'in', EN_COURS).execute())
      .flatMap((e) => JSON.parse(e.cles) as string[]));
    return { ctx, blocs, creneaux, verrouilles };
  }

  type Etat = Awaited<ReturnType<typeof etat>>;
  type Demande = { type?: string; blocId?: string; date?: string };

  /** Ce que l'agent veut céder, ou l'erreur à renvoyer. */
  function aCeder(e: Etat, cedantId: string, d: Demande): Creneau[] | string {
    if (!TYPES.includes(d.type as TypeEchange)) return 'Type d’échange : jour, nuit ou bloc.';
    if (d.type !== 'bloc' && !/^\d{4}-\d{2}-\d{2}$/.test(String(d.date))) return 'Date manquante.';
    if (!e.blocs.some((b) => b.id === String(d.blocId))) return 'Ce bloc n’est pas dans un planning publié.';
    const liste = creneauxACeder(e.creneaux, cedantId, d.type as TypeEchange, String(d.blocId), d.date)
      .filter((c) => c.date >= aujourdhui());
    if (!liste.length) return 'Vous n’avez pas d’astreinte à céder ici.';
    if (liste.some((c) => e.verrouilles.has(cleCreneau(c)))) return 'Un échange est déjà en cours sur ce créneau.';
    return liste;
  }

  const refus = (reply: FastifyReply, code: number, erreur: string) => reply.code(code).send({ erreur });

  async function vue(x: Selectable<TableEchanges>, etatConnu?: Etat) {
    const e = etatConnu ?? await etat();
    const cles = JSON.parse(x.cles) as string[];
    // Les créneaux concernés, avec la personne prévue aujourd'hui.
    const creneaux = e.creneaux.filter((c) => cles.includes(cleCreneau(c)))
      .map(({ date, moment, role, couverture }) => ({ date, moment, role, couverture }));
    return {
      id: x.id, type: x.type, blocId: String(x.bloc_id), date: x.date,
      deId: String(x.de_id), versId: String(x.vers_id), statut: x.statut,
      creneaux, creeLe: x.cree_le, majLe: x.maj_le,
    };
  }

  // --- Agent ------------------------------------------------------------------

  /** Les collègues éligibles : calculé ici, car les agents ne voient pas les restrictions des autres. */
  app.get<{ Querystring: Demande }>('/api/echanges/candidats', { preHandler: exiger() }, async (req, reply) => {
    const e = await etat();
    const liste = aCeder(e, String(req.agent!.id), req.query);
    if (typeof liste === 'string') return refus(reply, 400, liste);
    return candidatsEchange(e.ctx, String(req.agent!.id), liste, e.blocs, e.creneaux).map((a) => a.id);
  });

  app.post<{ Body: Demande & { versId?: string } }>('/api/echanges', { preHandler: exiger() }, async (req, reply) => {
    const moi = String(req.agent!.id);
    const b = req.body ?? {};
    const e = await etat();
    const liste = aCeder(e, moi, b);
    if (typeof liste === 'string') return refus(reply, 400, liste);
    const candidats = candidatsEchange(e.ctx, moi, liste, e.blocs, e.creneaux);
    if (!candidats.some((a) => a.id === String(b.versId))) {
      return refus(reply, 400, 'Ce collègue ne peut pas reprendre ce créneau (aptitude, indisponibilité, ou bloc voisin).');
    }
    const id = await insererId(db.insertInto('echanges').values({
      type: b.type!, bloc_id: Number(b.blocId), date: b.type === 'bloc' ? null : b.date!,
      de_id: Number(moi), vers_id: Number(b.versId), statut: 'attente_agent',
      cles: JSON.stringify(liste.map(cleCreneau)), cree_le: maintenant(), maj_le: maintenant(),
    }));
    const cree = await db.selectFrom('echanges').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
    req.journal = { cible: `echange:${id}` };
    return reply.code(201).send(await vue(cree));
  });

  /** Mes échanges : proposés, reçus, en cours ou terminés depuis moins de 30 jours. */
  app.get('/api/echanges', { preHandler: exiger() }, async (req) => {
    const moi = req.agent!.id;
    const depuis = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
    const lignes = await db.selectFrom('echanges').selectAll()
      .where((w) => w.or([w('de_id', '=', moi), w('vers_id', '=', moi)]))
      .where((w) => w.or([w('statut', 'in', EN_COURS), w('maj_le', '>=', depuis)]))
      .orderBy('cree_le', 'desc').execute();
    const e = await etat();
    return Promise.all(lignes.map((x) => vue(x, e)));
  });

  async function charger(id: string) {
    return db.selectFrom('echanges').selectAll().where('id', '=', Number(id)).executeTakeFirst();
  }

  async function changer(id: number, statut: string) {
    await db.updateTable('echanges').where('id', '=', id).set({ statut, maj_le: maintenant() }).execute();
    return vue((await charger(String(id)))!);
  }

  /** L'échange peut-il encore se faire ? Le cédant doit toujours tenir les créneaux, le preneur être éligible. */
  async function toujoursPossible(x: Selectable<TableEchanges>): Promise<string | null> {
    const e = await etat();
    const cles = JSON.parse(x.cles) as string[];
    const liste = e.creneaux.filter((c) => cles.includes(cleCreneau(c)));
    if (liste.length !== cles.length || liste.some((c) => c.agentId !== String(x.de_id))) {
      return 'Le planning a changé : ces créneaux ne sont plus à céder.';
    }
    if (liste.some((c) => c.date < aujourdhui())) return 'Ce créneau est passé.';
    const candidats = candidatsEchange(e.ctx, String(x.de_id), liste, e.blocs, e.creneaux);
    if (!candidats.some((a) => a.id === String(x.vers_id))) {
      return 'Ce collègue ne peut plus reprendre ce créneau (aptitude, indisponibilité, ou bloc voisin).';
    }
    return null;
  }

  app.post<{ Params: { id: string } }>('/api/echanges/:id/annuler', { preHandler: exiger() }, async (req, reply) => {
    const x = await charger(req.params.id);
    if (!x || x.de_id !== req.agent!.id) return refus(reply, 404, 'Échange introuvable.');
    if (x.statut !== 'attente_agent') return refus(reply, 409, 'Cet échange ne peut plus être annulé.');
    return changer(x.id, 'annule');
  });

  app.post<{ Params: { id: string } }>('/api/echanges/:id/refuser', { preHandler: exiger() }, async (req, reply) => {
    const x = await charger(req.params.id);
    if (!x || x.vers_id !== req.agent!.id) return refus(reply, 404, 'Échange introuvable.');
    if (x.statut !== 'attente_agent') return refus(reply, 409, 'Cet échange n’attend plus votre réponse.');
    return changer(x.id, 'refuse_agent');
  });

  app.post<{ Params: { id: string } }>('/api/echanges/:id/accepter', { preHandler: exiger() }, async (req, reply) => {
    const x = await charger(req.params.id);
    if (!x || x.vers_id !== req.agent!.id) return refus(reply, 404, 'Échange introuvable.');
    if (x.statut !== 'attente_agent') return refus(reply, 409, 'Cet échange n’attend plus votre réponse.');
    const probleme = await toujoursPossible(x);
    if (probleme) return refus(reply, 409, probleme);
    return changer(x.id, 'attente_admin');
  });

  // --- Administrateur --------------------------------------------------------

  /** Page « À traiter » : échanges à valider et créneaux à pourvoir à venir. */
  app.get('/api/a-traiter', { preHandler: exiger({ admin: true }) }, async () => {
    const e = await etat();
    const lignes = await db.selectFrom('echanges').selectAll().where('statut', '=', 'attente_admin').orderBy('maj_le').execute();
    return {
      echanges: await Promise.all(lignes.map((x) => vue(x, e))),
      aPourvoir: e.creneaux.filter((c) => !c.agentId && c.date >= aujourdhui())
        .map(({ blocId, date, moment, role, couverture }) => ({ blocId, date, moment, role, couverture })),
      ...(await absencesATraiter(db)),
    };
  });

  app.post<{ Params: { id: string } }>('/api/echanges/:id/valider', { preHandler: exiger({ admin: true }) }, async (req, reply) => {
    const x = await charger(req.params.id);
    if (!x) return refus(reply, 404, 'Échange introuvable.');
    if (x.statut !== 'attente_admin') return refus(reply, 409, 'Cet échange n’attend pas de validation.');
    const probleme = await toujoursPossible(x);
    if (probleme) return refus(reply, 409, probleme);

    const e = await etat();
    const cles = JSON.parse(x.cles) as string[];
    for (const c of e.creneaux.filter((c) => cles.includes(cleCreneau(c)))) {
      const cle = cleCreneau(c);
      await db.deleteFrom('affectations').where('cle', '=', cle).execute();
      await db.insertInto('affectations').values({
        bloc_id: Number(c.blocId), cle, date: c.date, moment: c.moment, role: c.role, agent_id: x.vers_id,
      }).execute();
    }
    return changer(x.id, 'valide');
  });

  app.post<{ Params: { id: string } }>('/api/echanges/:id/rejeter', { preHandler: exiger({ admin: true }) }, async (req, reply) => {
    const x = await charger(req.params.id);
    if (!x) return refus(reply, 404, 'Échange introuvable.');
    if (x.statut !== 'attente_admin') return refus(reply, 409, 'Cet échange n’attend pas de validation.');
    return changer(x.id, 'refuse_admin');
  });
}
