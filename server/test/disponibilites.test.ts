import { beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { construireApp } from '../src/app';
import { creerAdmin } from '../src/comptes';
import { migrer, ouvrirBase } from '../src/db';

let app: FastifyInstance;
let cookie: string;
let agentId: number;

beforeEach(async () => {
  const db = await ouvrirBase(':memory:');
  await migrer(db);
  const provisoire = await creerAdmin(db, { identifiant: 'chef.service', initiales: 'ZA', ville: 'Valence' });
  app = await construireApp({ db });
  const r = await app.inject({ method: 'POST', url: '/api/connexion', payload: { identifiant: 'chef.service', motDePasse: provisoire } });
  cookie = `permdps_session=${r.cookies.find((c) => c.name === 'permdps_session')!.value}`;
  await app.inject({ method: 'POST', url: '/api/mot-de-passe', headers: { cookie }, payload: { ancien: provisoire, nouveau: 'Planning#Nuit2027' } });
  const cree = await app.inject({ method: 'POST', url: '/api/agents', headers: { cookie },
    payload: { identifiant: 'uv.romans1', initiales: 'UV', ville: 'Romans', couleur: '#BE185D', role: 'agent' } });
  agentId = cree.json().agent.id;
});

const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers: { cookie }, payload });
const liste = async () => (await app.inject({ method: 'GET', url: '/api/disponibilites', headers: { cookie } })).json();

describe('restrictions', () => {
  it('ajoute une restriction de nuit sans date de fin, puis la retire', async () => {
    const r = await post(`/api/agents/${agentId}/aptitudes`, { niveau: 'jour', debut: '2026-09-01' });
    expect(r.statusCode).toBe(201);
    expect((await liste()).aptitudes).toEqual([{ id: r.json().id, agentId, niveau: 'jour', debut: '2026-09-01', fin: null }]);
    await app.inject({ method: 'DELETE', url: `/api/aptitudes/${r.json().id}`, headers: { cookie } });
    expect((await liste()).aptitudes).toEqual([]);
  });

  it('refuse deux restrictions qui se chevauchent', async () => {
    await post(`/api/agents/${agentId}/aptitudes`, { niveau: 'jour', debut: '2026-09-01', fin: '2026-12-31' });
    expect((await post(`/api/agents/${agentId}/aptitudes`, { niveau: 'aucune', debut: '2026-12-01' })).statusCode).toBe(409);
    expect((await post(`/api/agents/${agentId}/aptitudes`, { niveau: 'aucune', debut: '2027-01-01' })).statusCode).toBe(201);
  });

  it('refuse un niveau inconnu ou des dates incohérentes', async () => {
    expect((await post(`/api/agents/${agentId}/aptitudes`, { niveau: 'nuit', debut: '2026-09-01' })).statusCode).toBe(400);
    expect((await post(`/api/agents/${agentId}/aptitudes`, { niveau: 'jour', debut: '2026-09-10', fin: '2026-09-01' })).statusCode).toBe(400);
  });
});

describe('indisponibilités', () => {
  it('en accepte plusieurs, dont une sans fin', async () => {
    await post(`/api/agents/${agentId}/indisponibilites`, { debut: '2026-11-02', fin: '2026-11-15' });
    await post(`/api/agents/${agentId}/indisponibilites`, { debut: '2026-12-01' });
    expect((await liste()).indisponibilites.map((i: { debut: string; fin: string | null }) => [i.debut, i.fin]))
      .toEqual([['2026-11-02', '2026-11-15'], ['2026-12-01', null]]);
  });

  it('distingue congés et indisponibilité ; indisponibilité par défaut', async () => {
    expect((await post(`/api/agents/${agentId}/indisponibilites`, { debut: '2026-11-02', type: 'mariage' })).statusCode).toBe(400);
    expect((await post(`/api/agents/${agentId}/indisponibilites`, { debut: '2026-11-07', fin: '2026-11-08' })).json().type).toBe('indispo');
    expect((await post(`/api/agents/${agentId}/indisponibilites`, { debut: '2026-12-21', fin: '2026-12-31', type: 'conges' })).json().type).toBe('conges');
    expect((await liste()).indisponibilites.map((i: { type: string }) => i.type)).toEqual(['indispo', 'conges']);
  });

  it('n’enregistre jamais de motif', async () => {
    const r = await post(`/api/agents/${agentId}/indisponibilites`, { debut: '2026-11-02', motif: 'maladie' });
    expect(r.json()).not.toHaveProperty('motif');
  });

  it('est réservée à l’administrateur', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/disponibilites' });
    expect(r.statusCode).toBe(401);
  });
});
