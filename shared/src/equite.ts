import { ajouterJours, estFerie, jourSemaine } from './dates';
import { estDisponible, niveauAu } from './eligibilite';
import { VILLE_PRINCIPALE, type Contexte, type Creneau, type ISODate } from './types';

export interface Compteurs {
  nuits: number;
  /** Nuits du vendredi, samedi, dimanche ou d'un jour férié. */
  nuitsWeekendFerie: number;
  /** Journées (8h – 18h) tenues comme titulaire : sa ville en semaine, les 3 villes le week-end. */
  jours: number;
  /** Journées de perm de jour à Valence (renfort). */
  renforts: number;
}

const vide = (): Compteurs => ({ nuits: 0, nuitsWeekendFerie: 0, jours: 0, renforts: 0 });

/** Compte les créneaux de chaque personne, administrateur compris. */
export function compter(creneaux: Creneau[]): Map<string, Compteurs> {
  const res = new Map<string, Compteurs>();
  for (const c of creneaux) {
    if (!c.agentId) continue;
    const cpt = res.get(c.agentId) ?? vide();
    if (c.moment === 'nuit') {
      cpt.nuits++;
      if (jourSemaine(c.date) >= 5 || estFerie(c.date)) cpt.nuitsWeekendFerie++;
    }
    else if (c.role === 'renfort') cpt.renforts++;
    else cpt.jours++;
    res.set(c.agentId, cpt);
  }
  return res;
}

/**
 * Répartit des nuits entre les agents de la rotation, au prorata des jours où chacun est
 * disponible et apte de nuit. Un arrêt ou une restriction réduit donc l'attendu.
 */
export function nuitsAttendues(ctx: Contexte, nuitsARepartir: number, debut: ISODate, fin: ISODate): Map<string, number> {
  const poids = new Map<string, number>();
  for (const a of ctx.agents.filter((x) => x.rotation)) {
    let jours = 0;
    for (let d = debut; d <= fin; d = ajouterJours(d, 1)) {
      if (estDisponible(ctx, a.id, d) && niveauAu(ctx, a.id, d) === 'jour_nuit') jours++;
    }
    poids.set(a.id, jours);
  }
  const total = [...poids.values()].reduce((s, x) => s + x, 0);
  return new Map([...poids].map(([id, p]) => [id, total ? (nuitsARepartir * p) / total : 0]));
}

/** Répartit `total` entre des agents au prorata de leurs jours « aptes » sur la période. */
function repartir(ids: string[], total: number, debut: ISODate, fin: ISODate, apte: (id: string, date: ISODate) => boolean) {
  const poids = new Map<string, number>();
  for (const id of ids) {
    let jours = 0;
    for (let d = debut; d <= fin; d = ajouterJours(d, 1)) if (apte(id, d)) jours++;
    poids.set(id, jours);
  }
  const somme = [...poids.values()].reduce((s, x) => s + x, 0);
  return new Map([...poids].map(([id, p]) => [id, somme ? (total * p) / somme : 0]));
}

export interface LigneEquite {
  agentId: string;
  /** Créneaux assurés sur la période (échanges et modifications compris). */
  fait: Compteurs;
  /** Compteurs de départ repris du tableur (avant la période). */
  reprise: Compteurs;
  /** Part attendue sur la période ; null pour l'administrateur (hors rotation) ou hors Valence pour les renforts. */
  attendu: { nuits: number; nuitsWeekendFerie: number; jours: number; renforts: number | null } | null;
  /**
   * Écart à l'attendu, reprise comprise (positif : plus que sa part ; négatif : en retrait).
   * La reprise compte par rapport à la moyenne des agents qui en ont une.
   */
  ecart: { nuits: number; nuitsWeekendFerie: number; jours: number; renforts: number | null } | null;
}

/**
 * Bilan d'équité sur une période. L'attendu de chaque agent est proratisé à ses jours
 * disponibles et aptes de nuit (de jour pour les renforts, agents de Valence seulement) :
 * un arrêt réduit l'attendu sans pénaliser l'agent. Les nuits prises par l'administrateur
 * comptent pour lui et réduisent d'autant la part des agents.
 */
