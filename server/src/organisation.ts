import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

/**
 * Logo de l'organisation, facultatif : un fichier `logo.svg`, `logo.png`, `logo.webp` ou
 * `logo.jpg` déposé dans le dossier de l'organisation (à côté de `dist/`, ou `ORGANISATION_DIR`).
 * Présent, il s'affiche avec l'habillage tricolore ; absent, l'interface reste neutre.
 * Aucun logo n'est livré avec l'application. Le dossier est relu à chaque demande :
 * déposer ou retirer le fichier ne demande ni recompilation ni redémarrage.
 */
const FORMATS: [string, string][] = [
  ['logo.svg', 'image/svg+xml'], ['logo.png', 'image/png'], ['logo.webp', 'image/webp'], ['logo.jpg', 'image/jpeg'],
];
/** Au-delà, le fichier est ignoré (un logo pèse quelques dizaines de Ko). */
const TAILLE_MAX = 1024 * 1024;

async function trouverLogo(dossier: string | undefined) {
  if (!dossier) return null;
  for (const [nom, type] of FORMATS) {
    const chemin = join(dossier, nom);
    const infos = await stat(chemin).catch(() => null);
    if (infos?.isFile() && infos.size <= TAILLE_MAX) return { chemin, type, version: Math.round(infos.mtimeMs) };
  }
  return null;
}

export function routesOrganisation(app: FastifyInstance, dossier: string | undefined) {
  // Public : la page de connexion en a besoin. Ne dit rien d'autre que la présence du logo.
  app.get('/api/organisation', async () => {
    const logo = await trouverLogo(dossier);
    return { logo: logo ? `/api/organisation/logo?v=${logo.version}` : null };
  });

  app.get('/api/organisation/logo', async (_req, reply) => {
    const logo = await trouverLogo(dossier);
    if (!logo) return reply.code(404).send({ erreur: 'Introuvable.' });
    return reply.type(logo.type).send(await readFile(logo.chemin));
  });
}
