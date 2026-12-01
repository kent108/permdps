import { beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { construireApp } from '../src/app';
import { creerAdmin } from '../src/comptes';
import { migrer, ouvrirBase } from '../src/db';

const NOUVEAU = 'Planning#Nuit2027';

let app: FastifyInstance;
let provisoireAdmin: string;

async function connecter(identifiant: string, motDePasse: string) {
  const r = await app.inject({ method: 'POST', url: '/api/connexion', payload: { identifiant, motDePasse } });
  const cookie = r.cookies.find((c) => c.name === 'permdps_session');
  return { r, cookie: cookie ? `permdps_session=${cookie.value}` : '' };
}

/** Admin connecté qui a déjà remplacé son mot de passe provisoire. */
async function adminPret() {
  const { cookie } = await connecter('chef.service', provisoireAdmin);
  await app.inject({ method: 'POST', url: '/api/mot-de-passe', headers: { cookie }, payload: { ancien: provisoireAdmin, nouveau: NOUVEAU } });
  return cookie;
}

beforeEach(async () => {
  const db = await ouvrirBase(':memory:');
  await migrer(db);
  provisoireAdmin = await creerAdmin(db, { identifiant: 'chef.service', initiales: 'ZA', ville: 'Valence' });
  app = await construireApp({ db });
});

describe('connexion', () => {
  it('refuse un mauvais mot de passe sans dire si l’identifiant existe', async () => {
    const a = await connecter('chef.service', 'Faux#motdepasse1');
    const b = await connecter('inconnu.xyz', 'Faux#motdepasse1');
    expect(a.r.statusCode).toBe(401);
    expect(b.r.json()).toEqual(a.r.json());
  });

  it('bloque le compte après 5 échecs', async () => {
    for (let i = 0; i < 5; i++) await connecter('chef.service', 'Faux#motdepasse1');
    const { r } = await connecter('chef.service', provisoireAdmin);
    expect(r.statusCode).toBe(429);
  });

  it('le cookie de session est inaccessible au JavaScript de la page', async () => {
    const { r } = await connecter('chef.service', provisoireAdmin);
    const c = r.cookies.find((x) => x.name === 'permdps_session')!;
    expect(c.httpOnly).toBe(true);
    expect(c.sameSite).toBe('Strict');
  });

  it('impose de changer le mot de passe provisoire avant tout le reste', async () => {
    const { r, cookie } = await connecter('chef.service', provisoireAdmin);
    expect(r.json().doitChangerMotDePasse).toBe(true);
    const bloque = await app.inject({ method: 'GET', url: '/api/agents', headers: { cookie } });
    expect(bloque.statusCode).toBe(403);
  });

  it('refuse un nouveau mot de passe trop faible', async () => {
    const { cookie } = await connecter('chef.service', provisoireAdmin);
    const r = await app.inject({ method: 'POST', url: '/api/mot-de-passe', headers: { cookie }, payload: { ancien: provisoireAdmin, nouveau: 'court1' } });
    expect(r.statusCode).toBe(400);
    expect(r.json().problemes).toContain('Au moins 10 caractères.');
  });

  it('après changement, l’accès est ouvert et l’ancien mot de passe ne marche plus', async () => {
    const cookie = await adminPret();
    expect((await app.inject({ method: 'GET', url: '/api/agents', headers: { cookie } })).statusCode).toBe(200);
    expect((await connecter('chef.service', provisoireAdmin)).r.statusCode).toBe(401);
    expect((await connecter('chef.service', NOUVEAU)).r.statusCode).toBe(200);
  });

  it('la déconnexion invalide la session', async () => {
    const cookie = await adminPret();
    await app.inject({ method: 'POST', url: '/api/deconnexion', headers: { cookie } });
    expect((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie } })).statusCode).toBe(401);
  });
});

describe('comptes gérés par l’administrateur', () => {
  const nouvelAgent = { identifiant: 'ab.valence7', initiales: 'AB', ville: 'Valence', couleur: '#B42318', role: 'agent' };

  it('crée un agent avec un mot de passe provisoire conforme', async () => {
    const cookie = await adminPret();
    const r = await app.inject({ method: 'POST', url: '/api/agents', headers: { cookie }, payload: nouvelAgent });
    expect(r.statusCode).toBe(201);
    const { agent, motDePasseProvisoire } = r.json();
    expect(agent).not.toHaveProperty('mot_de_passe');
    expect(motDePasseProvisoire).toMatch(/^.{14}$/);
    expect((await connecter('ab.valence7', motDePasseProvisoire)).r.statusCode).toBe(200);
  });

  it('refuse un identifiant égal aux initiales ou trop court', async () => {
    const cookie = await adminPret();
    const r = await app.inject({ method: 'POST', url: '/api/agents', headers: { cookie }, payload: { ...nouvelAgent, identifiant: 'ab' } });
    expect(r.statusCode).toBe(400);
  });

  it('un agent n’a pas accès à la gestion des comptes', async () => {
    const admin = await adminPret();
    const { motDePasseProvisoire } = (await app.inject({ method: 'POST', url: '/api/agents', headers: { cookie: admin }, payload: nouvelAgent })).json();
    const { cookie } = await connecter('ab.valence7', motDePasseProvisoire);
    await app.inject({ method: 'POST', url: '/api/mot-de-passe', headers: { cookie }, payload: { ancien: motDePasseProvisoire, nouveau: NOUVEAU } });
    expect((await app.inject({ method: 'GET', url: '/api/agents', headers: { cookie } })).statusCode).toBe(403);
  });

  it('la réinitialisation déconnecte l’agent et donne un nouveau provisoire', async () => {
    const admin = await adminPret();
    const cree = (await app.inject({ method: 'POST', url: '/api/agents', headers: { cookie: admin }, payload: nouvelAgent })).json();
    const { cookie } = await connecter('ab.valence7', cree.motDePasseProvisoire);
    const r = await app.inject({ method: 'POST', url: `/api/agents/${cree.agent.id}/reinitialiser`, headers: { cookie: admin } });
    expect((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie } })).statusCode).toBe(401);
    expect((await connecter('ab.valence7', r.json().motDePasseProvisoire)).r.json().doitChangerMotDePasse).toBe(true);
  });

  it('un compte désactivé ne peut plus se connecter', async () => {
    const admin = await adminPret();
    const cree = (await app.inject({ method: 'POST', url: '/api/agents', headers: { cookie: admin }, payload: nouvelAgent })).json();
    await app.inject({ method: 'PATCH', url: `/api/agents/${cree.agent.id}`, headers: { cookie: admin }, payload: { actif: false } });
    expect((await connecter('ab.valence7', cree.motDePasseProvisoire)).r.statusCode).toBe(401);
  });
});
