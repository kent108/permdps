import { dansPeriode, numeroSemaine } from './dates';
import { besoinRenfort, joursDuBloc, joursOuvresDuBloc, nuitsDuRenfort, renfortsDuBloc } from './creneaux';
import { VILLE_PRINCIPALE, type Agent, type Bloc, type Contexte, type Creneau, type ISODate, type NiveauAptitude } from './types';

/** Niveau d'aptitude d'un agent à une date. Sans période déclarée : jour et nuit. */
export function niveauAu(ctx: Contexte, agentId: string, date: ISODate): NiveauAptitude {
  const apt = ctx.aptitudes.find((a) => a.agentId === agentId && dansPeriode(date, a.debut, a.fin));
  return apt?.niveau ?? 'jour_nuit';
}

export function estDisponible(ctx: Contexte, agentId: string, date: ISODate): boolean {
  if (niveauAu(ctx, agentId, date) === 'aucune') return false;
  return !ctx.indisponibilites.some((i) => i.agentId === agentId && dansPeriode(date, i.debut, i.fin));
}

/** L'agent a-t-il une alternance qui écarte ce bloc ? (génération seulement) */
export function exclusParAlternance(ctx: Contexte, agentId: string, bloc: Pick<Bloc, 'type' | 'debut'>): boolean {
  const parite = numeroSemaine(bloc.debut) % 2 === 0 ? 'paire' : 'impaire';
  return (ctx.alternances ?? []).some((a) => a.agentId === agentId && a.parite === parite
    && (a.blocs === 'tous' || a.blocs === bloc.type) && dansPeriode(bloc.debut, a.debut, a.fin));
}

/** Aptitude, disponibilité et ville pour un créneau, sans regarder les blocs voisins. */
export function peutAssurer(ctx: Contexte, agent: Agent, creneau: Pick<Creneau, 'date' | 'moment' | 'couverture'>): boolean {
  if (!estDisponible(ctx, agent.id, creneau.date)) return false;
  if (creneau.moment === 'nuit' && niveauAu(ctx, agent.id, creneau.date) !== 'jour_nuit') return false;
  if (creneau.couverture !== 'toutes' && creneau.moment === 'jour' && agent.ville !== creneau.couverture) return false;
  return true;
}

/**
 * Un créneau « à la journée » : le renfort à Valence, ou la nuit que le renfort du jour assure
 * à la suite (`nuitsAuRenfort`). Il ne bloque ni le bloc voisin ni l'espacement.
 */
export function creneauALaJournee(creneau: Pick<Creneau, 'date' | 'moment' | 'role'>, bloc: Bloc | undefined): boolean {
  if (creneau.role === 'renfort') return true;
  return !!bloc?.nuitsAuRenfort && creneau.moment === 'nuit' && creneau.role === 'nuit_deleguee'
    && joursOuvresDuBloc(bloc).includes(creneau.date);
}

/**
 * Les agents d'astreinte sur un bloc : titulaire et nuits du bloc. Les créneaux à la journée
 * (renfort à Valence, et sa nuit le cas échéant) n'en font pas partie. Si les créneaux du bloc
 * sont fournis (échanges et modifications appliqués), ce sont eux qui font foi.
 */
export function agentsDuBloc(bloc: Bloc, creneaux: Creneau[] = []): Set<string> {
  const duBloc = creneaux.filter((c) => c.blocId === bloc.id);
  if (duBloc.length) return new Set(duBloc.flatMap((c) => (c.agentId && !creneauALaJournee(c, bloc) ? [c.agentId] : [])));
  return new Set([bloc.titulaireId, bloc.nuitId].filter((id): id is string => !!id));
}

/**
 * Non-enchaînement : un agent présent sur le bloc juste avant ou juste après
 * ne peut pas être placé sur ce bloc. `blocs` est trié par date.
 */
export function enchaine(agentId: string, blocId: string, blocs: Bloc[], creneaux: Creneau[] = []): boolean {
  const i = blocs.findIndex((b) => b.id === blocId);
  if (i < 0) return false;
  return [blocs[i - 1], blocs[i + 1]].some((b) => !!b && agentsDuBloc(b, creneaux).has(agentId));
}

/** Les collègues qui peuvent reprendre un créneau (échange ou remplacement). */
export function candidatsPourCreneau(
  ctx: Contexte, creneau: Creneau, blocs: Bloc[], creneaux: Creneau[] = [],
): Agent[] {
  return ctx.agents.filter((a) =>
    a.id !== creneau.agentId
    && peutAssurer(ctx, a, creneau)
    && (creneauALaJournee(creneau, blocs.find((b) => b.id === creneau.blocId)) || !enchaine(a.id, creneau.blocId, blocs, creneaux)));
}

/** Les collègues qui peuvent reprendre d'un coup tous les créneaux d'un agent dans un bloc. */
export function candidatsPourBloc(
  ctx: Contexte, cedantId: string, blocId: string, blocs: Bloc[], creneaux: Creneau[],
): Agent[] {
  const aCeder = creneaux.filter((c) => c.blocId === blocId && c.agentId === cedantId);
  if (!aCeder.length) return [];
  return ctx.agents.filter((a) =>
    a.id !== cedantId
    && aCeder.every((c) => peutAssurer(ctx, a, c))
    && (aCeder.every((c) => creneauALaJournee(c, blocs.find((b) => b.id === blocId))) || !enchaine(a.id, blocId, blocs, creneaux)));
}

