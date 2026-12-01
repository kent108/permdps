import { ajouterJours, jourSemaine } from './dates';
import { creneauxDuBloc, joursDuBloc, joursOuvresDuBloc } from './creneaux';
import { agentsDuBloc, exclusParAlternance, peutAssurer, peutEtreTitulaire } from './eligibilite';
import { VILLE_PRINCIPALE, type Agent, type Bloc, type Contexte, type ISODate, type TypeBloc } from './types';

/**
 * Avance (positif) ou retard (négatif) d'un agent avant la période, par rapport à sa part :
 * en blocs semaine, en blocs week-end, et en jours de renfort à Valence.
 */
export interface EcartHistorique {
  semaine: number;
  weekend: number;
  renforts: number;
}

export interface OptionsGeneration {
  /** Un lundi. */
  debut: ISODate;
  semaines: number;
  /**
   * Personne qui prend les nuits d'un week-end tenu par un agent apte de jour seulement.
   * Absent : un agent sans aptitude de nuit n'est jamais titulaire.
   */
  nuitsDelegueesA?: string;
  /** Écarts de chaque agent avant la période (reprise et plannings publiés) : ils sont rattrapés. */
  historique?: Record<string, EcartHistorique>;
  /** Le bloc juste avant la période (week-end précédent), pour ne pas enchaîner dessus. */
  precedent?: Bloc | null;
  /** Début du dernier bloc de chaque agent avant la période, pour espacer ses blocs. */
  derniers?: Record<string, ISODate>;
  /**
   * Chacun tient au moins un bloc semaine et un bloc week-end dans la période, s'il y est apte.
   * Le rattrapage de l'historique ne joue alors que sur les blocs restants.
   */
  minimumParType?: boolean;
}

/** Délai souhaité entre deux blocs d'un même agent (titulaire ou nuits ; une journée de renfort ne compte pas). */
export const DELAI_ENTRE_BLOCS_JOURS = 21;

/** Blocs d'avance avec lesquels on commence à servir ceux qui n'ont pas encore eu de bloc d'un type. */
const MARGE_MINIMUM = 3;

/**
 * Génère les blocs d'une période, un par un.
 *
 * Chaque bloc « dû » est partagé entre les agents qui pourraient le tenir (aptitude et
 * disponibilité) : chacun accumule ainsi sa part, proratisée. Le titulaire est celui qui a
 * le plus de retard sur sa part pour ce type de bloc, historique compris : un retard se
 * rattrape, une avance met au repos. Semaine et week-end sont équilibrés séparément ; les
 * renforts à Valence de même, en jours. Règles respectées : aptitudes, indisponibilités,
 * alternances, et jamais deux blocs de suite (non-enchaînement).
 *
 * Répartition dans le temps, tant qu'un autre agent peut prendre le bloc :
 * - le retard ou l'avance de l'historique est rattrapé petit à petit, une part par semaine,
 *   et non dès le début de la période ;
 * - un agent n'a pas deux blocs (titulaire ou nuits) à moins de 3 semaines d'intervalle ;
 * - avec `minimumParType`, chacun tient au moins une semaine et un week-end dans la période,
 *   s'il y est apte ;
 * - une ville autre que Valence ne tient pas deux blocs de suite, ni deux blocs du même
 *   type d'affilée (deux semaines ou deux week-ends consécutifs).
 *
 * Un agent apte de jour seulement peut être titulaire. S'il n'est pas de Valence, la nuit de
 * chaque jour ouvré va au renfort à Valence de ce jour (jour puis nuit, une personne par jour) ;
 * le week-end, les nuits du samedi et du dimanche vont à la personne désignée
 * (`nuitsDelegueesA`). S'il est de Valence (pas de renfort) : le week-end, toutes ses nuits vont
 * à la personne désignée ; en semaine, à l'agent apte de nuit le plus en retard sur les blocs
 * semaine, qui les compte comme un bloc semaine.
 */
