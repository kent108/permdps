import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Kysely } from 'kysely';
import { ajouterJours, creneauxDuPlanning, VILLES, type Ville } from '@permdps/shared';
import { insererId } from './connexion';
import type { Schema } from './db';
import { chargerAffectations, chargerContexte, tousLesBlocs, type Garde } from './planning';

const TYPES = ['indispo', 'conges'];
const DUREE_MAX_JOURS = 366;
const maintenant = () => new Date().toISOString();
const aujourdhui = () => maintenant().slice(0, 10);
const estDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
const jours = (debut: string, fin: string) => {
  const l: string[] = [];
  for (let d = debut; d <= fin; d = ajouterJours(d, 1)) l.push(d);
  return l;
};

export interface Depassement {
  date: string;
  quota: number;
  /** Agents de la même ville déjà en congés ce jour-là (visible de l'admin seulement). */
  deja: string[];
}

/** Les jours où des congés de cet agent dépasseraient le quota de sa ville. */
async function depassements(db: Kysely<Schema>, agentId: number, debut: string, fin: string, sauf?: number): Promise<Depassement[]> {
  const agent = await db.selectFrom('agents').select(['ville']).where('id', '=', agentId).executeTakeFirst();
  if (!agent) return [];
  const quota = await db.selectFrom('quotas').select('conges').where('ville', '=', agent.ville).executeTakeFirst();
  if (!quota) return [];
  const autres = await db.selectFrom('indisponibilites')
    .innerJoin('agents', 'agents.id', 'indisponibilites.agent_id')
    .select(['indisponibilites.id', 'indisponibilites.agent_id', 'indisponibilites.debut', 'indisponibilites.fin'])
    .where('agents.ville', '=', agent.ville).where('agents.actif', '=', 1)
    .where('indisponibilites.agent_id', '!=', agentId)
    .where('indisponibilites.type', '=', 'conges').where('indisponibilites.statut', '=', 'acceptee')
    .where('indisponibilites.debut', '<=', fin)
    .execute();
  return jours(debut, fin).flatMap((date) => {
    const deja = [...new Set(autres
      .filter((x) => x.id !== sauf && x.debut <= date && (!x.fin || x.fin >= date))
      .map((x) => String(x.agent_id)))];
    return deja.length + 1 > quota.conges ? [{ date, quota: quota.conges, deja }] : [];
  });
}

/** Les astreintes publiées de l'agent entre deux dates (échanges compris). */
async function astreintesPubliees(db: Kysely<Schema>, agentId: number, debut: string, fin: string): Promise<string[]> {
  const publiees = (await db.selectFrom('periodes').select('id').where('statut', '=', 'publiee').execute()).map((p) => p.id);
  const blocs = (await tousLesBlocs(db)).filter((b) => publiees.includes(b.periodeId));
  const ctx = await chargerContexte(db);
  const tous = await db.selectFrom('agents').select(['id', 'initiales', 'ville', 'role', 'rotation']).orderBy('id').execute();
  const agents = [...ctx.agents, ...tous.filter((a) => !ctx.agents.some((x) => x.id === String(a.id)))
    .map((a) => ({ id: String(a.id), initiales: a.initiales, ville: a.ville as Ville, role: a.role as 'agent' | 'admin', rotation: !!a.rotation }))];
  return [...new Set(creneauxDuPlanning(blocs, agents, await chargerAffectations(db))
    .filter((c) => c.agentId === String(agentId) && c.date >= debut && c.date <= fin)
    .map((c) => c.date))].sort();
}

const dateFr = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;

/**
 * Pour la page « À traiter » : congés demandés au-delà du quota, et brouillons générés
 * avant l'ajout d'absences sur leurs dates (à régénérer avant de publier).
 */
