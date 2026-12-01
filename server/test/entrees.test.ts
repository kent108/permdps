import { beforeAll, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { construireApp } from '../src/app';
import { creerAdmin } from '../src/comptes';
import { migrer, ouvrirBase } from '../src/db';

// Entrées invalides ou hors limites : une réponse claire (400, 403, 404), jamais une erreur interne.

let app: FastifyInstance;
let cookie: string;
beforeAll(async () => {
  const db = await ouvrirBase(':memory:');
  await migrer(db);
  const p = await creerAdmin(db, { identifiant: 'chef.service', initiales: 'ZA', ville: 'Valence' });
  app = await construireApp({ db });
  const r = await app.inject({ method: 'POST', url: '/api/connexion', payload: { identifiant: 'chef.service', motDePasse: p } });
  cookie = `permdps_session=${r.cookies.find((c) => c.name === 'permdps_session')!.value}`;
  await app.inject({ method: 'POST', url: '/api/mot-de-passe', headers: { cookie }, payload: { ancien: p, nouveau: 'Planning#Nuit2027' } });
}, 120000);

const ROUTES: [string, string][] = [
  ['DELETE', '/api/alternances/:id'], ['DELETE', '/api/aptitudes/:id'], ['DELETE', '/api/indisponibilites/:id'],
  ['DELETE', '/api/mes-absences/:id'], ['DELETE', '/api/periodes/:id'], ['GET', '/api/periodes/:id'],
  ['PATCH', '/api/agents/:id'], ['POST', '/api/agents/:id/alternances'], ['POST', '/api/agents/:id/aptitudes'],
  ['POST', '/api/agents/:id/indisponibilites'], ['POST', '/api/agents/:id/reinitialiser'],
  ['POST', '/api/echanges/:id/accepter'], ['POST', '/api/echanges/:id/annuler'], ['POST', '/api/echanges/:id/refuser'],
  ['POST', '/api/echanges/:id/rejeter'], ['POST', '/api/echanges/:id/valider'],
  ['POST', '/api/indisponibilites/:id/accepter'], ['POST', '/api/indisponibilites/:id/refuser'],
  ['POST', '/api/periodes/:id/publier'], ['POST', '/api/periodes/:id/regenerer'],
];
const CORPS = [
  ['POST', '/api/echanges', { type: 'jour', blocId: 'abc', versId: 'x', date: '2027-01-01' }],
  ['POST', '/api/echanges', { type: 'bloc', blocId: '99999999999', versId: '99999999999' }],
  ['PATCH', '/api/blocs/abc', { titulaireId: 'zz' }],
  ['PUT', '/api/creneaux', { blocId: 'abc', date: '2027-01-01', moment: 'nuit', role: 'titulaire', agentId: 'x' }],
  ['GET', '/api/echanges/candidats?blocId=abc&type=jour&date=2027-01-01', undefined],
  ['POST', '/api/periodes', { debut: '2027-01-04', semaines: 1, nuitsDelegueesA: 'abc' }],
] as const;

it('identifiants invalides ou hors limites : jamais d’erreur 500', async () => {
  const cinqCents: string[] = [];
  for (const [method, route] of ROUTES) {
    for (const id of ['abc', '1e3', '-1', '99999999999', '1.5', '%20']) {
      const r = await app.inject({ method: method as 'GET', url: route.replace(':id', id), headers: { cookie }, payload: method === 'GET' || method === 'DELETE' ? undefined : {} });
      if (r.statusCode >= 500) cinqCents.push(`${method} ${route} ${id} → ${r.statusCode}`);
    }
  }
  for (const [method, url, payload] of CORPS) {
    const r = await app.inject({ method: method as 'GET', url, headers: { cookie }, ...(payload && { payload }) });
    if (r.statusCode >= 500) cinqCents.push(`${method} ${url} ${JSON.stringify(payload)} → ${r.statusCode}`);
  }
  expect(cinqCents).toEqual([]);
}, 120000);

it('une origine illisible (« null ») est refusée, pas une erreur interne', async () => {
  const r = await app.inject({ method: 'POST', url: '/api/deconnexion', headers: { cookie, origin: 'null' } });
  expect(r.statusCode).toBe(403);
});
