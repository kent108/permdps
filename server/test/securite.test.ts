import { beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { construireApp } from '../src/app';
import { creerAdmin } from '../src/comptes';
import { migrer, ouvrirBase, type Schema } from '../src/db';
import type { Kysely } from 'kysely';

// Tentatives d'attaque : chaque test vérifie qu'une porte reste fermée.

let db: Kysely<Schema>;
let app: FastifyInstance;
let admin: string;
let agent: string;
let provisoireAgent: { identifiant: string; motDePasse: string };

async function connecter(a: FastifyInstance, identifiant: string, motDePasse: string, ip = '10.0.0.1') {
  return a.inject({ method: 'POST', url: '/api/connexion', payload: { identifiant, motDePasse }, remoteAddress: ip });
}
const cookieDe = (r: { cookies: { name: string; value: string }[] }) => `permdps_session=${r.cookies.find((c) => c.name === 'permdps_session')!.value}`;

beforeEach(async () => {
  db = await ouvrirBase(':memory:');
  await migrer(db);
  const provisoire = await creerAdmin(db, { identifiant: 'chef.service', initiales: 'ZA', ville: 'Valence' });
  app = await construireApp({ db });
  admin = cookieDe(await connecter(app, 'chef.service', provisoire));
  await app.inject({ method: 'POST', url: '/api/mot-de-passe', headers: { cookie: admin }, payload: { ancien: provisoire, nouveau: 'Planning#Nuit2027' } });
  const r = (await app.inject({ method: 'POST', url: '/api/agents', headers: { cookie: admin }, payload: {
    identifiant: 'ab.test1', initiales: 'AB', ville: 'Valence', couleur: '#1D4ED8', role: 'agent',
  } })).json();
  agent = cookieDe(await connecter(app, 'ab.test1', r.motDePasseProvisoire));
  await app.inject({ method: 'POST', url: '/api/mot-de-passe', headers: { cookie: agent }, payload: { ancien: r.motDePasseProvisoire, nouveau: 'Agent#Secu2027x' } });
  const r2 = (await app.inject({ method: 'POST', url: '/api/agents', headers: { cookie: admin }, payload: {
    identifiant: 'cd.test1', initiales: 'CD', ville: 'Valence', couleur: '#0F766E', role: 'agent',
  } })).json();
  provisoireAgent = { identifiant: 'cd.test1', motDePasse: r2.motDePasseProvisoire };
});

const ROUTES_ADMIN: [string, string][] = [
  ['GET', '/api/agents'], ['POST', '/api/agents'], ['PATCH', '/api/agents/1'], ['POST', '/api/agents/1/reinitialiser'],
  ['GET', '/api/disponibilites'], ['POST', '/api/agents/1/aptitudes'], ['POST', '/api/agents/1/indisponibilites'],
  ['DELETE', '/api/indisponibilites/1'], ['POST', '/api/agents/1/alternances'],
  ['GET', '/api/periodes'], ['POST', '/api/periodes'], ['GET', '/api/periodes/1'], ['DELETE', '/api/periodes/1'],
  ['POST', '/api/periodes/1/publier'], ['POST', '/api/periodes/1/regenerer'], ['PATCH', '/api/blocs/1'], ['PUT', '/api/creneaux'],
  ['GET', '/api/a-traiter'], ['POST', '/api/echanges/1/valider'], ['POST', '/api/echanges/1/rejeter'],
  ['GET', '/api/equite'], ['GET', '/api/reprises'], ['PUT', '/api/reprises'], ['GET', '/api/quotas'], ['PUT', '/api/quotas'],
  ['POST', '/api/indisponibilites/1/accepter'], ['POST', '/api/indisponibilites/1/refuser'],
];
const ROUTES_AGENT: [string, string][] = [
  ['GET', '/api/planning'], ['GET', '/api/echanges'], ['POST', '/api/echanges'], ['GET', '/api/mes-absences'], ['POST', '/api/mes-absences'],
];
type Methode = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

describe('contrôle d’accès', () => {
  it('sans session, aucune route n’est accessible', async () => {
    for (const [m, url] of [...ROUTES_ADMIN, ...ROUTES_AGENT, ['GET', '/api/moi'] as [string, string]]) {
      const r = await app.inject({ method: m as Methode, url, payload: m === 'GET' ? undefined : {} });
      expect(r.statusCode, `${m} ${url}`).toBe(401);
    }
  });

  it('un agent n’atteint aucune route d’administration', async () => {
    for (const [m, url] of ROUTES_ADMIN) {
      const r = await app.inject({ method: m as Methode, url, headers: { cookie: agent }, payload: m === 'GET' ? undefined : {} });
      expect(r.statusCode, `${m} ${url}`).toBe(403);
    }
  });

  it('un cookie inventé ou une session fermée ne valent rien', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: 'permdps_session=invente' } })).statusCode).toBe(401);
    await app.inject({ method: 'POST', url: '/api/deconnexion', headers: { cookie: agent } });
    expect((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: agent } })).statusCode).toBe(401);
  });

  it('avec un mot de passe provisoire, on ne peut que le changer', async () => {
    const c = cookieDe(await connecter(app, provisoireAgent.identifiant, provisoireAgent.motDePasse));
    expect((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: c } })).statusCode).toBe(200);
    for (const [m, url] of ROUTES_AGENT) {
      expect((await app.inject({ method: m as Methode, url, headers: { cookie: c }, payload: m === 'GET' ? undefined : {} })).statusCode).toBe(403);
    }
  });

  it('une réinitialisation par l’admin ferme les sessions de l’agent', async () => {
    const id = (await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: agent } })).json().id;
    await app.inject({ method: 'POST', url: `/api/agents/${id}/reinitialiser`, headers: { cookie: admin } });
    expect((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: agent } })).statusCode).toBe(401);
  });

  it('aucune empreinte de mot de passe ne sort de l’API', async () => {
    const texte = (await app.inject({ method: 'GET', url: '/api/agents', headers: { cookie: admin } })).body;
    expect(texte).not.toContain('scrypt$');
    expect(texte).not.toContain('mot_de_passe');
    const moi = (await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: agent } })).body;
    expect(moi).not.toContain('scrypt$');
  });
});

