import { ajouterJours } from './dates';
import { VILLE_PRINCIPALE, type Agent, type Bloc, type Creneau, type ISODate } from './types';

export function joursDuBloc(bloc: Pick<Bloc, 'type' | 'debut'>): ISODate[] {
  const n = bloc.type === 'semaine' ? 4 : 3;
  return Array.from({ length: n }, (_, i) => ajouterJours(bloc.debut, i));
}

/** Les jours ouvrés d'un bloc (8h → 18h, règle de semaine) : lundi → jeudi, ou le vendredi. */
export function joursOuvresDuBloc(bloc: Pick<Bloc, 'type' | 'debut'>): ISODate[] {
  return bloc.type === 'semaine' ? joursDuBloc(bloc) : [bloc.debut];
}

/** La personne de renfort à Valence pour chaque jour ouvré du bloc (null : à pourvoir). */
export function renfortsDuBloc(bloc: Pick<Bloc, 'type' | 'debut' | 'renfortId' | 'renfortIds'>): (string | null)[] {
  return joursOuvresDuBloc(bloc).map((_, i) => (bloc.renfortIds ? bloc.renfortIds[i] ?? null : bloc.renfortId));
}

/**
 * Les dates dont la nuit est assurée par le renfort du jour (`nuitsAuRenfort`). Vide si le
 * titulaire est de Valence : il n'y a alors pas de renfort.
 */
export function nuitsDuRenfort(bloc: Pick<Bloc, 'type' | 'debut' | 'nuitsAuRenfort'>, titulaire: Pick<Agent, 'ville'> | null): ISODate[] {
  return bloc.nuitsAuRenfort && besoinRenfort(titulaire) ? joursOuvresDuBloc(bloc) : [];
}

/**
 * Créneaux d'un bloc à partir de son titulaire :
 * - chaque nuit : le titulaire, pour les trois villes ; s'il n'est apte que de jour, la personne
 *   désignée, ou le renfort du jour (`nuitsAuRenfort`) ;
 * - lundi → vendredi en journée : le titulaire sur sa ville, plus une perm de jour à Valence
 *   s'il n'est pas de Valence ;
 * - samedi et dimanche en journée : le titulaire, pour les trois villes.
 */
export function creneauxDuBloc(bloc: Bloc, agents: Agent[]): Creneau[] {
  const titulaire = agents.find((a) => a.id === bloc.titulaireId) ?? null;
  const villeTitulaire = titulaire?.ville ?? VILLE_PRINCIPALE;
  const base = { blocId: bloc.id };
  const creneaux: Creneau[] = [];
  const renforts = renfortsDuBloc(bloc);
  const auRenfort = nuitsDuRenfort(bloc, titulaire);

  joursDuBloc(bloc).forEach((date, i) => {
    const vendredi = bloc.type === 'weekend' && i === 0;
    const joursOuvres = bloc.type === 'semaine' || vendredi;

    if (joursOuvres) {
      creneaux.push({ ...base, date, moment: 'jour', couverture: villeTitulaire, role: 'titulaire', agentId: bloc.titulaireId });
      if (villeTitulaire !== VILLE_PRINCIPALE) {
        creneaux.push({ ...base, date, moment: 'jour', couverture: VILLE_PRINCIPALE, role: 'renfort', agentId: renforts[i] ?? null });
      }
    } else {
      creneaux.push({ ...base, date, moment: 'jour', couverture: 'toutes', role: 'titulaire', agentId: bloc.titulaireId });
    }

    if (auRenfort.includes(date)) {
      creneaux.push({ ...base, date, moment: 'nuit', couverture: 'toutes', role: 'nuit_deleguee', agentId: renforts[i] ?? null });
      return;
    }
    const nuitDeleguee = !!bloc.nuitId;
    creneaux.push({
      ...base, date, moment: 'nuit', couverture: 'toutes',
      role: nuitDeleguee ? 'nuit_deleguee' : 'titulaire',
      agentId: nuitDeleguee ? bloc.nuitId! : bloc.titulaireId,
    });
  });

  return creneaux;
}

/** Un bloc a besoin d'un renfort dès que son titulaire n'est pas de Valence. */
export function besoinRenfort(titulaire: Pick<Agent, 'ville'> | null): boolean {
  return !!titulaire && titulaire.ville !== VILLE_PRINCIPALE;
}
