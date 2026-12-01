/** Longueur minimale d'un mot de passe. */
export const LONGUEUR_MIN_MOT_DE_PASSE = 10;

/**
 * Liste des problèmes d'un mot de passe, vide s'il est acceptable :
 * au moins 10 caractères, avec minuscule, majuscule, chiffre et caractère spécial,
 * et sans contenir l'identifiant.
 */
export function problemesMotDePasse(motDePasse: string, identifiant = ''): string[] {
  const p: string[] = [];
  if (motDePasse.length < LONGUEUR_MIN_MOT_DE_PASSE) p.push(`Au moins ${LONGUEUR_MIN_MOT_DE_PASSE} caractères.`);
  if (!/[a-z]/.test(motDePasse)) p.push('Au moins une minuscule.');
  if (!/[A-Z]/.test(motDePasse)) p.push('Au moins une majuscule.');
  if (!/[0-9]/.test(motDePasse)) p.push('Au moins un chiffre.');
  if (!/[^A-Za-z0-9]/.test(motDePasse)) p.push('Au moins un caractère spécial.');
  if (identifiant && motDePasse.toLowerCase().includes(identifiant.toLowerCase())) {
    p.push('Ne doit pas contenir l’identifiant.');
  }
  return p;
}

/**
 * Liste des problèmes d'un identifiant de connexion, vide s'il est acceptable.
 * Il est distinct des initiales affichées, pour ne pas être devinable.
 */
export function problemesIdentifiant(identifiant: string, initiales = ''): string[] {
  const p: string[] = [];
  if (identifiant.length < 6) p.push('Au moins 6 caractères.');
  if (!/^[A-Za-z0-9._-]+$/.test(identifiant)) p.push('Lettres, chiffres, point, tiret ou tiret bas uniquement.');
  if (initiales && identifiant.toLowerCase() === initiales.toLowerCase()) p.push('Doit être différent des initiales.');
  return p;
}