describe('connexion', () => {
  it('message identique pour un identifiant inconnu et un mauvais mot de passe ; injection SQL sans effet', async () => {
    const inconnu = await connecter(app, 'personne.ici', 'Faux#Mot2027x', '10.0.0.2');
    const mauvais = await connecter(app, 'ab.test1', 'Faux#Mot2027x', '10.0.0.3');
    expect(inconnu.statusCode).toBe(401);
    expect(inconnu.json()).toEqual(mauvais.json());
    expect((await connecter(app, "' OR 1=1 --", "' OR '1'='1", '10.0.0.4')).statusCode).toBe(401);
  });

  it('bloque un compte après 5 échecs, même avec le bon mot de passe ensuite', async () => {
    for (let i = 0; i < 5; i++) await connecter(app, 'ab.test1', 'Faux#Mot2027x', `10.1.0.${i}`);
    expect((await connecter(app, 'ab.test1', 'Agent#Secu2027x', '10.1.0.9')).statusCode).toBe(429);
  });

  it('limite les essais par visiteur', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await connecter(app, `x${i}.test1`, 'Faux#Mot2027x', '10.2.0.1')).statusCode);
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes.at(-1)).toBe(429);
  });

  it('derrière le relais de l’hébergeur : chaque visiteur a sa limite, sans pouvoir usurper une adresse', async () => {
    const enLigne = await construireApp({ db, relais: 1 });
    const essai = (ip: string, xff: string) => enLigne.inject({
      method: 'POST', url: '/api/connexion', payload: { identifiant: 'y.test1', motDePasse: 'Faux#Mot2027x' },
      remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': xff },
    });
    // Un visiteur qui change la première adresse de X-Forwarded-For reste le même visiteur.
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await essai('127.0.0.1', `1.2.3.${i}, 203.0.113.7`)).statusCode);
    expect(codes.at(-1)).toBe(429);
    // Un autre visiteur, lui, n'est pas bloqué.
    expect((await essai('127.0.0.1', '198.51.100.9')).statusCode).toBe(401);
    await enLigne.close();
  });

  it('cookie de session : HttpOnly, SameSite=Strict, et Secure en ligne', async () => {
    const enLigne = await construireApp({ db, cookieSecurise: true });
    const r = await connecter(enLigne, 'ab.test1', 'Agent#Secu2027x', '10.3.0.1');
    const c = r.cookies.find((x) => x.name === 'permdps_session')!;
    expect(c).toMatchObject({ httpOnly: true, sameSite: 'Strict', secure: true });
    expect(r.headers['strict-transport-security']).toContain('max-age=');
    await enLigne.close();
  });
});

