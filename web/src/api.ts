export interface Moi {
  id: number;
  identifiant: string;
  initiales: string;
  ville: string;
  couleur: string;
  role: 'agent' | 'admin';
  /** Prend des astreintes (un admin peut aussi en prendre). */
  rotation: boolean;
  doitChangerMotDePasse: boolean;
}

/** Erreur renvoyée par l'API, avec son message en français et le détail éventuel. */
export class ErreurApi extends Error {
  constructor(public statut: number, message: string, public problemes: string[] = []) {
    super(message);
  }
}

async function appeler<T>(methode: string, url: string, corps?: unknown): Promise<T> {
  const r = await fetch(url, {
    method: methode,
    credentials: 'same-origin',
    headers: corps === undefined ? {} : { 'content-type': 'application/json' },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  const donnees = await r.json().catch(() => ({}));
  // Session expirée pendant l'utilisation : l'application revient à l'écran de connexion.
  if (r.status === 401 && url !== '/api/connexion' && url !== '/api/moi') {
    window.dispatchEvent(new CustomEvent('session-expiree'));
  }
  if (!r.ok) {
    throw new ErreurApi(r.status, donnees.erreur ?? 'Le serveur ne répond pas. Réessayez dans un instant.', donnees.problemes);
  }
  return donnees as T;
}

/** Une ligne du journal des actions. */
export interface LigneJournal {
  id: number;
  date: string;
  agentId: string | null;
  action: string;
  /** Code de réponse : moins de 400 = réussi. */
  statut: number;
  /** « agent:12 », « periode:3 »… */
  cible: string | null;
  detail: string | null;
  ip: string;
}

export interface AgentVue extends Moi {
  actif: boolean;
}

export interface Periode {
  id: number;
  agentId: number;
  debut: string;
  fin: string | null;
}

/** jours : journées de titulaire ; renforts : journées de perm à Valence. */
export interface CompteursVue { nuits: number; nuitsWeekendFerie: number; jours: number; renforts: number }

export interface LigneEquiteVue {
  agentId: string;
  fait: CompteursVue;
  reprise: CompteursVue;
  /** null : administrateur, hors rotation. renforts null : agent hors Valence. */
  attendu: { nuits: number; nuitsWeekendFerie: number; jours: number; renforts: number | null } | null;
  ecart: { nuits: number; nuitsWeekendFerie: number; jours: number; renforts: number | null } | null;
}

export interface BilanEquite {
  debut: string | null;
  fin: string | null;
  repriseAu: string | null;
  lignes: LigneEquiteVue[];
}

/** Pas d'astreinte à la génération sur les blocs des semaines paires ou impaires. */
export interface AlternanceVue extends Periode {
  parite: 'paire' | 'impaire';
  blocs: 'semaine' | 'weekend' | 'tous';
}

/** « conges » : figure sur le PDF mensuel ; « indispo » : seulement pour les règles. */
export interface IndispoVue extends Periode {
  type: 'indispo' | 'conges';
  /** 'demandee' : congés au-delà du quota, en attente ; seules les 'acceptee' comptent. */
  statut: 'acceptee' | 'demandee' | 'refusee';
}

/** Une absence vue par l'agent lui-même. */
export interface MonAbsence {
  id: number;
  type: 'indispo' | 'conges';
  debut: string;
  fin: string | null;
  statut: IndispoVue['statut'];
}

export interface CongeDemande {
  id: number;
  agentId: string;
  type: 'indispo' | 'conges';
  debut: string;
  fin: string | null;
  /** Les jours où le quota de la ville est dépassé, et qui est déjà en congés. */
  depassements: { date: string; quota: number; deja: string[] }[];
}

export interface BrouillonARevoir {
  periodeId: number;
  debut: string;
  fin: string;
  absences: { agentId: string; type: 'indispo' | 'conges'; debut: string; fin: string | null }[];
}

export interface AptitudeVue extends Periode {
  /** « jour » : pas de nuit ; « aucune » : ni jour ni nuit. */
  niveau: 'jour' | 'aucune';
}

export interface NouvelAgent {
  identifiant: string;
  initiales: string;
  ville: string;
  couleur: string;
  role: 'agent' | 'admin';
  /** Absent : vrai pour un agent, faux pour un admin. */
  rotation?: boolean;
}

export interface PeriodeVue {
  id: number;
  debut: string;
  fin: string;
  statut: 'brouillon' | 'publiee';
  publieLe: string | null;
}

export interface PeriodeResume extends PeriodeVue {
  creneauxAPourvoir: number;
}

/** Bloc au format du moteur de règles : identifiants d'agents en texte. */
export interface BlocVue {
  id: string;
  periodeId: number;
  type: 'semaine' | 'weekend';
  debut: string;
  titulaireId: string | null;
  renfortId: string | null;
  /** Renfort à Valence jour par jour ; absent ou null : `renfortId` pour tous les jours. */
  renfortIds?: (string | null)[] | null;
  nuitId: string | null;
  /** La nuit de chaque jour ouvré est assurée par le renfort du jour. */
  nuitsAuRenfort?: boolean;
}

/** Créneau dont la personne a changé (échange validé, modification de l'admin). */
export interface AffectationVue {
  blocId: string;
  date: string;
  moment: 'jour' | 'nuit';
  role: 'titulaire' | 'renfort' | 'nuit_deleguee';
  agentId: string | null;
}

export interface DetailPeriode {
  periode: PeriodeVue;
  blocs: BlocVue[];
  affectations: AffectationVue[];
  /** Blocs des périodes voisines, juste avant et juste après (non-enchaînement). */
  voisins: BlocVue[];
}

/** Ce qu'un agent voit : le planning publié et l'annuaire (initiales, ville, couleur). */
export interface PlanningPublie {
  periodes: { debut: string; fin: string }[];
  blocs: Omit<BlocVue, 'periodeId'>[];
  affectations: AffectationVue[];
  agents: { id: string; initiales: string; ville: string; couleur: string; role: 'agent' | 'admin'; rotation: boolean }[];
}

export type TypeEchange = 'jour' | 'nuit' | 'bloc';
export type StatutEchange = 'attente_agent' | 'attente_admin' | 'valide' | 'refuse_agent' | 'refuse_admin' | 'annule';

export interface CreneauEchange {
  date: string;
  moment: 'jour' | 'nuit';
  role: 'titulaire' | 'renfort' | 'nuit_deleguee';
  couverture: string;
}

export interface EchangeVue {
  id: number;
  type: TypeEchange;
  blocId: string;
  date: string | null;
  deId: string;
  versId: string;
  statut: StatutEchange;
  creneaux: CreneauEchange[];
  creeLe: string;
  majLe: string;
}

export interface DemandeEchange {
  type: TypeEchange;
  blocId: string;
  date?: string;
}

export const api = {
  candidatsEchange: (d: DemandeEchange) =>
    appeler<string[]>('GET', `/api/echanges/candidats?${new URLSearchParams({ type: d.type, blocId: d.blocId, ...(d.date && { date: d.date }) })}`),
  proposerEchange: (d: DemandeEchange & { versId: string }) => appeler<EchangeVue>('POST', '/api/echanges', d),
  echanges: () => appeler<EchangeVue[]>('GET', '/api/echanges'),
  annulerEchange: (id: number) => appeler<EchangeVue>('POST', `/api/echanges/${id}/annuler`),
  accepterEchange: (id: number) => appeler<EchangeVue>('POST', `/api/echanges/${id}/accepter`),
  refuserEchange: (id: number) => appeler<EchangeVue>('POST', `/api/echanges/${id}/refuser`),
  aTraiter: () => appeler<{
    echanges: EchangeVue[]; aPourvoir: (CreneauEchange & { blocId: string })[];
    congesDemandes: CongeDemande[]; brouillonsARevoir: BrouillonARevoir[];
  }>('GET', '/api/a-traiter'),
  accepterAbsence: (id: number) => appeler<MonAbsence>('POST', `/api/indisponibilites/${id}/accepter`),
  refuserAbsence: (id: number) => appeler<MonAbsence>('POST', `/api/indisponibilites/${id}/refuser`),
  quotas: () => appeler<Record<string, number>>('GET', '/api/quotas'),
  enregistrerQuotas: (q: Record<string, number | null>) => appeler<Record<string, number>>('PUT', '/api/quotas', q),
  mesAbsences: () => appeler<MonAbsence[]>('GET', '/api/mes-absences'),
  ajouterMonAbsence: (a: { type: MonAbsence['type']; debut: string; fin: string }) =>
    appeler<MonAbsence & { quotaAtteint: string[] }>('POST', '/api/mes-absences', a),
  retirerMonAbsence: (id: number) => appeler<{ ok: true }>('DELETE', `/api/mes-absences/${id}`),
  validerEchange: (id: number) => appeler<EchangeVue>('POST', `/api/echanges/${id}/valider`),
  rejeterEchange: (id: number) => appeler<EchangeVue>('POST', `/api/echanges/${id}/rejeter`),

  planning: () => appeler<PlanningPublie>('GET', '/api/planning'),
  equite: (f: { debut: string; fin: string; brouillons: boolean }) => {
    const q = new URLSearchParams({ ...(f.debut && { debut: f.debut }), ...(f.fin && { fin: f.fin }), ...(f.brouillons && { brouillons: '1' }) });
    return appeler<BilanEquite>('GET', `/api/equite?${q}`);
  },
  reprises: () => appeler<{ au: string | null; lignes: (CompteursVue & { agentId: string })[] }>('GET', '/api/reprises'),
  enregistrerReprises: (r: { au: string; lignes: (CompteursVue & { agentId: string })[] }) => appeler<{ ok: true }>('PUT', '/api/reprises', r),
  periodes: () => appeler<PeriodeResume[]>('GET', '/api/periodes'),
  periode: (id: number) => appeler<DetailPeriode>('GET', `/api/periodes/${id}`),
  genererPeriode: (p: { debut: string; semaines: number; nuitsDelegueesA: string | null; minimum: boolean }) =>
    appeler<DetailPeriode>('POST', '/api/periodes', p),
  modifierBloc: (id: string, b: { titulaireId: string | null; renfortIds: (string | null)[] | null; nuitId: string | null; nuitsAuRenfort: boolean }) =>
    appeler<BlocVue>('PATCH', `/api/blocs/${id}`, b),
  /** agentId null : à pourvoir. La personne prévue par le bloc efface la modification. */
  modifierCreneau: (c: Omit<AffectationVue, 'agentId'> & { agentId: string | null }) =>
    appeler<DetailPeriode>('PUT', '/api/creneaux', c),
  publierPeriode: (id: number) => appeler<DetailPeriode>('POST', `/api/periodes/${id}/publier`),
  /** `confirmation` : « SUPPRIMER », exigé pour un planning publié. */
  supprimerPeriode: (id: number, confirmation?: string) =>
    appeler<{ ok: true }>('DELETE', `/api/periodes/${id}${confirmation ? `?confirmation=${encodeURIComponent(confirmation)}` : ''}`),
  regenererPeriode: (id: number, nuitsDelegueesA: string | null, minimum: boolean) =>
    appeler<DetailPeriode>('POST', `/api/periodes/${id}/regenerer`, { nuitsDelegueesA, minimum }),

  agents: () => appeler<AgentVue[]>('GET', '/api/agents'),
  journal: (f: { agent: string; echecs: boolean; avant?: number }) => {
    const q = new URLSearchParams({ ...(f.agent && { agent: f.agent }), ...(f.echecs && { echecs: '1' }), ...(f.avant && { avant: String(f.avant) }) });
    return appeler<{ lignes: LigneJournal[]; suite: boolean; conservationJours: number }>('GET', `/api/journal?${q}`);
  },
  creerAgent: (a: NouvelAgent) => appeler<{ agent: AgentVue; motDePasseProvisoire: string }>('POST', '/api/agents', a),
  modifierAgent: (id: number, a: Partial<NouvelAgent> & { actif?: boolean }) => appeler<AgentVue>('PATCH', `/api/agents/${id}`, a),
  reinitialiser: (id: number) => appeler<{ motDePasseProvisoire: string }>('POST', `/api/agents/${id}/reinitialiser`),
  disponibilites: () => appeler<{ aptitudes: AptitudeVue[]; indisponibilites: IndispoVue[]; alternances: AlternanceVue[] }>('GET', '/api/disponibilites'),
  ajouterAlternance: (agentId: number, p: Omit<AlternanceVue, 'id' | 'agentId'>) =>
    appeler<AlternanceVue>('POST', `/api/agents/${agentId}/alternances`, p),
  supprimerAlternance: (id: number) => appeler<{ ok: true }>('DELETE', `/api/alternances/${id}`),
  ajouterAptitude: (agentId: number, p: { niveau: string; debut: string; fin: string | null }) =>
    appeler<AptitudeVue>('POST', `/api/agents/${agentId}/aptitudes`, p),
  supprimerAptitude: (id: number) => appeler<{ ok: true }>('DELETE', `/api/aptitudes/${id}`),
  ajouterIndisponibilite: (agentId: number, p: { debut: string; fin: string | null; type: IndispoVue['type'] }) =>
    appeler<IndispoVue>('POST', `/api/agents/${agentId}/indisponibilites`, p),
  supprimerIndisponibilite: (id: number) => appeler<{ ok: true }>('DELETE', `/api/indisponibilites/${id}`),

  moi: () => appeler<Moi>('GET', '/api/moi'),
  connexion: (identifiant: string, motDePasse: string) => appeler<Moi>('POST', '/api/connexion', { identifiant, motDePasse }),
  deconnexion: () => appeler<{ ok: true }>('POST', '/api/deconnexion'),
  changerMotDePasse: (ancien: string, nouveau: string) => appeler<{ ok: true }>('POST', '/api/mot-de-passe', { ancien, nouveau }),
};
