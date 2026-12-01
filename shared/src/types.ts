/** Date au format AAAA-MM-JJ. */
export type ISODate = string;

export type Ville = 'Valence' | 'Montélimar' | 'Romans';
export const VILLES: readonly Ville[] = ['Valence', 'Montélimar', 'Romans'];
/** Ville principale : elle a toujours quelqu'un de jour en semaine. */
export const VILLE_PRINCIPALE: Ville = 'Valence';

export interface Agent {
  id: string;
  initiales: string;
  ville: Ville;
  role: 'agent' | 'admin';
  /**
   * Prend des astreintes : placé par la génération, part attendue dans l'équité, proposé
   * pour les échanges. Vrai pour un agent ; faux par défaut pour un admin (hors rotation),
   * sauf un admin qui assure aussi des astreintes.
   */
  rotation: boolean;
}

/** Jour et nuit / jour uniquement / aucune astreinte. Sans période déclarée : jour et nuit. */
export type NiveauAptitude = 'jour_nuit' | 'jour' | 'aucune';

export interface Aptitude {
  agentId: string;
  niveau: NiveauAptitude;
  debut: ISODate;
  /** Incluse. Absente : sans date de fin. */
  fin?: ISODate;
}

/**
 * « conges » : congés posés ; « indispo » : autre indisponibilité (sans motif). Les deux
 * comptent de la même façon pour les règles ; seuls les congés figurent sur le PDF mensuel.
 */
export type TypeIndisponibilite = 'indispo' | 'conges';

export interface Indisponibilite {
  agentId: string;
  debut: ISODate;
  fin?: ISODate;
  type?: TypeIndisponibilite;
}

export type TypeBloc = 'semaine' | 'weekend';

export interface Bloc {
  id: string;
  type: TypeBloc;
  /** Lundi pour un bloc semaine, vendredi pour un bloc week-end. */
  debut: ISODate;
  titulaireId: string | null;
  /** Perm de jour à Valence quand le titulaire n'est pas de Valence : la même personne tous les jours ouvrés du bloc. */
  renfortId: string | null;
  /**
   * Perm de jour à Valence jour par jour (lundi → jeudi pour une semaine, le vendredi pour un
   * week-end). Présent : remplace `renfortId`. Une case null : jour à pourvoir.
   */
  renfortIds?: (string | null)[] | null;
  /** Nuits du bloc confiées à une autre personne (titulaire apte de jour seulement). */
  nuitId?: string | null;
  /**
   * Titulaire apte de jour seulement et hors Valence : la nuit de chaque jour ouvré est assurée
   * par le renfort à Valence de ce jour (jour puis nuit). Le week-end, cela vaut pour le vendredi ;
   * les nuits du samedi et du dimanche restent à `nuitId`.
   */
  nuitsAuRenfort?: boolean;
}

export type Couverture = Ville | 'toutes';

export type RoleCreneau = 'titulaire' | 'renfort' | 'nuit_deleguee';

export interface Creneau {
  blocId: string;
  date: ISODate;
  moment: 'jour' | 'nuit';
  couverture: Couverture;
  role: RoleCreneau;
  /** null : à pourvoir. */
  agentId: string | null;
  /** Vrai quand un échange ou l'admin a changé la personne prévue par le bloc. */
  modifie?: boolean;
}

/** Un créneau dont la personne a changé (échange validé ou modification de l'admin). */
export interface Affectation {
  blocId: string;
  date: ISODate;
  moment: 'jour' | 'nuit';
  role: RoleCreneau;
  agentId: string | null;
}

export type Parite = 'paire' | 'impaire';
export type BlocsAlternance = 'semaine' | 'weekend' | 'tous';

/**
 * Alternance : pas d'astreinte sur les blocs (semaine, week-end ou les deux) des semaines
 * paires ou impaires, selon le numéro de semaine du calendrier. Prise en compte par la
 * génération seulement : les échanges et l'admin restent libres. Jamais de motif.
 */
export interface Alternance {
  agentId: string;
  parite: Parite;
  blocs: BlocsAlternance;
  debut: ISODate;
  fin?: ISODate;
}

/** Tout ce que les règles doivent connaître. */
export interface Contexte {
  agents: Agent[];
  aptitudes: Aptitude[];
  indisponibilites: Indisponibilite[];
  /** Facultatif : seule la génération s'en sert. */
  alternances?: Alternance[];
}
