import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { construireApp } from '../src/app';
import { migrer, ouvrirBase } from '../src/db';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';

async function appAvec(dossier?: string) {
  const db = await ouvrirBase(':memory:');
  await migrer(db);
  return construireApp({ db, dossierOrganisation: dossier });
}

describe('logo de l’organisation', () => {
  it('sans dossier ni fichier : aucun logo, interface neutre', async () => {
    for (const dossier of [undefined, mkdtempSync(join(tmpdir(), 'org-'))]) {
      const app = await appAvec(dossier);
      expect((await app.inject({ method: 'GET', url: '/api/organisation' })).json()).toEqual({ logo: null });
      expect((await app.inject({ method: 'GET', url: '/api/organisation/logo' })).statusCode).toBe(404);
    }
  });

  it('un logo déposé est signalé et servi, sans connexion, avec les en-têtes de sécurité', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'org-'));
    writeFileSync(join(dossier, 'logo.svg'), SVG);
    writeFileSync(join(dossier, 'logo.png'), 'ignoré : le SVG passe avant');
    const app = await appAvec(dossier);
    const infos = (await app.inject({ method: 'GET', url: '/api/organisation' })).json();
    expect(infos.logo).toMatch(/^\/api\/organisation\/logo\?v=\d+$/);
    const r = await app.inject({ method: 'GET', url: infos.logo });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toMatch(/^image\/svg\+xml/);
    expect(r.body).toBe(SVG);
    expect(r.headers['content-security-policy']).toContain("script-src 'self'");
    expect(r.headers['x-content-type-options']).toBe('nosniff');
  });

  it('ignore un fichier trop lourd', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'org-'));
    writeFileSync(join(dossier, 'logo.png'), Buffer.alloc(1024 * 1024 + 1));
    const app = await appAvec(dossier);
    expect((await app.inject({ method: 'GET', url: '/api/organisation' })).json()).toEqual({ logo: null });
  });
});