export function genererBrouillon(ctx: Contexte, opts: OptionsGeneration): Bloc[] {
  if (jourSemaine(opts.debut) !== 1) throw new Error('La période doit commencer un lundi.');
  const rotation = ctx.agents.filter((a) => a.rotation);
  const hist = (id: string) => opts.historique?.[id] ?? { semaine: 0, weekend: 0, renforts: 0 };
  const villeDe = (id: string | null | undefined) => ctx.agents.find((a) => a.id === id)?.ville ?? null;

  // Retard (négatif) ou avance (positif) courant ; l'historique y entre une part par semaine.
  const ecart = {
    semaine: new Map(rotation.map((a) => [a.id, 0])),
    weekend: new Map(rotation.map((a) => [a.id, 0])),
    renforts: new Map(rotation.map((a) => [a.id, 0])),
  };
  // Début du dernier bloc de chacun, pour espacer.
  const dernier = new Map<string, ISODate>(Object.entries(opts.derniers ?? {}));
  if (opts.precedent) for (const id of agentsDuBloc(opts.precedent)) dernier.set(id, opts.precedent.debut);
  const nbBlocs = new Map<string, number>();
  // Qui a déjà tenu un renfort cette semaine (lundi → vendredi).
  const renfortsSemaine = new Set<string>();
  // Blocs de chaque type tenus dans la période (nuits de semaine d'un autre comprises).
  const faits = { semaine: new Map<string, number>(), weekend: new Map<string, number>() };
  const ajouter = (m: Map<string, number>, id: string, n: number) => m.set(id, (m.get(id) ?? 0) + n);
  /** Partage `quantite` à parts égales entre `aptes`, qui le doivent tous un peu. */
  const partager = (m: Map<string, number>, aptes: Agent[], quantite: number) => {
    for (const a of aptes) ajouter(m, a.id, -quantite / aptes.length);
  };

  const blocs: Bloc[] = [];
  for (let s = 0; s < opts.semaines; s++) {
    for (const a of rotation) {
      const h = hist(a.id);
      ajouter(ecart.semaine, a.id, h.semaine / opts.semaines);
      ajouter(ecart.weekend, a.id, h.weekend / opts.semaines);
      ajouter(ecart.renforts, a.id, h.renforts / opts.semaines);
    }
    for (const type of ['semaine', 'weekend'] as TypeBloc[]) {
      const debut = ajouterJours(opts.debut, s * 7 + (type === 'semaine' ? 0 : 4));
      const dejaFaits = opts.precedent ? [opts.precedent, ...blocs] : blocs;
      const avant = dejaFaits.at(-1) ?? null;
      const avantMemeType = dejaFaits.filter((b) => b.type === type).at(-1) ?? null;
      const occupes = avant ? agentsDuBloc(avant) : new Set<string>();
      // Celui qui sort de nuit le matin où le bloc commence : ni titulaire, ni renfort ce jour-là.
      const sortDeNuit = avant ? creneauxDuBloc(avant, ctx.agents).filter((c) => c.moment === 'nuit').at(-1)?.agentId ?? null : null;
      const libre = (a: Agent) => !occupes.has(a.id) && a.id !== sortDeNuit && !exclusParAlternance(ctx, a.id, { type, debut });
      const tropTot = (a: Agent) => {
        const d = dernier.get(a.id);
        return Number(!!d && debut < ajouterJours(d, DELAI_ENTRE_BLOCS_JOURS));
      };

      // Qui peut prendre toutes les nuits du bloc à la place d'un titulaire apte de jour seulement.
      const designe = type === 'weekend' ? opts.nuitsDelegueesA ?? null : null;
      const veilleurs = (titulaire: Agent): Agent[] => {
        if (type === 'weekend') {
          const d = designe && titulaire.id !== designe && !occupes.has(designe) && !exclusParAlternance(ctx, designe, { type, debut })
            ? ctx.agents.find((a) => a.id === designe) : undefined;
          return d ? [d] : [];
        }
        return rotation
          .filter((a) => a.id !== titulaire.id && libre(a)
            && joursDuBloc({ type, debut }).every((date) => peutAssurer(ctx, a, { date, moment: 'nuit', couverture: 'toutes' })))
          .sort((x, y) => tropTot(x) - tropTot(y) || ecart.semaine.get(x.id)! - ecart.semaine.get(y.id)!
            || (nbBlocs.get(x.id) ?? 0) - (nbBlocs.get(y.id) ?? 0) || x.id.localeCompare(y.id));
      };

      // Qui pourrait tenir ce bloc (aptitude, disponibilité) : ils se partagent la part due.
      const deJour = (a: Agent) => !peutEtreTitulaire(ctx, a, { type, debut })
        && peutEtreTitulaire(ctx, a, { type, debut, nuitId: 'autre' }) && (type === 'semaine' || !!designe);
      // Titulaire de jour seulement et hors Valence : chaque nuit va au renfort du jour (le vendredi
      // pour un week-end, la personne désignée gardant samedi et dimanche). De Valence, il n'a pas
      // de renfort : quelqu'un prend toutes ses nuits.
      const nuitsAuRenfort = (a: Agent) => deJour(a) && a.ville !== VILLE_PRINCIPALE;
      const aptes = rotation.filter((a) => peutEtreTitulaire(ctx, a, { type, debut }) || deJour(a));
      partager(ecart[type], aptes, 1);

      // Parmi eux, ceux qu'on peut placer : ni sur le bloc précédent, ni écartés par une alternance,
      // et quelqu'un pour les nuits s'ils ne sont aptes que de jour.
      const possibles = aptes.filter((a) => libre(a)
        && (!deJour(a) || (type === 'semaine' && nuitsAuRenfort(a)) || veilleurs(a).length > 0));
      // Une même ville (hors Valence) ne se succède pas, tant qu'on peut faire autrement.
      const memeVille = (a: Agent) => a.ville !== VILLE_PRINCIPALE
        && (villeDe(avant?.titulaireId) === a.ville || villeDe(avantMemeType?.titulaireId) === a.ville);
      // Minimum par type : celui qui n'a pas encore eu de bloc de ce type passe devant quand il
      // lui reste à peine assez d'occasions (blocs où il est apte et pas écarté par une alternance),
      // vu le nombre d'agents dans le même cas.
      const sansBloc = aptes.filter((a) => !faits[type].get(a.id));
      const occasions = (a: Agent) => {
        let n = 0;
        for (let k = s; k < opts.semaines; k++) {
          const b = { type, debut: ajouterJours(debut, (k - s) * 7) };
          const apte = peutEtreTitulaire(ctx, a, b) || ((type === 'semaine' || !!designe) && peutEtreTitulaire(ctx, a, { ...b, nuitId: 'autre' }));
          if (apte && !exclusParAlternance(ctx, a.id, b)) n++;
        }
        return n;
      };
      // Avec un peu d'avance on garde l'espacement ; au dernier moment, le minimum l'emporte.
      const servi = (marge: number) => (a: Agent) =>
        Number(!opts.minimumParType || !!faits[type].get(a.id) || sansBloc.length < occasions(a) - marge);
      const [auPlusTard, bientot] = [servi(1), servi(MARGE_MINIMUM)];
      const choix = possibles.sort((x, y) =>
        auPlusTard(x) - auPlusTard(y)
        || tropTot(x) - tropTot(y)
        || bientot(x) - bientot(y)
        || Number(memeVille(x)) - Number(memeVille(y))
        || ecart[type].get(x.id)! - ecart[type].get(y.id)!
        || (nbBlocs.get(x.id) ?? 0) - (nbBlocs.get(y.id) ?? 0)
        || x.id.localeCompare(y.id))[0] ?? null;
      const auRenfort = !!choix && nuitsAuRenfort(choix);
      const nuitId = choix && deJour(choix) && !(auRenfort && type === 'semaine') ? veilleurs(choix)[0]!.id : null;

      // Renfort à Valence : une personne par jour ouvré (lundi → jeudi, ou le vendredi), différente
      // chaque jour de la semaine tant que c'est possible. Une journée de renfort ne bloque rien :
      // ni le bloc voisin, ni l'espacement. Seul celui qui sort de nuit le matin même est écarté.
      // Si la nuit va au renfort, il doit être apte de nuit ; elle compte pour lui (un quart de bloc
      // semaine, un tiers de bloc week-end).
      let renfortIds: (string | null)[] | null = null;
      if (choix && choix.ville !== VILLE_PRINCIPALE) {
        if (type === 'semaine') renfortsSemaine.clear();
        let veille = sortDeNuit;
        renfortIds = joursOuvresDuBloc({ type, debut }).map((date) => {
          const aptesJour = rotation.filter((a) => a.ville === VILLE_PRINCIPALE
            && peutAssurer(ctx, a, { date, moment: 'jour', couverture: VILLE_PRINCIPALE })
            && (!auRenfort || peutAssurer(ctx, a, { date, moment: 'nuit', couverture: 'toutes' })));
          partager(ecart.renforts, aptesJour, 1);
          const id = aptesJour
            .filter((a) => a.id !== choix.id && a.id !== nuitId && a.id !== veille
              && !exclusParAlternance(ctx, a.id, { type, debut }))
            .sort((x, y) => Number(renfortsSemaine.has(x.id)) - Number(renfortsSemaine.has(y.id))
              || (auRenfort ? ecart[type].get(x.id)! - ecart[type].get(y.id)! : 0)
              || ecart.renforts.get(x.id)! - ecart.renforts.get(y.id)! || x.id.localeCompare(y.id))[0]?.id ?? null;
          if (id) {
            ajouter(ecart.renforts, id, 1);
            renfortsSemaine.add(id);
            if (auRenfort) ajouter(ecart[type], id, type === 'semaine' ? 1 / 4 : 1 / 3);
          }
          // Le lendemain, celui qui a fait la nuit n'est pas de renfort.
          veille = auRenfort ? id : null;
          return id;
        });
      } else if (type === 'semaine') renfortsSemaine.clear();

      if (choix) {
        ajouter(ecart[type], choix.id, 1);
        ajouter(nbBlocs, choix.id, 1);
        ajouter(faits[type], choix.id, 1);
      }
      // Les nuits de semaine d'un autre comptent pour lui comme un bloc semaine.
      if (nuitId && type === 'semaine' && ecart.semaine.has(nuitId)) {
        ajouter(ecart.semaine, nuitId, 1);
        ajouter(nbBlocs, nuitId, 1);
        ajouter(faits.semaine, nuitId, 1);
      }
      const bloc: Bloc = {
        id: `${debut}-${type}`, type, debut, titulaireId: choix?.id ?? null, renfortId: null, renfortIds, nuitId,
        ...(auRenfort && { nuitsAuRenfort: true }),
      };
      for (const id of agentsDuBloc(bloc)) dernier.set(id, debut);
      blocs.push(bloc);
    }
  }
  return blocs;
}
