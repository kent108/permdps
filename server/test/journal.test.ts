import { beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Kysely } from 'kysely';
import { construireApp } from '../src/app';
import { creerAdmin } from '../src/comptes';
import { migrer, ouvrirBase, type Schema } from '../src/db';
import { purgerJournal } from '../src/journal';

const NOUVEAU = 'Planning#Nuit2027';
const AGENT_MDP = 'Agent#Secu2027x';

let db: Kysely<Schema>;
let app: FastifyInstance;
let admin: string;
let agent: string;
let agentId: number;

async function connecter(identifiant: string, motDePasse: string) {
  const r = await app.inject({ method: 'POST', url: '/api/connexion', payload: { identifiant, motDePasse }, remoteAddress: '10.1.2.3' });
  const c = r.cookies.find((x) => x.name === 'permdps_session');
  return { r, cookie: c ? `permdps_session=${c.value}` : '' };
}

/** Le journal s'écrit juste après la réponse : on attend qu'il ait au moins `n` lignes. */
async function journal(n = 1) {
  for (let i = 0; i < 100; i++) {
    const lignes = await db.selectFrom('journal').selectAll().orderBy('id').execute();
    if (lignes.length >= n) return lignes;
    await new Promise((r) => setTimeout(r, 20));
  }
  return db.selectFrom('journal').selectAll().orderBy('id').execute();
}

beforeEach(async () => {
  db = await ouvrirBase(':memory:');
  await migrer(db);
  const provisoire = await creerAdmin(db, { identifiant: 'chef.service', initiales: 'ZA', ville: 'Valence' });
  app = await construireApp({ db });
  admin = (await connecter('chef.service', provisoire)).cookie;
  await app.inject({ method: 'POST', url: '/api/mot-de-passe', headers: { cookie: admin }, payload: { ancien: provisoire, nouveau: NOUVEAU } });
  const cree = (await app.inject({ method: 'POST', url: '/api/agents', headers: { cookie: admin }, payload: {
    identifiant: 'ab.test1', initiales: 'AB', ville: 'Valence', couleur: '#1D4ED8', role: 'agent',
  } })).json();
  agentId = cree.agent.id;
  agent = (await connecter('ab.test1', cree.motDePasseProvisoire)).cookie;
  await app.inject({ method: 'POST', url: '/api/mot-de-passe', headers: { cookie: agent }, payload: { ancien: cree.motDePasseProvisoire, nouveau: AGENT_MDP } });
  await journal(5);
  await db.deleteFrom('journal').execute();
});

describe('journal des actions', () => {
  it('note une connexion réussie : qui, quand, d’où', async () => {
    await connecter('ab.test1', AGENT_MDP);
    const [l] = await journal();
    expect(l).toMatchObject({ agent_id: agentId, action: 'Connexion', statut: 200, ip: '10.1.2.3', detail: null });
    expect(Date.now() - Date.parse(l!.date)).toBeLessThan(60_000);
  });

  it('note les échecs de connexion, sans jamais garder un mot de passe ni un identifiant inconnu', async () => {
    await connecter('ab.test1', 'Mauvais#Secret99');
    await connecter('inconnu.xyz', 'Autre#Secret99');
    const lignes = await journal(2);
    expect(lignes[0]).toMatchObject({ agent_id: agentId, statut: 401, detail: 'mot de passe incorrect' });
    expect(lignes[1]).toMatchObject({ agent_id: null, statut: 401, detail: 'identifiant inconnu' });
    const tout = JSON.stringify(lignes);
    for (const secret of ['Mauvais#Secret99', 'Autre#Secret99', 'inconnu.xyz']) expect(tout).not.toContain(secret);
  });

  it('note le blocage du compte au 5e échec, puis les tentatives refusées', async () => {
    for (let i = 0; i < 6; i++) await connecter('ab.test1', `Mauvais#Secret9${i}`);
    const lignes = await journal(6);
    expect(lignes[4]).toMatchObject({ statut: 401, detail: 'mot de passe incorrect : compte bloqué 15 minutes' });
    expect(lignes[5]).toMatchObject({ agent_id: agentId, statut: 429, detail: 'compte bloqué temporairement' });
  });

  it('note les actions de l’administrateur avec leur objet, et rien des consultations', async () => {
    await app.inject({ method: 'GET', url: '/api/agents', headers: { cookie: admin } });
    await app.inject({ method: 'PATCH', url: `/api/agents/${agentId}`, headers: { cookie: admin }, payload: { actif: false } });
    await app.inject({ method: 'POST', url: `/api/agents/${agentId}/reinitialiser`, headers: { cookie: admin } });
    const lignes = await journal(2);
    expect(lignes).toHaveLength(2);
    expect(lignes[0]).toMatchObject({ action: 'Modification d’un compte', cible: `agent:${agentId}`, detail: 'désactivé', statut: 200 });
    expect(lignes[1]).toMatchObject({ action: 'Réinitialisation du mot de passe', cible: `agent:${agentId}`, statut: 200 });
    // Le mot de passe provisoire n'apparaît pas.
    expect(JSON.stringify(lignes)).not.toMatch(/motDePasse|provisoire/i);
  });

  it('note aussi les tentatives refusées (un agent sur une action réservée)', async () => {
    await app.inject({ method: 'POST', url: `/api/agents/${agentId}/reinitialiser`, headers: { cookie: agent } });
    const [l] = await journal();
    expect(l).toMatchObject({ agent_id: agentId, action: 'Réinitialisation du mot de passe', statut: 403 });
  });

  it('se consulte par l’administrateur seul, filtré et par pages', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/journal', headers: { cookie: agent } })).statusCode).toBe(403);
    for (let i = 0; i < 3; i++) await connecter('ab.test1', `Mauvais#Secret8${i}`);
    await connecter('ab.test1', AGENT_MDP);
    await journal(4);
    const tout = (await app.inject({ method: 'GET', url: '/api/journal', headers: { cookie: admin } })).json();
    expect(tout.conservationJours).toBe(365);
    expect(tout.lignes.map((l: { statut: number }) => l.statut)).toEqual([200, 401, 401, 401]);
    const echecs = (await app.inject({ method: 'GET', url: '/api/journal?echecs=1', headers: { cookie: admin } })).json();
    expect(echecs.lignes).toHaveLength(3);
    const suite = (await app.inject({ method: 'GET', url: `/api/journal?avant=${tout.lignes[1].id}`, headers: { cookie: admin } })).json();
    expect(suite.lignes).toHaveLength(2);
    const autre = (await app.inject({ method: 'GET', url: '/api/journal?agent=999', headers: { cookie: admin } })).json();
    expect(autre.lignes).toEqual([]);
  });

  it('efface les lignes plus vieilles que la durée de conservation', async () => {
    const vieux = new Date(Date.now() - 400 * 86_400_000).toISOString();
    await db.insertInto('journal').values({ date: vieux, agent_id: null, action: 'Connexion', statut: 200, cible: null, detail: null, ip: '1.1.1.1' }).execute();
    await db.insertInto('journal').values({ date: new Date().toISOString(), agent_id: null, action: 'Connexion', statut: 200, cible: null, detail: null, ip: '1.1.1.1' }).execute();
    await purgerJournal(db, 365);
    const reste = await db.selectFrom('journal').select('date').execute();
    expect(reste).toHaveLength(1);
    expect(reste[0]!.date).not.toBe(vieux);
  });
});
