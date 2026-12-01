import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { construireApp } from '../src/app';
import { creerAdmin } from '../src/comptes';
import { migrer, ouvrirBase } from '../src/db';

// Huit comptes, chacun créé, connecté et changé de mot de passe : scrypt est lent exprès.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 180_000 });

let app: FastifyInstance;
let admin: string;
const ids: Record<string, string> = {};
const cookies: Record<string, string> = {};

const EQUIPE: [string, string][] = [
  ['AB', 'Valence'], ['CD', 'Valence'], ['EF', 'Valence'], ['GH', 'Valence'],
  ['OP', 'Montélimar'], ['QR', 'Montélimar'], ['UV', 'Romans'], ['WX', 'Romans'],
];

type Bloc = { id: string; type: string; debut: string; titulaireId: string; renfortId: string | null };
let blocs: Bloc[];

async function connecter(identifiant: string, motDePasse: string) {
  const r = await app.inject({ method: 'POST', url: '/api/connexion', payload: { identifiant, motDePasse } });
  return `permdps_session=${r.cookies.find((c) => c.name === 'permdps_session')!.value}`;
}

const req = (methode: 'GET' | 'POST', url: string, cookie: string, payload?: object) =>
  app.inject({ method: methode, url, headers: { cookie }, ...(payload && { payload }) });

beforeEach(async () => {
  const db = await ouvrirBase(':memory:');
  await migrer(db);
  const provisoire = await creerAdmin(db, { identifiant: 'chef.service', initiales: 'ZA', ville: 'Valence' });
  app = await construireApp({ db });
  admin = await connecter('chef.service', provisoire);
  await req('POST', '/api/mot-de-passe', admin, { ancien: provisoire, nouveau: 'Planning#Nuit2027' });
  for (const [initiales, ville] of EQUIPE) {
    const r = await req('POST', '/api/agents', admin, { identifiant: `${initiales.toLowerCase()}.test1`, initiales, ville, couleur: '#1D4ED8', role: 'agent' });
    ids[initiales] = String(r.json().agent.id);
    const c = await connecter(`${initiales.toLowerCase()}.test1`, r.json().motDePasseProvisoire);
    await req('POST', '/api/mot-de-passe', c, { ancien: r.json().motDePasseProvisoire, nouveau: 'Agent#Echange2027' });
    cookies[initiales] = c;
  }
  const p = (await req('POST', '/api/periodes', admin, { debut: '2027-01-04', semaines: 3 })).json();
  blocs = p.blocs;
  await req('POST', `/api/periodes/${p.periode.id}/publier`, admin);
});

const initiales = (id: string) => Object.keys(ids).find((k) => ids[k] === id)!;
/** Le titulaire du premier bloc semaine, et la nuit du mardi. */
function premiereNuit() {
  const b = blocs[0]!;
  return { bloc: b, cedant: initiales(b.titulaireId), demande: { type: 'nuit', blocId: b.id, date: '2027-01-05' } };
}

