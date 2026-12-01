import { creneauxDuBloc } from './creneaux';
import { creneauALaJournee, enchaine, peutAssurer } from './eligibilite';
import type { Affectation, Agent, Bloc, Contexte, Creneau } from './types';

/** Identifie un créneau : une nuit par date, et pour le jour le rôle (titulaire ou renfort). */
export function cleCreneau(c: Pick<Creneau, 'blocId' | 'date' | 'moment' | 'role'>): string {
  return `${c.blocId}|${c.date}|${c.moment === 'nuit' ? 'nuit' : c.role}`;
}

/** Les créneaux de tous les blocs, avec les échanges et modifications appliqués. */
export function creneauxDuPlanning(blocs: Bloc[], agents: Agent[], affectations: Affectation[] = []): Creneau[] {
  const modifs = new Map(affectations.map((a) => [cleCreneau(a), a.agentId]));
  return blocs.flatMap((b) => creneauxDuBloc(b, agents)).map((c) => {
    const k = cleCreneau(c);
    return modifs.has(k) ? { ...c, agentId: modifs.get(k)!, modifie: true } : c;
  });
}

export type TypeEchange = 'jour' | 'nuit' | 'bloc';

/**
 * Les créneaux qu'un agent cède : sa journée ou sa nuit d'une date, ou tous ses créneaux
 * d'un bloc. Vide si l'agent n'a rien à cette place.
 */
export function creneauxACeder(
  creneaux: Creneau[], cedantId: string, type: TypeEchange, blocId: string, date?: string,
): Creneau[] {
  return creneaux.filter((c) => c.blocId === blocId && c.agentId === cedantId
    && (type === 'bloc' || (c.date === date && c.moment === type)));
}

/**
 * Les collègues à qui proposer l'échange : personnes de la rotation (admin compris s'il en fait partie), aptes et disponibles pour
 * chaque créneau, pas déjà pris au même moment, et sans bloc voisin (non-enchaînement).
 */
export function candidatsEchange(
  ctx: Contexte, cedantId: string, aCeder: Creneau[], blocs: Bloc[], creneaux: Creneau[],
): Agent[] {
  const premier = aCeder[0];
  if (!premier) return [];
  return ctx.agents.filter((a) => a.rotation && a.id !== cedantId
    && aCeder.every((c) => peutAssurer(ctx, a, c)
      && !creneaux.some((x) => x.agentId === a.id && x.date === c.date && x.moment === c.moment))
    // Une journée de renfort (et sa nuit, le cas échéant) ne bloque rien : pas de non-enchaînement pour elle.
    && (aCeder.every((c) => creneauALaJournee(c, blocs.find((b) => b.id === c.blocId))) || !enchaine(a.id, premier.blocId, blocs, creneaux)));
}

/**
 * Qui l'admin peut placer sur un créneau : apte et disponible, pas déjà pris au même moment
 * sur un autre créneau, et sans bloc voisin. L'admin peut se placer lui-même.
 */
export function candidatsCreneau(ctx: Contexte, creneau: Creneau, blocs: Bloc[], creneaux: Creneau[]): Agent[] {
  const cle = cleCreneau(creneau);
  return ctx.agents.filter((a) => peutAssurer(ctx, a, creneau)
    && !creneaux.some((x) => x.agentId === a.id && x.date === creneau.date && x.moment === creneau.moment && cleCreneau(x) !== cle)
    && (creneauALaJournee(creneau, blocs.find((b) => b.id === creneau.blocId)) || !enchaine(a.id, creneau.blocId, blocs, creneaux)));
}

/**
 * Quand l'admin change un bloc entier, les créneaux dont la personne prévue change
 * reprennent la valeur du bloc : leurs modifications une à une sont abandonnées.
 */
export function clesRemplacees(ancien: Bloc, nouveau: Bloc, agents: Agent[]): string[] {
  const apres = new Map(creneauxDuBloc(nouveau, agents).map((c) => [cleCreneau(c), c.agentId]));
  return creneauxDuBloc(ancien, agents)
    .filter((c) => !apres.has(cleCreneau(c)) || apres.get(cleCreneau(c)) !== c.agentId)
    .map(cleCreneau);
}