describe('requêtes malveillantes', () => {
  it('refuse une modification envoyée depuis un autre site', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/mes-absences', headers: { cookie: agent, origin: 'https://site-pirate.example', host: 'astreintes.example' },
      payload: { type: 'indispo', debut: '2030-01-01', fin: '2030-01-01' } });
    expect(r.statusCode).toBe(403);
    const ok = await app.inject({ method: 'POST', url: '/api/mes-absences', headers: { cookie: agent, origin: 'https://astreintes.example', host: 'astreintes.example' },
      payload: { type: 'indispo', debut: '2030-01-01', fin: '2030-01-01' } });
    expect(ok.statusCode).toBe(201);
  });

  it('JSON invalide, type de contenu inattendu ou corps trop gros : refus sans détail interne', async () => {
    const malforme = await app.inject({ method: 'POST', url: '/api/connexion', headers: { 'content-type': 'application/json' }, payload: '{"identifiant":', remoteAddress: '10.4.0.1' });
    expect(malforme.statusCode).toBe(400);
    expect(malforme.json()).toEqual({ erreur: 'Requête invalide.' });
    const texte = await app.inject({ method: 'POST', url: '/api/mes-absences', headers: { cookie: agent, 'content-type': 'text/plain' }, payload: 'x' });
    expect(texte.statusCode).toBeGreaterThanOrEqual(400); // refusé, rien n'est créé
    expect((await app.inject({ method: 'GET', url: '/api/mes-absences', headers: { cookie: agent } })).json()).toEqual([]);
    const gros = await app.inject({ method: 'POST', url: '/api/connexion', payload: { identifiant: 'a'.repeat(200_000), motDePasse: 'x' }, remoteAddress: '10.4.0.2' });
    expect(gros.statusCode).toBe(413);
    expect(gros.body).not.toMatch(/at |node_modules|\.ts/);
  });

  it('un identifiant déjà pris ne provoque pas d’erreur interne', async () => {
    const id = (await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: agent } })).json().id;
    const r = await app.inject({ method: 'PATCH', url: `/api/agents/${id}`, headers: { cookie: admin }, payload: { identifiant: 'chef.service' } });
    expect(r.statusCode).toBe(409);
  });

  it('les champs sont validés : pas de balise dans les initiales ni de couleur exotique', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/agents', headers: { cookie: admin }, payload: {
      identifiant: 'xss.test1', initiales: '<script>', ville: 'Valence', couleur: 'red;background:url(x)', role: 'agent',
    } });
    expect(r.statusCode).toBe(400);
  });
});

