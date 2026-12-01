/** 2026-11-05 → 05/11/2026 */
export function dateFr(iso: string): string {
  const [a, m, j] = iso.split('-');
  return `${j}/${m}/${a}`;
}

/** « du 02/11/2026 au 15/11/2026 », « le 17/11/2026 », « depuis le 01/09/2026 ». */
export function periodeFr(debut: string, fin: string | null): string {
  if (!fin) return `depuis le ${dateFr(debut)}`;
  if (fin === debut) return `le ${dateFr(debut)}`;
  return `du ${dateFr(debut)} au ${dateFr(fin)}`;
}

/** « Pas de week-end les semaines paires » : jamais de motif. */
export function libelleAlternance(a: { parite: 'paire' | 'impaire'; blocs: 'semaine' | 'weekend' | 'tous' }): string {
  const quoi = { semaine: 'Pas de bloc semaine', weekend: 'Pas de week-end', tous: 'Pas d’astreinte' }[a.blocs];
  return `${quoi} les semaines ${a.parite === 'paire' ? 'paires' : 'impaires'}`;
}

export function aujourdhui(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Une couleur par agent : texte blanc lisible sur chacune. */
export const PALETTE = [
  '#B42318', '#C2410C', '#9A5B06', '#4D7C0F', '#15803D', '#0F766E', '#0369A1', '#1D4ED8',
  '#6D28D9', '#A21CAF', '#BE185D', '#57534E', '#7C4A12', '#334155', '#0E7490', '#9F1239',
];