export async function absencesATraiter(db: Kysely<Schema>) {
  const demandes = await db.selectFrom('indisponibilites').selectAll().where('statut', '=', 'demandee').orderBy('cree_le').execute();
  const brouillons = await db.selectFrom('periodes').selectAll().where('statut', '=', 'brouillon').orderBy('debut').execute();
  const recentes = brouillons.length
    ? await db.selectFrom('indisponibilites').selectAll().where('statut', '=', 'acceptee').where('cree_le', '!=', '').orderBy('id').execute()
    : [];
  return {
    congesDemandes: await Promise.all(demandes.map(async (x) => ({
      id: x.id, agentId: String(x.agent_id), type: x.type, debut: x.debut, fin: x.fin, creeLe: x.cree_le,
      depassements: await depassements(db, x.agent_id, x.debut, x.fin ?? x.debut, x.id),
    }))),
    brouillonsARevoir: brouillons.map((p) => ({
      periodeId: p.id, debut: p.debut, fin: p.fin,
      absences: recentes.filter((x) => x.cree_le > p.cree_le && x.debut <= p.fin && (!x.fin || x.fin >= p.debut))
        .map((x) => ({ agentId: String(x.agent_id), type: x.type, debut: x.debut, fin: x.fin })),
    })).filter((b) => b.absences.length),
  };
}

/**
 * Absences saisies par les agents eux-mêmes (congés ou indisponibilité, jamais de motif).
 * Une absence sur une astreinte déjà publiée est refusée : il faut d'abord un échange.
 * Des congés au-delà du quota de la ville attendent la décision de l'admin.
 */