export function bilanEquite(
  ctx: Contexte, creneaux: Creneau[], debut: ISODate, fin: ISODate, reprises: Map<string, Compteurs> = new Map(),
): LigneEquite[] {
  const fait = compter(creneaux.filter((c) => c.date >= debut && c.date <= fin));
  const rotation = ctx.agents.filter((a) => a.rotation);
  const valence = rotation.filter((a) => a.ville === VILLE_PRINCIPALE);
  const ids = rotation.map((a) => a.id);
  const somme = (liste: string[], cle: keyof Compteurs, m: Map<string, Compteurs>) => liste.reduce((s, id) => s + (m.get(id)?.[cle] ?? 0), 0);
  // La reprise ne compte que pour les agents qui en ont une (un nouvel arrivant n'a pas de retard à rattraper).
  const repris = (liste: string[]) => liste.filter((id) => reprises.has(id));
  // Nuits : seuls les agents aptes de nuit au début du bilan comptent. Un agent de jour seulement
  // (ou sans astreinte) n'a pas de retard de nuits à rattraper, et ne baisse pas la moyenne.
  const nuitApte = (id: string) => niveauAu(ctx, id, debut) === 'jour_nuit';
  const ecartReprise = (id: string, liste: string[], cle: keyof Compteurs) => {
    const deNuit = cle === 'nuits' || cle === 'nuitsWeekendFerie';
    if (deNuit && !nuitApte(id)) return 0;
    const l = repris(deNuit ? liste.filter(nuitApte) : liste);
    return reprises.has(id) && l.length ? reprises.get(id)![cle] - somme(l, cle, reprises) / l.length : 0;
  };

  const aptesNuit = (id: string, d: ISODate) => estDisponible(ctx, id, d) && niveauAu(ctx, id, d) === 'jour_nuit';
  const attNuits = repartir(ids, somme(ids, 'nuits', fait), debut, fin, aptesNuit);
  const attWe = repartir(ids, somme(ids, 'nuitsWeekendFerie', fait), debut, fin, aptesNuit);
  // Journées de titulaire : partagées entre les jours où chacun pouvait travailler de jour.
  const attJours = repartir(ids, somme(ids, 'jours', fait), debut, fin, (id, d) => estDisponible(ctx, id, d));
  const idsValence = valence.map((a) => a.id);
  const attRenforts = repartir(idsValence, somme(idsValence, 'renforts', fait), debut, fin, (id, d) => estDisponible(ctx, id, d));

  return ctx.agents.map((a) => {
    const f = fait.get(a.id) ?? vide();
    const r = reprises.get(a.id) ?? vide();
    if (!a.rotation) return { agentId: a.id, fait: f, reprise: r, attendu: null, ecart: null };
    const deValence = a.ville === VILLE_PRINCIPALE;
    const attendu = {
      nuits: attNuits.get(a.id)!,
      nuitsWeekendFerie: attWe.get(a.id)!,
      jours: attJours.get(a.id)!,
      renforts: deValence ? attRenforts.get(a.id)! : null,
    };
    return {
      agentId: a.id, fait: f, reprise: r, attendu,
      ecart: {
        nuits: f.nuits - attendu.nuits + ecartReprise(a.id, ids, 'nuits'),
        nuitsWeekendFerie: f.nuitsWeekendFerie - attendu.nuitsWeekendFerie + ecartReprise(a.id, ids, 'nuitsWeekendFerie'),
        jours: f.jours - attendu.jours + ecartReprise(a.id, ids, 'jours'),
        renforts: deValence ? f.renforts - attendu.renforts! + ecartReprise(a.id, idsValence, 'renforts') : null,
      },
    };
  });
}

/**
 * Écarts d'un bilan, en unités de la génération : nuits de semaine en blocs semaine (4 nuits),
 * nuits de week-end ou férié en blocs week-end (3 nuits), renforts en jours.
 */
export function historiquePourGeneration(lignes: LigneEquite[]): Record<string, { semaine: number; weekend: number; renforts: number }> {
  return Object.fromEntries(lignes.filter((l) => l.ecart).map((l) => [l.agentId, {
    semaine: (l.ecart!.nuits - l.ecart!.nuitsWeekendFerie) / 4,
    weekend: l.ecart!.nuitsWeekendFerie / 3,
    renforts: l.ecart!.renforts ?? 0,
  }]));
}
