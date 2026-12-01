import type { Kysely } from 'kysely';
import type { Schema } from './db';
import { hacherMotDePasse, motDePasseProvisoire } from './secrets';

/**
 * Crée un administrateur. Sans mot de passe fourni, en génère un provisoire.
 * Dans tous les cas, il devra être changé à la première connexion.
 */
export async function creerAdmin(
  db: Kysely<Schema>,
  { identifiant, initiales, ville }: { identifiant: string; initiales: string; ville: string },
  motDePasse = motDePasseProvisoire(),
): Promise<string> {
  await db.insertInto('agents').values({
    identifiant: identifiant.toLowerCase(), initiales, ville, couleur: '#334155', role: 'admin',
    mot_de_passe: await hacherMotDePasse(motDePasse), doit_changer_mot_de_passe: 1,
    echecs_connexion: 0, bloque_jusqua: null, actif: 1, cree_le: new Date().toISOString(), rotation: 0,
  }).execute();
  return motDePasse;
}