describe('en-têtes de sécurité', () => {
  it('sur toutes les réponses : politique de contenu, pas de cadre, pas de devinette de type, pas de cache pour l’API', async () => {
    for (const url of ['/api/moi', '/api/inexistant']) {
      const r = await app.inject({ method: 'GET', url, headers: { cookie: agent } });
      expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(r.headers['content-security-policy']).toContain("script-src 'self'");
      expect(r.headers['x-frame-options']).toBe('DENY');
      expect(r.headers['x-content-type-options']).toBe('nosniff');
      expect(r.headers['referrer-policy']).toBe('no-referrer');
      expect(r.headers['cache-control']).toBe('no-store');
    }
  });
});

describe('déconnexion après 3 heures sans activité', () => {
  it('une session inactive depuis 3 heures ne vaut plus rien', async () => {
    await db.updateTable('sessions').set({ expire_le: new Date(Date.now() - 1000).toISOString() }).execute();
    const r = await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: agent } });
    expect(r.statusCode).toBe(401);
    expect(r.json().expiree).toBe(true);
  });

  it('chaque activité repousse l’échéance de 3 heures', async () => {
    const r0 = await connecter(app, 'ab.test1', 'Agent#Secu2027x', '10.5.0.1');
    expect(r0.cookies.find((c) => c.name === 'permdps_session')!.maxAge).toBe(3 * 3600);
    // Il ne reste que 30 minutes : une requête relance pour 3 heures.
    await db.updateTable('sessions').set({ expire_le: new Date(Date.now() + 30 * 60_000).toISOString() }).execute();
    const r = await app.inject({ method: 'GET', url: '/api/planning', headers: { cookie: cookieDe(r0) } });
    expect(r.statusCode).toBe(200);
    expect(r.cookies.find((c) => c.name === 'permdps_session')!.maxAge).toBe(3 * 3600);
    const reste = Date.parse((await db.selectFrom('sessions').select('expire_le').orderBy('expire_le', 'desc').executeTakeFirstOrThrow()).expire_le) - Date.now();
    expect(reste).toBeGreaterThan(2.9 * 3600_000);
  });
});

describe('durée maximale d’une session : 12 heures', () => {
  const ilYA = (heures: number) => new Date(Date.now() - heures * 3600_000).toISOString();

  it('utilisée sans arrêt, une session n’est jamais repoussée au-delà de 12 heures après la connexion', async () => {
    // Ouverte il y a 11 h : il ne lui reste qu'une heure, même avec de l'activité.
    await db.updateTable('sessions').set({ ouverte_le: ilYA(11), expire_le: new Date(Date.now() + 10 * 60_000).toISOString() }).execute();
    const r = await app.inject({ method: 'GET', url: '/api/planning', headers: { cookie: agent } });
    expect(r.statusCode).toBe(200);
    const maxAge = r.cookies.find((c) => c.name === 'permdps_session')!.maxAge!;
    expect(maxAge).toBeLessThanOrEqual(3600);
    expect(maxAge).toBeGreaterThan(3500);
    const { expire_le } = await db.selectFrom('sessions').select('expire_le').orderBy('expire_le', 'desc').executeTakeFirstOrThrow();
    expect(Math.abs(Date.parse(expire_le) - (Date.now() + 3600_000))).toBeLessThan(60_000);
  });

  it('au-delà de 12 heures, la session ne vaut plus rien, même active', async () => {
    // Échéance d'inactivité encore loin : seule la durée maximale met fin à la session.
    await db.updateTable('sessions').set({ ouverte_le: ilYA(12.5), expire_le: new Date(Date.now() + 2 * 3600_000).toISOString() }).execute();
    const r = await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie: agent } });
    expect(r.statusCode).toBe(401);
    expect(r.json().expiree).toBe(true);
  });

  it('une nouvelle connexion ouvre une nouvelle période de 12 heures', async () => {
    await connecter(app, 'ab.test1', 'Agent#Secu2027x', '10.6.0.1');
    const recente = await db.selectFrom('sessions').select('ouverte_le').orderBy('ouverte_le', 'desc').executeTakeFirstOrThrow();
    expect(Date.now() - Date.parse(recente.ouverte_le)).toBeLessThan(60_000);
  });
});
