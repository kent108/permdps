import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Kysely, Selectable } from 'kysely';
import {
  agentsDuBloc, ajouterJours, besoinRenfort, bilanEquite, historiquePourGeneration, candidatsCreneau, cleCreneau, clesRemplacees, compter, creneauxDuBloc, creneauxDuPlanning,
  genererBrouillon, jourSemaine, joursOuvresDuBloc, problemesBloc,
  type Affectation, type Bloc, type TypeIndisponibilite, type Compteurs, type BlocsAlternance, type Parite, type Contexte, type NiveauAptitude, type Ville,
} from '@permdps/shared';
import { insererId } from './connexion';
import type { Schema, TableBlocs } from './db';

export type Garde = (options?: { admin?: boolean; avantChangement?: boolean }) => (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;

const SEMAINES_MAX = 26;
const aujourdhui = () => new Date().toISOString().slice(0, 10);
const id = (n: number | null) => (n === null ? null : String(n));
const num = (s: string | null | undefined) => (s === null || s === undefined || s === '' ? null : Number(s));

/** Un bloc tel que le moteur de règles le connaît (identifiants en texte). */
export function versBloc(b: Selectable<TableBlocs>): Bloc & { periodeId: number } {
  return {
    id: String(b.id), periodeId: b.periode_id, type: b.type as Bloc['type'], debut: b.debut,
    titulaireId: id(b.titulaire_id), renfortId: id(b.renfort_id), nuitId: id(b.nuit_id),
    renfortIds: b.renforts_jours === null ? null : b.renforts_jours.split(',').map((x) => x || null),
    nuitsAuRenfort: !!b.nuits_renfort,
  };
}

/** Agents actifs, aptitudes et indisponibilités, au format du moteur de règles. */
export async function chargerContexte(db: Kysely<Schema>): Promise<Contexte> {
  const [agents, aptitudes, indispos, alternances] = await Promise.all([
    db.selectFrom('agents').select(['id', 'initiales', 'ville', 'role', 'rotation']).where('actif', '=', 1).orderBy('id').execute(),
    db.selectFrom('aptitudes').selectAll().orderBy('id').execute(),
    // Seules les absences acceptées comptent (pas les congés en attente ou refusés).
    db.selectFrom('indisponibilites').selectAll().where('statut', '=', 'acceptee').orderBy('id').execute(),
    db.selectFrom('alternances').selectAll().orderBy('id').execute(),
  ]);
  return {
    agents: agents.map((a) => ({
      id: String(a.id), initiales: a.initiales, ville: a.ville as Ville, role: a.role as 'agent' | 'admin', rotation: !!a.rotation,
    })),
    aptitudes: aptitudes.map((a) => ({ agentId: String(a.agent_id), niveau: a.niveau as NiveauAptitude, debut: a.debut, ...(a.fin && { fin: a.fin }) })),
    indisponibilites: indispos.map((i) => ({
      agentId: String(i.agent_id), debut: i.debut, ...(i.fin && { fin: i.fin }), type: i.type as TypeIndisponibilite,
    })),
    alternances: alternances.map((a) => ({
      agentId: String(a.agent_id), parite: a.parite as Parite, blocs: a.blocs as BlocsAlternance, debut: a.debut, ...(a.fin && { fin: a.fin }),
    })),
  };
}

/** Créneaux dont la personne a changé (échanges validés, modifications de l'admin). */
export async function chargerAffectations(db: Kysely<Schema>): Promise<Affectation[]> {
  return (await db.selectFrom('affectations').selectAll().orderBy('id').execute()).map((a) => ({
    blocId: String(a.bloc_id), date: a.date, moment: a.moment as Affectation['moment'],
    role: a.role as Affectation['role'], agentId: a.agent_id === null ? null : String(a.agent_id),
  }));
}

/** Compteurs de départ repris du tableur, et la date à laquelle ils sont arrêtés. */
export async function chargerReprises(db: Kysely<Schema>): Promise<{ au: string | null; compteurs: Map<string, Compteurs> }> {
  const lignes = await db.selectFrom('reprises').selectAll().execute();
  return {
    au: lignes[0]?.au ?? null,
    compteurs: new Map(lignes.map((r) => [String(r.agent_id), {
      nuits: r.nuits, nuitsWeekendFerie: r.nuits_weekend, jours: r.jours, renforts: r.renforts,
    }])),
  };
}

export async function tousLesBlocs(db: Kysely<Schema>) {
  return (await db.selectFrom('blocs').selectAll().orderBy('debut').execute()).map(versBloc);
}

export function routesPlanning(app: FastifyInstance, db: Kysely<Schema>, exiger: Garde) {
  const admin = { preHandler: exiger({ admin: true }) };

  async function aPourvoir(periodeId: number) {
    const blocs = (await db.selectFrom('blocs').selectAll().where('periode_id', '=', periodeId).execute()).map(versBloc);
    const ctx = await chargerContexte(db);
    return creneauxDuPlanning(blocs, ctx.agents, await chargerAffectations(db)).filter((c) => !c.agentId).length;
  }

  /**
   * Planning publié, pour tous les connectés : les brouillons n'y figurent jamais.
   * L'annuaire ne contient que initiales, ville et couleur (pas d'identifiant de connexion).
   */
  app.get('/api/planning', { preHandler: exiger() }, async () => {
    const publiees = await db.selectFrom('periodes').select(['id', 'debut', 'fin'])
      .where('statut', '=', 'publiee').orderBy('debut').execute();
    const ids = publiees.map((p) => p.id);
    const blocs = ids.length
      ? (await db.selectFrom('blocs').selectAll().where('periode_id', 'in', ids).orderBy('debut').execute()).map(versBloc)
      : [];
    const agents = await db.selectFrom('agents').select(['id', 'initiales', 'ville', 'couleur', 'role', 'rotation']).orderBy('id').execute();
    return {
      periodes: publiees.map((p) => ({ debut: p.debut, fin: p.fin })),
      blocs: blocs.map(({ periodeId: _, ...b }) => b),
      affectations: (await chargerAffectations(db)).filter((a) => blocs.some((b) => b.id === a.blocId)),
      agents: agents.map((a) => ({ id: String(a.id), initiales: a.initiales, ville: a.ville, couleur: a.couleur, role: a.role, rotation: !!a.rotation })),
    };
  });

  /**
   * Calcule les blocs de `semaines` semaines à partir du lundi `debut`. Les écarts d'équité
   * (reprise du tableur et plannings publiés, plus les semaines gardées de `periodeGardee`)
   * sont rattrapés ; le week-end juste avant compte pour le non-enchaînement. Les blocs
   * `remplaces` sont ignorés.
   */
  async function calculerBlocs(
    ctx: Contexte, debut: string, semaines: number, nuitsDelegueesA: string | null, minimum: boolean, remplaces: Set<string>, periodeGardee?: number,
  ) {
    const tous = (await tousLesBlocs(db)).filter((b) => !remplaces.has(b.id));
    const publiees = (await db.selectFrom('periodes').select('id').where('statut', '=', 'publiee').execute()).map((p) => p.id);
    // Un brouillon n'a pas eu lieu : il ne compte pas dans l'historique.
    const historiques = tous.filter((b) => publiees.includes(b.periodeId) || b.periodeId === periodeGardee);
    const affectations = (await chargerAffectations(db)).filter((a) => !remplaces.has(a.blocId));
    const { au, compteurs } = await chargerReprises(db);
    const premier = historiques.filter((b) => b.debut < debut)[0]?.debut ?? debut;
    const depuis = au && ajouterJours(au, 1) > premier ? ajouterJours(au, 1) : premier;
    const bilan = bilanEquite(ctx, creneauxDuPlanning(historiques, ctx.agents, affectations), depuis, ajouterJours(debut, -1), compteurs);
    return genererBrouillon(ctx, {
      debut, semaines, historique: historiquePourGeneration(bilan), minimumParType: minimum,
      nuitsDelegueesA: nuitsDelegueesA ? String(nuitsDelegueesA) : undefined,
      precedent: tous.find((b) => b.debut === ajouterJours(debut, -3)) ?? null,
      // Dernier bloc de chacun avant la période (titulaire ou nuits), pour espacer.
      derniers: Object.fromEntries(historiques.filter((b) => b.debut < debut).sort((x, y) => x.debut.localeCompare(y.debut))
        .flatMap((b) => [...agentsDuBloc(b)].map((id) => [id, b.debut]))),
    });
  }

  /** Renforts jour par jour, pour la colonne `renforts_jours`. */
  const enTexte = (ids: (string | null)[] | null | undefined) => (ids ? ids.map((x) => x ?? '').join(',') : null);
  const enLignes = (periodeId: number, blocs: Bloc[]) => blocs.map((b) => ({
    periode_id: periodeId, type: b.type, debut: b.debut,
    titulaire_id: num(b.titulaireId), renfort_id: num(b.renfortId), nuit_id: num(b.nuitId), renforts_jours: enTexte(b.renfortIds),
    nuits_renfort: b.nuitsAuRenfort ? 1 : 0,
  }));

  /**
   * Bilan d'équité entre deux dates : plannings publiés (et brouillons si demandé),
   * échanges et modifications compris, plus la reprise du tableur.
   */
  app.get<{ Querystring: { debut?: string; fin?: string; brouillons?: string } }>('/api/equite', admin, async (req, reply) => {
    const periodes = await db.selectFrom('periodes').selectAll().orderBy('debut').execute();
    const retenues = periodes.filter((p) => p.statut === 'publiee' || req.query.brouillons === '1');
    const reprises = await chargerReprises(db);
    const date = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);
    const debut = date(req.query.debut) ?? (reprises.au ? ajouterJours(reprises.au, 1) : retenues[0]?.debut ?? null);
    const fin = date(req.query.fin) ?? retenues.at(-1)?.fin ?? null;
    if (!debut || !fin) return { debut, fin, repriseAu: reprises.au, lignes: [] };
    if (fin < debut) return reply.code(400).send({ erreur: 'La date de fin précède la date de début.' });
    const ids = retenues.map((p) => p.id);
    const blocs = (await tousLesBlocs(db)).filter((b) => ids.includes(b.periodeId));
    const ctx = await chargerContexte(db);
    const creneaux = creneauxDuPlanning(blocs, ctx.agents, await chargerAffectations(db));
    return { debut, fin, repriseAu: reprises.au, lignes: bilanEquite(ctx, creneaux, debut, fin, reprises.compteurs) };
  });

  app.get('/api/reprises', admin, async () => {
    const r = await chargerReprises(db);
    return { au: r.au, lignes: [...r.compteurs].map(([agentId, c]) => ({ agentId, ...c })) };
  });

  /** Remplace toute la reprise : les compteurs du tableur, arrêtés à une date. Jamais commités. */
  app.put<{ Body: { au?: string; lignes?: { agentId?: string; nuits?: number; nuitsWeekendFerie?: number; jours?: number; renforts?: number }[] } }>(
    '/api/reprises', admin, async (req, reply) => {
      const { au = '', lignes = [] } = req.body ?? {};
      if (!/^\d{4}-\d{2}-\d{2}$/.test(au)) return reply.code(400).send({ erreur: 'Date d’arrêt des compteurs invalide.' });
      const ctx = await chargerContexte(db);
      const entier = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) < 10_000;
      const problemes: string[] = [];
      for (const l of lignes) {
        const a = ctx.agents.find((x) => x.id === String(l.agentId));
        if (!a) problemes.push('Agent inconnu.');
        else if (![l.nuits, l.nuitsWeekendFerie, l.jours ?? 0, l.renforts].every(entier)) problemes.push(`${a.initiales} : des nombres entiers positifs.`);
        else if (l.nuitsWeekendFerie! > l.nuits!) problemes.push(`${a.initiales} : plus de nuits de week-end que de nuits.`);
      }
      if (problemes.length) return reply.code(400).send({ erreur: 'Reprise invalide.', problemes });
      await db.transaction().execute(async (t) => {
        await t.deleteFrom('reprises').execute();
        if (lignes.length) {
          await t.insertInto('reprises').values(lignes.map((l) => ({
            agent_id: Number(l.agentId), nuits: l.nuits!, nuits_weekend: l.nuitsWeekendFerie!, jours: l.jours ?? 0, renforts: l.renforts!, au,
          }))).execute();
        }
      });
      return { ok: true };
    });

  app.get('/api/periodes', admin, async () => {
    const periodes = await db.selectFrom('periodes').selectAll().orderBy('debut').execute();
    return Promise.all(periodes.map(async (p) => ({
      id: p.id, debut: p.debut, fin: p.fin, statut: p.statut, publieLe: p.publie_le, creneauxAPourvoir: await aPourvoir(p.id),
    })));
  });

  /** La période, ses blocs, et les blocs voisins des autres périodes (pour le non-enchaînement). */
  async function detail(periodeId: number) {
    const p = await db.selectFrom('periodes').selectAll().where('id', '=', periodeId).executeTakeFirst();
    if (!p) return null;
    const tous = await tousLesBlocs(db);
    const blocs = tous.filter((b) => b.periodeId === p.id);
    const avant = tous.filter((b) => b.debut < p.debut).at(-1) ?? null;
    const apres = tous.find((b) => b.debut > p.fin) ?? null;
    const voisins = [avant, apres].filter((b) => b !== null);
    return {
      periode: { id: p.id, debut: p.debut, fin: p.fin, statut: p.statut, publieLe: p.publie_le },
      blocs,
      voisins,
      // Celles des blocs voisins comptent pour le non-enchaînement.
      affectations: (await chargerAffectations(db)).filter((a) => [...blocs, ...voisins].some((b) => b.id === a.blocId)),
    };
  }

  app.get<{ Params: { id: string } }>('/api/periodes/:id', admin, async (req, reply) =>
    (await detail(Number(req.params.id))) ?? reply.code(404).send({ erreur: 'Période introuvable.' }));

  app.post<{ Body: { debut?: string; semaines?: number; nuitsDelegueesA?: string | null; minimum?: boolean } }>('/api/periodes', admin, async (req, reply) => {
    const { debut = '', semaines = 0, nuitsDelegueesA = null, minimum = false } = req.body ?? {};
    const problemes: string[] = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(debut) || Number.isNaN(Date.parse(debut))) problemes.push('Date de début invalide.');
    else if (jourSemaine(debut) !== 1) problemes.push('La période doit commencer un lundi.');
    if (!Number.isInteger(semaines) || semaines < 1 || semaines > SEMAINES_MAX) problemes.push(`Entre 1 et ${SEMAINES_MAX} semaines.`);
    const ctx = await chargerContexte(db);
    if (nuitsDelegueesA && !ctx.agents.some((a) => a.id === String(nuitsDelegueesA))) problemes.push('Personne inconnue pour les nuits.');
    if (problemes.length) return reply.code(400).send({ erreur: 'Période invalide.', problemes });

    const fin = ajouterJours(debut, semaines * 7 - 1);
    const chevauche = await db.selectFrom('periodes').select('id')
      .where('debut', '<=', fin).where('fin', '>=', debut).executeTakeFirst();
    if (chevauche) return reply.code(409).send({ erreur: 'Une autre période couvre déjà une partie de ces dates.' });

    const blocs = await calculerBlocs(ctx, debut, semaines, nuitsDelegueesA, minimum === true, new Set());

    const periodeId = await insererId(db.insertInto('periodes').values({
      debut, fin, statut: 'brouillon', cree_le: new Date().toISOString(), publie_le: null,
    }));
    req.journal = { cible: `periode:${periodeId}`, detail: `${debut} → ${fin}` };
    await db.insertInto('blocs').values(enLignes(periodeId, blocs)).execute();
    return reply.code(201).send(await detail(periodeId));
  });

  /** L'admin change le titulaire, le renfort ou la personne des nuits d'un bloc ; les règles s'appliquent. */
  app.patch<{ Params: { id: string }; Body: { titulaireId?: string | null; renfortId?: string | null; renfortIds?: (string | null)[] | null; nuitId?: string | null; nuitsAuRenfort?: boolean } }>(
    '/api/blocs/:id', admin, async (req, reply) => {
      const tous = await tousLesBlocs(db);
      const actuel = tous.find((b) => b.id === req.params.id);
      if (!actuel) return reply.code(404).send({ erreur: 'Bloc introuvable.' });
      const b = req.body ?? {};
      const texte = (v: string | null | undefined, defaut: string | null) => (v === undefined ? defaut : v === null || v === '' ? null : String(v));
      const propose: Bloc = {
        ...actuel,
        titulaireId: texte(b.titulaireId, actuel.titulaireId),
        // Renfort jour par jour s'il est fourni ; sinon une seule personne pour tout le bloc.
        renfortId: Array.isArray(b.renfortIds) ? null : texte(b.renfortId, actuel.renfortId),
        renfortIds: Array.isArray(b.renfortIds)
          ? joursOuvresDuBloc(actuel).map((_, i) => texte(b.renfortIds![i] ?? null, null))
          : b.renfortId !== undefined || b.renfortIds === null ? null : actuel.renfortIds ?? null,
        nuitId: texte(b.nuitId, actuel.nuitId ?? null),
        nuitsAuRenfort: b.nuitsAuRenfort === undefined ? !!actuel.nuitsAuRenfort : b.nuitsAuRenfort === true,
      };
      const ctx = await chargerContexte(db);
      // Sans renfort (titulaire de Valence ou bloc à pourvoir), les nuits ne peuvent pas lui revenir.
      if (!besoinRenfort(ctx.agents.find((a) => a.id === propose.titulaireId) ?? null)) propose.nuitsAuRenfort = false;
      const problemes = problemesBloc(ctx, propose, tous.map((x) => (x.id === propose.id ? propose : x)));
      if (problemes.length) return reply.code(400).send({ erreur: 'Ce choix ne respecte pas les règles.', problemes });
      await db.updateTable('blocs').where('id', '=', Number(actuel.id)).set({
        titulaire_id: num(propose.titulaireId), renfort_id: num(propose.renfortId), nuit_id: num(propose.nuitId ?? null),
        renforts_jours: enTexte(propose.renfortIds), nuits_renfort: propose.nuitsAuRenfort ? 1 : 0,
      }).execute();
      // Les créneaux dont la personne prévue change suivent le bloc : leurs modifications une à une sont abandonnées.
      const cles = clesRemplacees(actuel, propose, ctx.agents);
      if (cles.length) await db.deleteFrom('affectations').where('cle', 'in', cles).execute();
      return propose;
    });

  /**
   * L'admin change la personne d'un seul créneau, ou le laisse « à pourvoir » (agentId null).
   * Remettre la personne prévue par le bloc efface la modification.
   */
  app.put<{ Body: { blocId?: string; date?: string; moment?: string; role?: string; agentId?: string | null } }>(
    '/api/creneaux', admin, async (req, reply) => {
      const b = req.body ?? {};
      const tous = await tousLesBlocs(db);
      const bloc = tous.find((x) => x.id === String(b.blocId));
      if (!bloc) return reply.code(404).send({ erreur: 'Bloc introuvable.' });
      const ctx = await chargerContexte(db);
      const creneaux = creneauxDuPlanning(tous, ctx.agents, await chargerAffectations(db));
      const cle = cleCreneau({ blocId: bloc.id, date: String(b.date), moment: b.moment === 'nuit' ? 'nuit' : 'jour', role: b.role as Affectation['role'] });
      const creneau = creneaux.find((c) => cleCreneau(c) === cle);
      if (!creneau) return reply.code(404).send({ erreur: 'Créneau introuvable dans ce bloc.' });

      const enCours = await db.selectFrom('echanges').select('cles').where('statut', 'in', ['attente_agent', 'attente_admin']).execute();
      if (enCours.some((e) => (JSON.parse(e.cles) as string[]).includes(cle))) {
        return reply.code(409).send({ erreur: 'Un échange est en cours sur ce créneau : refusez-le d’abord depuis « À traiter ».' });
      }
      const agentId = b.agentId === null || b.agentId === undefined || b.agentId === '' ? null : String(b.agentId);
      if (agentId && agentId !== creneau.agentId && !candidatsCreneau(ctx, creneau, tous, creneaux).some((a) => a.id === agentId)) {
        return reply.code(400).send({
          erreur: 'Ce choix ne respecte pas les règles.',
          problemes: ['Cette personne ne peut pas assurer ce créneau (aptitude, indisponibilité, déjà prise à ce moment, ou bloc voisin).'],
        });
      }

      const prevu = creneauxDuBloc(bloc, ctx.agents).find((c) => cleCreneau(c) === cle)!.agentId;
      await db.deleteFrom('affectations').where('cle', '=', cle).execute();
      if (agentId !== prevu) {
        await db.insertInto('affectations').values({
          bloc_id: Number(bloc.id), cle, date: creneau.date, moment: creneau.moment, role: creneau.role, agent_id: num(agentId),
        }).execute();
      }
      return detail(bloc.periodeId);
    });

  app.post<{ Params: { id: string } }>('/api/periodes/:id/publier', admin, async (req, reply) => {
    const p = await db.selectFrom('periodes').selectAll().where('id', '=', Number(req.params.id)).executeTakeFirst();
    if (!p) return reply.code(404).send({ erreur: 'Période introuvable.' });
    if (p.statut === 'publiee') return reply.code(409).send({ erreur: 'Cette période est déjà publiée.' });
    await db.updateTable('periodes').where('id', '=', p.id).set({ statut: 'publiee', publie_le: new Date().toISOString() }).execute();
    return detail(p.id);
  });

  /**
   * Supprime une période, ses blocs, ses échanges et ses créneaux modifiés. Un planning publié
   * a pu être vu des agents : il faut confirmer en tapant « SUPPRIMER ».
   */
  app.delete<{ Params: { id: string }; Querystring: { confirmation?: string } }>('/api/periodes/:id', admin, async (req, reply) => {
    const p = await db.selectFrom('periodes').selectAll().where('id', '=', Number(req.params.id)).executeTakeFirst();
    if (!p) return reply.code(404).send({ erreur: 'Période introuvable.' });
    if (p.statut !== 'brouillon' && req.query.confirmation !== 'SUPPRIMER') {
      return reply.code(409).send({ erreur: 'Planning publié : tapez SUPPRIMER pour confirmer.' });
    }
    await db.transaction().execute(async (t) => {
      const blocs = (await t.selectFrom('blocs').select('id').where('periode_id', '=', p.id).execute()).map((b) => b.id);
      if (blocs.length) {
        await t.deleteFrom('echanges').where('bloc_id', 'in', blocs).execute();
        await t.deleteFrom('affectations').where('bloc_id', 'in', blocs).execute();
        await t.deleteFrom('blocs').where('id', 'in', blocs).execute();
      }
      await t.deleteFrom('periodes').where('id', '=', p.id).execute();
    });
    return { ok: true };
  });

  /**
   * Recalcule une période avec les agents et restrictions d'aujourd'hui. Les semaines déjà
   * commencées sont gardées (elles ont eu lieu) ; les autres blocs sont remplacés, avec leurs
   * échanges et créneaux modifiés. La période repasse en brouillon.
   */
  app.post<{ Params: { id: string }; Body: { nuitsDelegueesA?: string | null; minimum?: boolean } }>('/api/periodes/:id/regenerer', admin, async (req, reply) => {
    const p = await db.selectFrom('periodes').selectAll().where('id', '=', Number(req.params.id)).executeTakeFirst();
    if (!p) return reply.code(404).send({ erreur: 'Période introuvable.' });
    const ctx = await chargerContexte(db);
    const nuitsDelegueesA = req.body?.nuitsDelegueesA ?? null;
    if (nuitsDelegueesA && !ctx.agents.some((a) => a.id === String(nuitsDelegueesA))) {
      return reply.code(400).send({ erreur: 'Personne inconnue pour les nuits.' });
    }

    // Premier lundi pas encore commencé (ou le début de la période s'il est à venir).
    const auj = aujourdhui();
    let depart = p.debut;
    while (depart <= auj) depart = ajouterJours(depart, 7);
    const semaines = Math.round((Date.parse(p.fin) - Date.parse(depart)) / 86_400_000 + 1) / 7;
    if (semaines < 1) return reply.code(409).send({ erreur: 'Toutes les semaines de cette période ont commencé : rien à régénérer.' });

    const remplaces = (await db.selectFrom('blocs').select('id').where('periode_id', '=', p.id).where('debut', '>=', depart).execute()).map((b) => b.id);
    const blocs = await calculerBlocs(ctx, depart, semaines, nuitsDelegueesA, req.body?.minimum === true, new Set(remplaces.map(String)), p.id);
    await db.transaction().execute(async (t) => {
      if (remplaces.length) {
        await t.deleteFrom('echanges').where('bloc_id', 'in', remplaces).execute();
        await t.deleteFrom('affectations').where('bloc_id', 'in', remplaces).execute();
        await t.deleteFrom('blocs').where('id', 'in', remplaces).execute();
      }
      await t.insertInto('blocs').values(enLignes(p.id, blocs)).execute();
      // Nouvelle date de calcul : les absences saisies avant sont prises en compte.
      await t.updateTable('periodes').where('id', '=', p.id).set({ statut: 'brouillon', publie_le: null, cree_le: new Date().toISOString() }).execute();
    });
    return detail(p.id);
  });
}
