import { problemesIdentifiant, VILLES, type Ville } from '@permdps/shared';
import { mkdirSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { creerAdmin } from './comptes';
import { migrer, ouvrirBase } from './db';

// Usage : npm run creer-admin -w server -- --identifiant xxxxxx --initiales AB --ville Valence
const { values } = parseArgs({ options: { identifiant: { type: 'string' }, initiales: { type: 'string' }, ville: { type: 'string' } } });
const { identifiant = '', initiales = '', ville = '' } = values;

const erreurs = [...problemesIdentifiant(identifiant, initiales)];
if (!/^[A-Z]{2,4}$/.test(initiales)) erreurs.push('Initiales : 2 à 4 lettres majuscules.');
if (!VILLES.includes(ville as Ville)) erreurs.push(`Ville : ${VILLES.join(', ')}.`);
if (erreurs.length) {
  console.error(erreurs.join('\n'));
  process.exit(1);
}

if (!process.env.DATABASE_URL) mkdirSync('data', { recursive: true });
const db = await ouvrirBase();
await migrer(db);
const provisoire = await creerAdmin(db, { identifiant, initiales, ville });
await db.destroy();
console.log(`Administrateur créé. Mot de passe provisoire, à changer à la première connexion :\n${provisoire}`);
