import { beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { construireApp } from '../src/app';
import { creerAdmin } from '../src/comptes';
import { migrer, ouvrirBase } from '../src/db';

let app: FastifyInstance;
let admin: string;
const ids: Record<string, string> = {};
const cookies: Record<string, string> = {};
let blocs: { id: string; type: string; debut: string; titulaireId: string }[];

const EQUIPE: [string, string][] = [
  ['AB', 'Valence'], ['CD', 'Valence'], ['EF', 'Valence'], ['GH', 'Valence'],
  ['OP', 'Montélimar'], ['QR', 'Montélimar'], ['UV', 'Romans'], ['WX', 'Romans'],
];

async function connecter(identifiant: string, motDePasse: string) {
  const r = await app.inject({ method: 'POST', url: '/api/connexion', payload: { identifiant, motDePasse } });
  return `permdps_session=${r.cookies.find((c) => c.name === 'permdps_session')!.value}`;
}
const req = (methode: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, cookie: string, payload?: object) =>
  app.inject({ method: methode, url, headers: { cookie }, ...(payload && { payload }) });
const initiales = (id: string) => Object.keys(ids).find((k) => ids[k] === id)!;

beforeEach(async () => {
  const db = await ouvrirBase(':memory:');
  await migrer(db);
  const provisoire = await creerAdmin(db, { identifiant: 'chef.service', initiales: 'ZA', ville: 'Valence' });
  app = await construireApp({ db });
  admin = await connecter('chef.service', provisoire);
  await req('POST', '/api/mot-de-passe', admin, { ancien: provisoire, nouveau: 'Planning#Nuit2027' });
  for (const [ini, ville] of EQUIPE) {
    const r = await req('POST', '/api/agents', admin, { identifiant: `${ini.toLowerCase()}.test1`, initiales: ini, ville, couleur: '#1D4ED8', role: 'agent' });
    ids[ini] = String(r.json().agent.id);
    const c = await connecter(`${ini.toLowerCase()}.test1`, r.json().motDePasseProvisoire);
    await req('POST', '/api/mot-de-passe', c, { ancien: r.json().motDePasseProvisoire, nouveau: 'Agent#Absence2027' });
    cookies[ini] = c;
  }
  const p = (await req('POST', '/api/periodes', admin, { debut: '2027-01-04', semaines: 3 })).json();
  blocs = p.blocs;
  await req('POST', `/api/periodes/${p.periode.id}/publier`, admin);
});

describe('absences saisies par l’agent', () => {
  it('une indisponibilité libre est acceptée et compte tout de suite ; l’agent ne voit que les siennes', async () => {
    const r = await req('POST', '/api/mes-absences', cookies.AB!, { type: 'indispo', debut: '2027-02-06', fin: '2027-02-07' });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ statut: 'acceptee', type: 'indispo', quotaAtteint: [] });
    expect((await req('GET', '/api/mes-absences', cookies.AB!)).json()).toHaveLength(1);
    expect((await req('GET', '/api/mes-absences', cookies.CD!)).json()).toHaveLength(0);
    expect((await req('GET', '/api/disponibilites', cookies.AB!)).statusCode).toBe(403);
    const dispo = (await req('GET', '/api/disponibilites', admin)).json();
    expect(dispo.indisponibilites).toEqual([expect.objectContaining({ agentId: Number(ids.AB), statut: 'acceptee' })]);
  });

  it('refuse une absence sur une astreinte publiée, une date passée, ou un chevauchement', async () => {
    const titulaire = initiales(blocs[0]!.titulaireId);
    const r = await req('POST', '/api/mes-absences', cookies[titulaire]!, { type: 'conges', debut: '2027-01-05', fin: '2027-01-05' });
    expect(r.statusCode).toBe(409);
    expect(r.json().erreur).toContain('proposez d’abord un échange');
    expect((await req('POST', '/api/mes-absences', cookies.AB!, { type: 'conges', debut: '2020-01-01', fin: '2020-01-02' })).statusCode).toBe(400);
    expect((await req('POST', '/api/mes-absences', cookies.AB!, { type: 'conges', debut: '2027-02-01' })).statusCode).toBe(400);
    await req('POST', '/api/mes-absences', cookies.AB!, { type: 'conges', debut: '2027-02-01', fin: '2027-02-05' });
    expect((await req('POST', '/api/mes-absences', cookies.AB!, { type: 'indispo', debut: '2027-02-05', fin: '2027-02-06' })).statusCode).toBe(409);
  });

  it('au-delà du quota de la ville, les congés attendent l’admin, qui accepte ou refuse', async () => {
    expect((await req('PUT', '/api/quotas', admin, { Valence: 0 })).statusCode).toBe(400);
    expect((await req('PUT', '/api/quotas', admin, { Valence: 1, Romans: null })).json()).toEqual({ Valence: 1 });

    expect((await req('POST', '/api/mes-absences', cookies.AB!, { type: 'conges', debut: '2027-02-01', fin: '2027-02-05' })).json().statut).toBe('acceptee');
    // Une indisponibilité ne compte pas dans le quota ; un agent d'une autre ville non plus.
    expect((await req('POST', '/api/mes-absences', cookies.EF!, { type: 'indispo', debut: '2027-02-03', fin: '2027-02-03' })).json().statut).toBe('acceptee');
    expect((await req('POST', '/api/mes-absences', cookies.OP!, { type: 'conges', debut: '2027-02-03', fin: '2027-02-04' })).json().statut).toBe('acceptee');

    const cd = (await req('POST', '/api/mes-absences', cookies.CD!, { type: 'conges', debut: '2027-02-04', fin: '2027-02-08' })).json();
    expect(cd).toMatchObject({ statut: 'demandee', quotaAtteint: ['2027-02-04', '2027-02-05'] });
    // Jamais les collègues en congés : seulement les dates où le quota est atteint.
    expect(Object.keys(cd).sort()).toEqual(['debut', 'fin', 'id', 'quotaAtteint', 'statut', 'type']);

    const aTraiter = (await req('GET', '/api/a-traiter', admin)).json();
    expect(aTraiter.congesDemandes).toEqual([expect.objectContaining({
      id: cd.id, agentId: ids.CD, depassements: [
        { date: '2027-02-04', quota: 1, deja: [ids.AB] }, { date: '2027-02-05', quota: 1, deja: [ids.AB] },
      ],
    })]);
    // En attente : ne compte pas encore pour les règles.
    expect((await req('POST', `/api/indisponibilites/${cd.id}/accepter`, admin)).json().statut).toBe('acceptee');
    expect((await req('POST', `/api/indisponibilites/${cd.id}/refuser`, admin)).statusCode).toBe(409);

    const gh = (await req('POST', '/api/mes-absences', cookies.GH!, { type: 'conges', debut: '2027-02-02', fin: '2027-02-02' })).json();
    expect((await req('POST', `/api/indisponibilites/${gh.id}/refuser`, admin)).json().statut).toBe('refusee');
    expect((await req('GET', '/api/mes-absences', cookies.GH!)).json()[0].statut).toBe('refusee');
  });

  it('l’agent retire ses absences à venir, pas celles des autres', async () => {
    const r = (await req('POST', '/api/mes-absences', cookies.AB!, { type: 'conges', debut: '2027-02-01', fin: '2027-02-05' })).json();
    expect((await req('DELETE', `/api/mes-absences/${r.id}`, cookies.CD!)).statusCode).toBe(404);
    expect((await req('DELETE', `/api/mes-absences/${r.id}`, cookies.AB!)).statusCode).toBe(200);
  });

  it('signale un brouillon généré avant une nouvelle absence sur ses dates', async () => {
    const p = (await req('POST', '/api/periodes', admin, { debut: '2027-03-01', semaines: 2 })).json();
    await req('POST', '/api/mes-absences', cookies.UV!, { type: 'indispo', debut: '2027-03-03', fin: '2027-03-03' });
    expect((await req('GET', '/api/a-traiter', admin)).json().brouillonsARevoir).toEqual([
      expect.objectContaining({ periodeId: p.periode.id, absences: [expect.objectContaining({ agentId: ids.UV })] }),
    ]);
    await req('POST', `/api/periodes/${p.periode.id}/regenerer`, admin, {});
    expect((await req('GET', '/api/a-traiter', admin)).json().brouillonsARevoir).toEqual([]);
  });
});
