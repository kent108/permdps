import type { ISODate } from './types';

function versDate(iso: ISODate): Date {
  const [a, m, j] = iso.split('-').map(Number);
  return new Date(Date.UTC(a!, m! - 1, j!));
}

function versIso(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}

export function ajouterJours(iso: ISODate, n: number): ISODate {
  const d = versDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return versIso(d);
}

/** 1 = lundi … 7 = dimanche. */
export function jourSemaine(iso: ISODate): number {
  const j = versDate(iso).getUTCDay();
  return j === 0 ? 7 : j;
}

/** Numéro de semaine du calendrier (ISO 8601 : la semaine 1 contient le premier jeudi de l'année). */
export function numeroSemaine(iso: ISODate): number {
  const jeudi = versDate(ajouterJours(iso, 4 - jourSemaine(iso)));
  const premierJanvier = Date.UTC(jeudi.getUTCFullYear(), 0, 1);
  return Math.floor((jeudi.getTime() - premierJanvier) / 86_400_000 / 7) + 1;
}

export function estWeekend(iso: ISODate): boolean {
  return jourSemaine(iso) >= 6;
}

export function dansPeriode(iso: ISODate, debut: ISODate, fin?: ISODate): boolean {
  return iso >= debut && (fin === undefined || iso <= fin);
}

/** Dimanche de Pâques (algorithme de Meeus). */
function paques(annee: number): ISODate {
  const a = annee % 19;
  const b = Math.floor(annee / 100);
  const c = annee % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31);
  const jour = ((h + l - 7 * m + 114) % 31) + 1;
  return versIso(new Date(Date.UTC(annee, mois - 1, jour)));
}

/** Jours fériés en France métropolitaine. */
export function joursFeries(annee: number): Set<ISODate> {
  const p = paques(annee);
  const fixes = ['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'];
  return new Set([
    ...fixes.map((md) => `${annee}-${md}`),
    ajouterJours(p, 1), // lundi de Pâques
    ajouterJours(p, 39), // Ascension
    ajouterJours(p, 50), // lundi de Pentecôte
  ]);
}

export function estFerie(iso: ISODate): boolean {
  return joursFeries(Number(iso.slice(0, 4))).has(iso);
}