/**
 * Peut-on confier ce bloc à cet agent comme titulaire ?
 * Il doit être disponible tous les jours du bloc et apte jour et nuit,
 * sauf pour les nuits confiées à quelqu'un d'autre (personne désignée ou renfort du jour).
 */
export function peutEtreTitulaire(
  ctx: Contexte, agent: Agent, bloc: Pick<Bloc, 'type' | 'debut' | 'nuitId' | 'nuitsAuRenfort'>,
): boolean {
  const auRenfort = nuitsDuRenfort(bloc, agent);
  return joursDuBloc(bloc).every((date) => {
    if (!estDisponible(ctx, agent.id, date)) return false;
    return !!bloc.nuitId || auRenfort.includes(date) || niveauAu(ctx, agent.id, date) === 'jour_nuit';
  });
}

export interface CandidatsBloc {
  titulaires: Agent[];
  /** Qui peut tenir le renfort tous les jours ouvrés du bloc. Vide quand le titulaire est de Valence : pas de renfort. */
  renforts: Agent[];
  /** Qui peut tenir le renfort chaque jour ouvré du bloc, jour par jour. */
  renfortsJours: Agent[][];
  /** Qui peut prendre toutes les nuits du bloc à la place du titulaire (apte de jour seulement). */
  nuits: Agent[];
}

/**
 * Qui l'admin peut placer sur un bloc, en tenant compte des autres choix du bloc et des
 * blocs voisins (`blocs`, triés par date, contient le bloc). L'admin peut se placer lui-même.
 */
export function candidatsBloc(ctx: Contexte, bloc: Bloc, blocs: Bloc[]): CandidatsBloc {
  const libre = (a: Agent) => !enchaine(a.id, bloc.id, blocs);
  const titulaire = ctx.agents.find((a) => a.id === bloc.titulaireId) ?? null;
  const jours = joursDuBloc(bloc);
  // Une journée de renfort ne bloque rien : pas de non-enchaînement, seulement l'aptitude et la disponibilité du jour.
  // S'il enchaîne sur la nuit (`nuitsAuRenfort`), il doit aussi être apte de nuit ce jour-là.
  const auRenfort = nuitsDuRenfort(bloc, titulaire);
  const renfortsJours = joursOuvresDuBloc(bloc).map((date) => (!besoinRenfort(titulaire) ? [] : ctx.agents.filter((a) =>
    a.id !== bloc.titulaireId && a.id !== bloc.nuitId && a.ville === VILLE_PRINCIPALE
    && peutAssurer(ctx, a, { date, moment: 'jour', couverture: VILLE_PRINCIPALE })
    && (!auRenfort.includes(date) || peutAssurer(ctx, a, { date, moment: 'nuit', couverture: 'toutes' })))));
  return {
    titulaires: ctx.agents.filter((a) => a.id !== bloc.nuitId && libre(a) && peutEtreTitulaire(ctx, a, bloc)),
    renforts: (renfortsJours[0] ?? []).filter((a) => renfortsJours.every((l) => l.includes(a))),
    renfortsJours,
    nuits: ctx.agents.filter((a) =>
      a.id !== bloc.titulaireId && libre(a)
      && jours.every((date) => peutAssurer(ctx, a, { date, moment: 'nuit', couverture: 'toutes' }))),
  };
}

const auRenfort = (bloc: Bloc, ctx: Contexte) => nuitsDuRenfort(bloc, ctx.agents.find((a) => a.id === bloc.titulaireId) ?? null);

/** Ce qui ne va pas dans un bloc (vide : conforme aux règles). Un bloc sans titulaire est « à pourvoir », pas une erreur. */
export function problemesBloc(ctx: Contexte, bloc: Bloc, blocs: Bloc[]): string[] {
  const c = candidatsBloc(ctx, bloc, blocs);
  const nom = (id: string) => ctx.agents.find((a) => a.id === id)?.initiales ?? 'Cet agent';
  const dans = (liste: Agent[], id: string) => liste.some((a) => a.id === id);
  const p: string[] = [];
  if (bloc.titulaireId && !dans(c.titulaires, bloc.titulaireId)) {
    p.push(`${nom(bloc.titulaireId)} ne peut pas être titulaire de ce bloc (aptitude, indisponibilité ou bloc voisin).`);
  }
  const renforts = renfortsDuBloc(bloc);
  if (renforts.some(Boolean)) {
    const titulaire = ctx.agents.find((a) => a.id === bloc.titulaireId) ?? null;
    if (!besoinRenfort(titulaire)) p.push('Pas de renfort : le titulaire est de Valence.');
    else {
      const refuses = new Set(renforts.filter((id, i): id is string => !!id && !dans(c.renfortsJours[i] ?? [], id)));
      for (const id of refuses) p.push(`${nom(id)} ne peut pas assurer la perm de jour à Valence sur ce bloc.`);
    }
  }
  if (bloc.nuitId) {
    if (!dans(c.nuits, bloc.nuitId)) p.push(`${nom(bloc.nuitId)} ne peut pas assurer les nuits de ce bloc.`);
  }
  if (bloc.nuitsAuRenfort && bloc.titulaireId && !auRenfort(bloc, ctx).length) {
    p.push('Les nuits ne peuvent pas aller au renfort : le titulaire est de Valence, il n’y a pas de renfort.');
  }
  return p;
}