export function routesAbsences(app: FastifyInstance, db: Kysely<Schema>, exiger: Garde) {
  const refus = (reply: FastifyReply, code: number, erreur: string) => reply.code(code).send({ erreur });
  const vue = (x: { id: number; type: string; debut: string; fin: string | null; statut: string }) =>
    ({ id: x.id, type: x.type, debut: x.debut, fin: x.fin, statut: x.statut });

  // --- Agent ------------------------------------------------------------------

  app.get('/api/mes-absences', { preHandler: exiger() }, async (req) => {
    const lignes = await db.selectFrom('indisponibilites').selectAll().where('agent_id', '=', req.agent!.id)
      .where((w) => w.or([w('fin', 'is', null), w('fin', '>=', aujourdhui())]))
      .orderBy('debut').execute();
    return lignes.map(vue);
  });

  app.post<{ Body: { type?: string; debut?: string; fin?: string } }>('/api/mes-absences', { preHandler: exiger() }, async (req, reply) => {
    const moi = req.agent!.id;
    const { type = '', debut, fin } = req.body ?? {};
    if (!TYPES.includes(type)) return refus(reply, 400, 'Choisissez congés ou indisponibilité.');
    if (!estDate(debut) || !estDate(fin)) return refus(reply, 400, 'Indiquez la date de début et la date de fin.');
    if (fin < debut) return refus(reply, 400, 'La date de fin précède la date de début.');
    if (debut < aujourdhui()) return refus(reply, 400, 'Les dates passées ne se modifient plus : voyez avec l’administrateur.');
    if (jours(debut, fin).length > DUREE_MAX_JOURS) return refus(reply, 400, 'Une absence ne peut pas dépasser un an.');

    const chevauche = await db.selectFrom('indisponibilites').select('id').where('agent_id', '=', moi)
      .where('statut', '!=', 'refusee').where('debut', '<=', fin)
      .where((w) => w.or([w('fin', 'is', null), w('fin', '>=', debut)])).executeTakeFirst();
    if (chevauche) return refus(reply, 409, 'Vous avez déjà une absence sur une partie de ces dates.');

    const astreintes = await astreintesPubliees(db, moi, debut, fin);
    if (astreintes.length) {
      return refus(reply, 409, `Vous êtes d’astreinte le ${astreintes.map(dateFr).join(', ')} : proposez d’abord un échange.`);
    }

    const depasse = type === 'conges' ? await depassements(db, moi, debut, fin) : [];
    const statut = depasse.length ? 'demandee' : 'acceptee';
    const id = await insererId(db.insertInto('indisponibilites').values({
      agent_id: moi, debut, fin, type, statut, cree_le: maintenant(),
    }));
    req.journal = { cible: `absence:${id}` };
    // Les noms des collègues en congés ne sont jamais renvoyés à l'agent.
    return reply.code(201).send({ ...vue({ id, type, debut, fin, statut }), quotaAtteint: depasse.map((d) => d.date) });
  });

  app.delete<{ Params: { id: string } }>('/api/mes-absences/:id', { preHandler: exiger() }, async (req, reply) => {
    const x = await db.selectFrom('indisponibilites').selectAll().where('id', '=', Number(req.params.id)).executeTakeFirst();
    if (!x || x.agent_id !== req.agent!.id) return refus(reply, 404, 'Absence introuvable.');
    if (x.statut === 'acceptee' && x.debut <= aujourdhui()) {
      return refus(reply, 409, 'Cette absence a commencé : voyez avec l’administrateur.');
    }
    await db.deleteFrom('indisponibilites').where('id', '=', x.id).execute();
    return { ok: true };
  });

  // --- Administrateur ---------------------------------------------------------

  app.get('/api/quotas', { preHandler: exiger({ admin: true }) }, async () =>
    Object.fromEntries((await db.selectFrom('quotas').selectAll().execute()).map((q) => [q.ville, q.conges])));

  /** { Valence: 2, Montélimar: 1, Romans: null } : null ou absent = sans limite. */
  app.put<{ Body: Record<string, number | null> }>('/api/quotas', { preHandler: exiger({ admin: true }) }, async (req, reply) => {
    const b = req.body ?? {};
    for (const [ville, n] of Object.entries(b)) {
      if (!VILLES.includes(ville as Ville)) return refus(reply, 400, `Ville inconnue : ${ville}.`);
      if (n !== null && (!Number.isInteger(n) || n < 1 || n > 50)) return refus(reply, 400, 'Un quota est un nombre entier d’au moins 1.');
    }
    await db.transaction().execute(async (t) => {
      for (const [ville, n] of Object.entries(b)) {
        await t.deleteFrom('quotas').where('ville', '=', ville).execute();
        if (n !== null) await t.insertInto('quotas').values({ ville, conges: n }).execute();
      }
    });
    return Object.fromEntries((await db.selectFrom('quotas').selectAll().execute()).map((q) => [q.ville, q.conges]));
  });

  app.post<{ Params: { id: string } }>('/api/indisponibilites/:id/accepter', { preHandler: exiger({ admin: true }) }, async (req, reply) => {
    const x = await db.selectFrom('indisponibilites').selectAll().where('id', '=', Number(req.params.id)).executeTakeFirst();
    if (!x) return refus(reply, 404, 'Absence introuvable.');
    if (x.statut !== 'demandee') return refus(reply, 409, 'Cette demande a déjà été traitée.');
    const astreintes = await astreintesPubliees(db, x.agent_id, x.debut, x.fin ?? x.debut);
    if (astreintes.length) {
      return refus(reply, 409, `L’agent est d’astreinte le ${astreintes.map(dateFr).join(', ')} : il faut d’abord le remplacer.`);
    }
    await db.updateTable('indisponibilites').where('id', '=', x.id).set({ statut: 'acceptee' }).execute();
    return { ...vue({ ...x, statut: 'acceptee' }) };
  });

  app.post<{ Params: { id: string } }>('/api/indisponibilites/:id/refuser', { preHandler: exiger({ admin: true }) }, async (req, reply) => {
    const x = await db.selectFrom('indisponibilites').selectAll().where('id', '=', Number(req.params.id)).executeTakeFirst();
    if (!x) return refus(reply, 404, 'Absence introuvable.');
    if (x.statut !== 'demandee') return refus(reply, 409, 'Cette demande a déjà été traitée.');
    await db.updateTable('indisponibilites').where('id', '=', x.id).set({ statut: 'refusee' }).execute();
    return { ...vue({ ...x, statut: 'refusee' }) };
  });
}