describe('échange d’une nuit', () => {
  it('A propose, B accepte, l’admin valide : la nuit change de main, le reste non', async () => {
    const { cedant, demande, bloc } = premiereNuit();
    const candidats: string[] = (await req('GET', `/api/echanges/candidats?type=nuit&blocId=${bloc.id}&date=2027-01-05`, cookies[cedant]!)).json();
    expect(candidats).not.toContain(ids.ZA);
    const preneur = initiales(candidats[0]!);

    const propose = await req('POST', '/api/echanges', cookies[cedant]!, { ...demande, versId: ids[preneur] });
    expect(propose.statusCode).toBe(201);
    expect(propose.json()).toMatchObject({ statut: 'attente_agent', deId: ids[cedant], versId: ids[preneur] });
    const id = propose.json().id;

    // Le preneur la voit, l'accepte ; elle passe chez l'admin.
    expect((await req('GET', '/api/echanges', cookies[preneur]!)).json()[0].id).toBe(id);
    expect((await req('POST', `/api/echanges/${id}/accepter`, cookies[preneur]!)).json().statut).toBe('attente_admin');
    expect((await req('GET', '/api/a-traiter', admin)).json().echanges.map((e: { id: number }) => e.id)).toEqual([id]);

    expect((await req('POST', `/api/echanges/${id}/valider`, admin)).json().statut).toBe('valide');
    const planning = (await req('GET', '/api/planning', cookies[cedant]!)).json();
    expect(planning.affectations).toEqual([
      { blocId: bloc.id, date: '2027-01-05', moment: 'nuit', role: 'titulaire', agentId: ids[preneur] },
    ]);
  });

  it('refuse un preneur inéligible, et un créneau déjà en cours d’échange', async () => {
    const { cedant, demande } = premiereNuit();
    expect((await req('POST', '/api/echanges', cookies[cedant]!, { ...demande, versId: ids.ZA })).statusCode).toBe(400);
    const voisin = initiales(blocs[1]!.titulaireId); // titulaire du week-end suivant
    expect((await req('POST', '/api/echanges', cookies[cedant]!, { ...demande, versId: ids[voisin] })).statusCode).toBe(400);

    const libres: string[] = (await req('GET', `/api/echanges/candidats?type=nuit&blocId=${demande.blocId}&date=2027-01-05`, cookies[cedant]!)).json();
    const p1 = await req('POST', '/api/echanges', cookies[cedant]!, { ...demande, versId: libres[0] });
    expect((await req('POST', '/api/echanges', cookies[cedant]!, { ...demande, versId: libres[1] })).statusCode).toBe(400);
    // Une fois annulée, la nuit peut être reproposée.
    expect((await req('POST', `/api/echanges/${p1.json().id}/annuler`, cookies[cedant]!)).json().statut).toBe('annule');
    expect((await req('POST', '/api/echanges', cookies[cedant]!, { ...demande, versId: libres[1] })).statusCode).toBe(201);
  });

  it('seul le collègue sollicité répond ; il peut refuser', async () => {
    const { cedant, demande } = premiereNuit();
    const libres: string[] = (await req('GET', `/api/echanges/candidats?type=nuit&blocId=${demande.blocId}&date=2027-01-05`, cookies[cedant]!)).json();
    const id = (await req('POST', '/api/echanges', cookies[cedant]!, { ...demande, versId: libres[0] })).json().id;
    expect((await req('POST', `/api/echanges/${id}/accepter`, cookies[cedant]!)).statusCode).toBe(404);
    expect((await req('POST', `/api/echanges/${id}/refuser`, cookies[initiales(libres[0]!)]!)).json().statut).toBe('refuse_agent');
  });

  it('revérifie les règles à la validation : une indisponibilité survenue entre-temps bloque', async () => {
    const { cedant, demande } = premiereNuit();
    const libres: string[] = (await req('GET', `/api/echanges/candidats?type=nuit&blocId=${demande.blocId}&date=2027-01-05`, cookies[cedant]!)).json();
    const preneur = initiales(libres[0]!);
    const id = (await req('POST', '/api/echanges', cookies[cedant]!, { ...demande, versId: ids[preneur] })).json().id;
    await req('POST', `/api/echanges/${id}/accepter`, cookies[preneur]!);
    await req('POST', `/api/agents/${ids[preneur]}/indisponibilites`, admin, { debut: '2027-01-05', fin: '2027-01-05' });
    const r = await req('POST', `/api/echanges/${id}/valider`, admin);
    expect(r.statusCode).toBe(409);
    expect((await req('POST', `/api/echanges/${id}/rejeter`, admin)).json().statut).toBe('refuse_admin');
  });
});

describe('échange d’une journée ou d’un bloc', () => {
  it('une journée de titulaire ne va qu’à un agent de la même ville', async () => {
    const b = blocs[0]!;
    const cedant = initiales(b.titulaireId);
    const ville = EQUIPE.find(([i]) => i === cedant)![1];
    const candidats: string[] = (await req('GET', `/api/echanges/candidats?type=jour&blocId=${b.id}&date=2027-01-05`, cookies[cedant]!)).json();
    expect(candidats.length).toBeGreaterThan(0);
    expect(candidats.every((id) => EQUIPE.find(([i]) => ids[i] === id)![1] === ville)).toBe(true);
  });

  it('le bloc entier passe au preneur une fois validé', async () => {
    const b = blocs[0]!;
    const cedant = initiales(b.titulaireId);
    const candidats: string[] = (await req('GET', `/api/echanges/candidats?type=bloc&blocId=${b.id}`, cookies[cedant]!)).json();
    const preneur = initiales(candidats[0]!);
    const id = (await req('POST', '/api/echanges', cookies[cedant]!, { type: 'bloc', blocId: b.id, versId: ids[preneur] })).json().id;
    await req('POST', `/api/echanges/${id}/accepter`, cookies[preneur]!);
    await req('POST', `/api/echanges/${id}/valider`, admin);
    const { affectations } = (await req('GET', '/api/planning', cookies[preneur]!)).json();
    expect(affectations).toHaveLength(8); // 4 jours + 4 nuits
    expect(affectations.every((a: { agentId: string }) => a.agentId === ids[preneur])).toBe(true);
  });

  it('rien d’échangeable dans un brouillon', async () => {
    const p = (await req('POST', '/api/periodes', admin, { debut: '2027-01-25', semaines: 1 })).json();
    const b = p.blocs[0];
    const r = await req('GET', `/api/echanges/candidats?type=bloc&blocId=${b.id}`, cookies[initiales(b.titulaireId)]!);
    expect(r.statusCode).toBe(400);
  });
});
