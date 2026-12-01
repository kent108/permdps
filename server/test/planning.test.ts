import { beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { construireApp } from '../src/app';
import { creerAdmin } from '../src/comptes';
import { migrer, ouvrirBase } from '../src/db';

let app: FastifyInstance;
let cookie: string;
const ids: Record<string, string> = {};

const EQUIPE: [string, string][] = [
  ['AB', 'Valence'], ['CD', 'Valence'], ['EF', 'Valence'], ['GH', 'Valence'],
  ['OP', 'Montélimar'], ['QR', 'Montélimar'], ['UV', 'Romans'], ['WX', 'Romans'],
];

beforeEach(async () => {
  const db = await ouvrirBase(':memory:');
  await migrer(db);
  const provisoire = await creerAdmin(db, { identifiant: 'chef.service', initiales: 'ZA', ville: 'Valence' });
  app = await construireApp({ db });
  const r = await app.inject({ method: 'POST', url: '/api/connexion', payload: { identifiant: 'chef.service', motDePasse: provisoire } });
  cookie = `permdps_session=${r.cookies.find((c) => c.name === 'permdps_session')!.value}`;
  await app.inject({ method: 'POST', url: '/api/mot-de-passe', headers: { cookie }, payload: { ancien: provisoire, nouveau: 'Planning#Nuit2027' } });
  ids.ZA = String((await app.inject({ method: 'GET', url: '/api/moi', headers: { cookie } })).json().id);
  for (const [initiales, ville] of EQUIPE) {
    const cree = await post('/api/agents', { identifiant: `${initiales.toLowerCase()}.test1`, initiales, ville, couleur: '#1D4ED8', role: 'agent' });
    ids[initiales] = String(cree.json().agent.id);
  }
});

const post = (url: string, payload?: object) => app.inject({ method: 'POST', url, headers: { cookie }, ...(payload && { payload }) });
const patch = (url: string, payload: object) => app.inject({ method: 'PATCH', url, headers: { cookie }, payload });
const get = (url: string) => app.inject({ method: 'GET', url, headers: { cookie } });

describe('brouillon d’une période', () => {
  it('génère tous les blocs, sans l’admin', async () => {
    const r = await post('/api/periodes', { debut: '2027-01-04', semaines: 4 });
    expect(r.statusCode).toBe(201);
    const { periode, blocs } = r.json();
    expect(periode).toMatchObject({ debut: '2027-01-04', fin: '2027-01-31', statut: 'brouillon' });
    expect(blocs).toHaveLength(8);
    expect(blocs.every((b: { titulaireId: string | null }) => b.titulaireId && b.titulaireId !== ids.ZA)).toBe(true);
  });

  it('refuse un début qui n’est pas un lundi, ou une période qui en chevauche une autre', async () => {
    expect((await post('/api/periodes', { debut: '2027-01-05', semaines: 4 })).statusCode).toBe(400);
    await post('/api/periodes', { debut: '2027-01-04', semaines: 4 });
    expect((await post('/api/periodes', { debut: '2027-01-25', semaines: 4 })).statusCode).toBe(409);
    expect((await post('/api/periodes', { debut: '2027-02-01', semaines: 4 })).statusCode).toBe(201);
  });

  it('n’enchaîne pas sur le dernier week-end de la période précédente', async () => {
    const p1 = (await post('/api/periodes', { debut: '2027-01-04', semaines: 2 })).json();
    const dernier = p1.blocs.at(-1);
    const p2 = (await post('/api/periodes', { debut: '2027-01-18', semaines: 2 })).json();
    const premier = p2.blocs[0];
    expect([premier.titulaireId, premier.renfortId]).not.toContain(dernier.titulaireId);
    expect(p2.voisins.map((b: { id: string }) => b.id)).toEqual([dernier.id]);
  });

  it('permet à l’admin de se placer, mais refuse un choix contraire aux règles', async () => {
    const { blocs } = (await post('/api/periodes', { debut: '2027-01-04', semaines: 2 })).json();
    const [s1, w1] = blocs;
    expect((await patch(`/api/blocs/${w1.id}`, { titulaireId: s1.titulaireId })).statusCode).toBe(400);
    const r = await patch(`/api/blocs/${w1.id}`, { titulaireId: ids.ZA, renfortId: null, nuitId: null });
    expect(r.statusCode).toBe(200);
    expect(r.json().titulaireId).toBe(ids.ZA);
    // Titulaire de Romans : il faut un renfort de Valence, pas de Montélimar.
    const s2 = blocs[2];
    const voisins = new Set([w1, blocs[3]].flatMap((b: { titulaireId: string; renfortId: string }) => [b.titulaireId, b.renfortId]));
    voisins.add(ids.ZA!);
    const romans = ['UV', 'WX'].map((i) => ids[i]!).find((x) => !voisins.has(x))!;
    const valence = ['AB', 'CD', 'EF', 'GH'].map((i) => ids[i]!).find((x) => !voisins.has(x))!;
    expect((await patch(`/api/blocs/${s2.id}`, { titulaireId: romans, renfortId: ids.OP })).statusCode).toBe(400);
    expect((await patch(`/api/blocs/${s2.id}`, { titulaireId: romans, renfortId: valence })).statusCode).toBe(200);
  });

  it('renfort à Valence jour par jour : généré, modifiable et relu tel quel', async () => {
    const { periode, blocs } = (await post('/api/periodes', { debut: '2027-01-04', semaines: 6 })).json();
    const valence = ['AB', 'CD', 'EF', 'GH'].map((i) => ids[i]!);
    // La génération met une personne de Valence par jour quand le titulaire n'en est pas.
    const s = blocs.find((b: { type: string; titulaireId: string }) => b.type === 'semaine' && !valence.includes(b.titulaireId));
    expect(s.renfortIds).toHaveLength(4);
    expect(s.renfortIds.every((x: string) => valence.includes(x))).toBe(true);
    expect(new Set(s.renfortIds).size).toBe(4);
    // L'admin change deux jours ; un agent d'une autre ville est refusé.
    const jours = [valence[0], valence[0], null, valence[1]];
    expect((await patch(`/api/blocs/${s.id}`, { renfortIds: [ids.OP, null, null, null] })).statusCode).toBe(400);
    expect((await patch(`/api/blocs/${s.id}`, { renfortIds: jours })).statusCode).toBe(200);
    const relu = (await get(`/api/periodes/${periode.id}`)).json().blocs.find((b: { id: string }) => b.id === s.id);
    expect(relu.renfortIds).toEqual(jours);
    // Le jour laissé vide est à pourvoir.
    expect((await get('/api/periodes')).json().find((x: { id: number }) => x.id === periode.id).creneauxAPourvoir).toBe(1);
  });

  it('titulaire de jour seulement hors Valence : la nuit va au renfort du jour', async () => {
    // Tous les agents hors Valence passent « jour uniquement » : leurs blocs semaine ont des nuits au renfort.
    const valence = ['AB', 'CD', 'EF', 'GH'].map((i) => ids[i]!);
    for (const [initiales, ville] of EQUIPE) {
      if (ville !== 'Valence') await post(`/api/agents/${ids[initiales]}/aptitudes`, { niveau: 'jour', debut: '2027-01-01', fin: null });
    }
    const { periode, blocs } = (await post('/api/periodes', { debut: '2027-01-04', semaines: 6 })).json();
    const s = blocs.find((b: { type: string; titulaireId: string }) => b.type === 'semaine' && !valence.includes(b.titulaireId));
    expect(s.nuitsAuRenfort).toBe(true);
    expect(s.nuitId).toBeNull();
    const relu = (await get(`/api/periodes/${periode.id}`)).json().blocs.find((b: { id: string }) => b.id === s.id);
    expect(relu.nuitsAuRenfort).toBe(true);
    expect(relu.renfortIds).toEqual(s.renfortIds);
    // Sans la règle, le titulaire ne peut pas tenir ses nuits : refusé.
    expect((await patch(`/api/blocs/${s.id}`, { nuitsAuRenfort: false })).statusCode).toBe(400);
    // Avec un titulaire de Valence, il n'y a pas de renfort : la règle est retirée d'office.
    const autre = valence.find((x) => !blocs.some((b: { debut: string; titulaireId: string }) => Math.abs(Date.parse(b.debut) - Date.parse(s.debut)) < 6 * 864e5 && b.titulaireId === x))!;
    const r = await patch(`/api/blocs/${s.id}`, { titulaireId: autre, renfortIds: null, nuitsAuRenfort: true });
    expect(r.statusCode).toBe(200);
    expect(r.json().nuitsAuRenfort).toBe(false);
  });

  it('laisse un bloc à pourvoir et le compte', async () => {
    const { periode, blocs } = (await post('/api/periodes', { debut: '2027-01-04', semaines: 1 })).json();
    await patch(`/api/blocs/${blocs[0].id}`, { titulaireId: null, renfortId: null });
    const liste = (await get('/api/periodes')).json();
    expect(liste.find((p: { id: number }) => p.id === periode.id).creneauxAPourvoir).toBe(8);
  });

  it('publie, puis interdit de supprimer ; un brouillon se supprime', async () => {
    const a = (await post('/api/periodes', { debut: '2027-01-04', semaines: 1 })).json().periode;
    const b = (await post('/api/periodes', { debut: '2027-01-11', semaines: 1 })).json().periode;
    expect((await post(`/api/periodes/${a.id}/publier`)).json().periode.statut).toBe('publiee');
    expect((await app.inject({ method: 'DELETE', url: `/api/periodes/${a.id}`, headers: { cookie } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'DELETE', url: `/api/periodes/${b.id}`, headers: { cookie } })).statusCode).toBe(200);
    expect((await get('/api/periodes')).json()).toHaveLength(1);
    // Publié : seulement avec la confirmation tapée.
    expect((await app.inject({ method: 'DELETE', url: `/api/periodes/${a.id}?confirmation=SUPPRIMER`, headers: { cookie } })).statusCode).toBe(200);
    expect((await get('/api/periodes')).json()).toHaveLength(0);
  });

  it('montre aux agents le planning publié, jamais un brouillon', async () => {
    const reinit = await post(`/api/agents/${ids.AB}/reinitialiser`);
    const provisoire = reinit.json().motDePasseProvisoire;
    const r = await app.inject({ method: 'POST', url: '/api/connexion', payload: { identifiant: 'ab.test1', motDePasse: provisoire } });
    const agent = `permdps_session=${r.cookies.find((c) => c.name === 'permdps_session')!.value}`;
    const voir = () => app.inject({ method: 'GET', url: '/api/planning', headers: { cookie: agent } });
    // Mot de passe provisoire : rien avant de l'avoir changé.
    expect((await voir()).statusCode).toBe(403);
    await app.inject({ method: 'POST', url: '/api/mot-de-passe', headers: { cookie: agent }, payload: { ancien: provisoire, nouveau: 'Agent#Valence2027' } });

    const p = (await post('/api/periodes', { debut: '2027-01-04', semaines: 2 })).json().periode;
    expect((await voir()).json().blocs).toEqual([]);
    await post(`/api/periodes/${p.id}/publier`);
    const vu = (await voir()).json();
    expect(vu.blocs).toHaveLength(4);
    expect(vu.periodes).toEqual([{ debut: '2027-01-04', fin: '2027-01-17' }]);
    expect(vu.agents.find((a: { id: string }) => a.id === ids.AB)).toEqual(
      { id: ids.AB, initiales: 'AB', ville: 'Valence', couleur: '#1D4ED8', role: 'agent', rotation: true });
    // Les routes de l'admin restent fermées à l'agent.
    expect((await app.inject({ method: 'GET', url: '/api/periodes', headers: { cookie: agent } })).statusCode).toBe(403);
  });

  it('est réservé à l’administrateur', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/periodes' })).statusCode).toBe(401);
  });
});

describe('un seul créneau', () => {
  const put = (payload: object) => app.inject({ method: 'PUT', url: '/api/creneaux', headers: { cookie }, payload });

  it('l’admin change une nuit, la laisse à pourvoir, puis la rend au titulaire', async () => {
    const { periode, blocs } = (await post('/api/periodes', { debut: '2027-01-04', semaines: 2 })).json();
    const s1 = blocs[0];
    const nuit = { blocId: s1.id, date: '2027-01-05', moment: 'nuit', role: 'titulaire' };

    // Le titulaire du week-end voisin ne peut pas la prendre ; l'admin, oui.
    expect((await put({ ...nuit, agentId: blocs[1].titulaireId })).statusCode).toBe(400);
    const r = await put({ ...nuit, agentId: ids.ZA });
    expect(r.statusCode).toBe(200);
    expect(r.json().affectations).toEqual([{ ...nuit, agentId: ids.ZA }]);

    // À pourvoir : compté dans la liste des périodes.
    await put({ ...nuit, agentId: null });
    expect((await get('/api/periodes')).json().find((p: { id: number }) => p.id === periode.id).creneauxAPourvoir).toBe(1);

    // Rendre la nuit au titulaire efface la modification.
    expect((await put({ ...nuit, agentId: s1.titulaireId })).json().affectations).toEqual([]);
  });

  it('changer le titulaire du bloc abandonne les créneaux modifiés un par un', async () => {
    const { blocs } = (await post('/api/periodes', { debut: '2027-01-04', semaines: 2 })).json();
    const s1 = blocs[0];
    await put({ blocId: s1.id, date: '2027-01-05', moment: 'nuit', role: 'titulaire', agentId: ids.ZA });
    const voisins = new Set([blocs[1].titulaireId, blocs[1].renfortId, s1.titulaireId, ids.ZA]);
    const autre = ['AB', 'CD', 'EF', 'GH'].map((i) => ids[i]!).find((x) => !voisins.has(x))!;
    expect((await patch(`/api/blocs/${s1.id}`, { titulaireId: autre, renfortId: null })).statusCode).toBe(200);
    expect((await get(`/api/periodes/${s1.periodeId}`)).json().affectations).toEqual([]);
  });
});

describe('régénérer une période', () => {
  const lundi = (decalageSemaines: number) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + decalageSemaines * 7);
    return d.toISOString().slice(0, 10);
  };

  it('une période publiée à venir : tout est recalculé avec les agents actuels, et repasse en brouillon', async () => {
    const { periode, blocs } = (await post('/api/periodes', { debut: '2027-01-04', semaines: 2 })).json();
    await post(`/api/periodes/${periode.id}/publier`);
    // Une nuit modifiée à la main disparaît avec l'ancien calcul.
    await app.inject({ method: 'PUT', url: '/api/creneaux', headers: { cookie }, payload: { blocId: blocs[0].id, date: '2027-01-05', moment: 'nuit', role: 'titulaire', agentId: ids.ZA } });
    // Un agent passe « aucune astreinte » : il ne doit plus apparaître.
    const exclu = blocs[0].titulaireId;
    await post(`/api/agents/${exclu}/aptitudes`, { niveau: 'aucune', debut: '2027-01-01', fin: null });

    const r = await post(`/api/periodes/${periode.id}/regenerer`, { nuitsDelegueesA: null });
    expect(r.statusCode).toBe(200);
    const d = r.json();
    expect(d.periode.statut).toBe('brouillon');
    expect(d.blocs).toHaveLength(4);
    expect(d.affectations).toEqual([]);
    expect(d.blocs.some((b: { titulaireId: string; renfortId: string }) => [b.titulaireId, b.renfortId].includes(exclu))).toBe(false);
    // Les agents ne la voient plus jusqu'à la republication.
    const planning = (await get('/api/planning')).json();
    expect(planning.blocs).toEqual([]);
  });

  it('garde les semaines déjà commencées', async () => {
    const debut = lundi(-1);
    const { periode, blocs } = (await post('/api/periodes', { debut, semaines: 3 })).json();
    const r = (await post(`/api/periodes/${periode.id}/regenerer`, {})).json();
    const debuts = r.blocs.map((b: { debut: string }) => b.debut).sort();
    expect(debuts).toEqual(blocs.map((b: { debut: string }) => b.debut).sort());
    // Les blocs des deux semaines commencées gardent leur identifiant ; les autres sont nouveaux.
    const anciens = new Set(blocs.map((b: { id: string }) => b.id));
    const gardes = r.blocs.filter((b: { id: string }) => anciens.has(b.id)).map((b: { debut: string }) => b.debut);
    expect(gardes.every((x: string) => x < lundi(1))).toBe(true);
    expect(gardes).toHaveLength(4);
  });

  it('refuse quand toutes les semaines ont commencé', async () => {
    const { periode } = (await post('/api/periodes', { debut: lundi(-2), semaines: 1 })).json();
    expect((await post(`/api/periodes/${periode.id}/regenerer`, {})).statusCode).toBe(409);
  });
});

describe('alternance', () => {
  it('la génération n’utilise pas l’agent les semaines exclues', async () => {
    expect((await post(`/api/agents/${ids.AB}/alternances`, { parite: 'deux', blocs: 'tous', debut: '2027-01-01' })).statusCode).toBe(400);
    const r = await post(`/api/agents/${ids.AB}/alternances`, { parite: 'paire', blocs: 'tous', debut: '2027-01-01', fin: null });
    expect(r.statusCode).toBe(201);
    expect((await get('/api/disponibilites')).json().alternances).toEqual([
      { id: r.json().id, agentId: Number(ids.AB), parite: 'paire', blocs: 'tous', debut: '2027-01-01', fin: null },
    ]);
    // Semaines 1 à 6 de 2027 : AB n'apparaît que les semaines impaires (1, 3, 5).
    const { blocs } = (await post('/api/periodes', { debut: '2027-01-04', semaines: 6 })).json();
    const avecAB = blocs.filter((b: { titulaireId: string; renfortId: string }) => [b.titulaireId, b.renfortId].includes(ids.AB!));
    expect(avecAB.length).toBeGreaterThan(0);
    const semaine = (d: string) => Math.floor((Date.parse(d) - Date.parse('2027-01-04')) / (7 * 86_400_000)) + 1;
    expect(avecAB.every((b: { debut: string }) => semaine(b.debut) % 2 === 1)).toBe(true);

    expect((await app.inject({ method: 'DELETE', url: `/api/alternances/${r.json().id}`, headers: { cookie } })).statusCode).toBe(200);
  });
});

describe('équité et reprise du tableur', () => {
  const put = (url: string, payload: object) => app.inject({ method: 'PUT', url, headers: { cookie }, payload });

  it('enregistre la reprise, la vérifie, et en tient compte à la génération', async () => {
    const lignes = ['AB', 'CD', 'EF', 'GH', 'OP', 'QR', 'UV', 'WX'].map((i) => ({
      agentId: ids[i], nuits: i === 'AB' ? 60 : 20, nuitsWeekendFerie: 5, jours: 20, renforts: 0,
    }));
    expect((await put('/api/reprises', { au: '2026-12-31', lignes: [{ ...lignes[0], nuitsWeekendFerie: 99 }] })).statusCode).toBe(400);
    expect((await put('/api/reprises', { au: '2026-12-31', lignes })).statusCode).toBe(200);
    expect((await get('/api/reprises')).json().lignes).toHaveLength(8);

    // AB a 40 nuits de semaine d'avance (week-ends à égalité) : aucun bloc semaine pour lui.
    const { periode, blocs } = (await post('/api/periodes', { debut: '2027-01-04', semaines: 2 })).json();
    expect(blocs.filter((b: { type: string }) => b.type === 'semaine').map((b: { titulaireId: string }) => b.titulaireId)).not.toContain(ids.AB);

    await post(`/api/periodes/${periode.id}/publier`);
    const eq = (await get('/api/equite')).json();
    expect(eq).toMatchObject({ debut: '2027-01-01', fin: '2027-01-17', repriseAu: '2026-12-31' });
    const ab = eq.lignes.find((l: { agentId: string }) => l.agentId === ids.AB);
    expect(ab.reprise).toMatchObject({ nuits: 60, jours: 20 });
    expect(ab.fait.jours).toBeGreaterThanOrEqual(0);
    expect(ab.ecart.nuits).toBeGreaterThan(30);
    expect(eq.lignes.find((l: { agentId: string }) => l.agentId === ids.ZA).ecart).toBeNull();
  });

  it('un brouillon n’entre dans le bilan que sur demande', async () => {
    await post('/api/periodes', { debut: '2027-01-04', semaines: 1 });
    expect((await get('/api/equite')).json().lignes).toEqual([]);
    const r = (await get('/api/equite?brouillons=1')).json();
    expect(r.lignes.reduce((s: number, l: { fait: { nuits: number } }) => s + l.fait.nuits, 0)).toBe(7);
  });
});

describe('admin dans la rotation', () => {
  it('un admin hors rotation par défaut ; dans la rotation, il est placé, a ses pages d’agent et peut recevoir un échange', async () => {
    expect((await get('/api/moi')).json().rotation).toBe(false);
    const r = await post('/api/agents', { identifiant: 'ad.test1', initiales: 'AD', ville: 'Valence', couleur: '#334155', role: 'admin', rotation: true });
    expect(r.json().agent).toMatchObject({ role: 'admin', rotation: true });
    const ad = String(r.json().agent.id);
    const sansCase = (await post('/api/agents', { identifiant: 'ae.test1', initiales: 'AE', ville: 'Valence', couleur: '#334156', role: 'admin' })).json();
    expect(sansCase.agent.rotation).toBe(false);

    const { periode, blocs } = (await post('/api/periodes', { debut: '2027-01-04', semaines: 13 })).json();
    expect(blocs.some((b: { titulaireId: string }) => b.titulaireId === ad)).toBe(true);
    expect(blocs.some((b: { titulaireId: string; renfortId: string }) => [b.titulaireId, b.renfortId].includes(String(sansCase.agent.id)))).toBe(false);
    await post(`/api/periodes/${periode.id}/publier`);

    // L'admin de la rotation se connecte : ses pages d'agent répondent.
    const c = await app.inject({ method: 'POST', url: '/api/connexion', payload: { identifiant: 'ad.test1', motDePasse: r.json().motDePasseProvisoire } });
    const cookieAd = `permdps_session=${c.cookies.find((x) => x.name === 'permdps_session')!.value}`;
    await app.inject({ method: 'POST', url: '/api/mot-de-passe', headers: { cookie: cookieAd }, payload: { ancien: r.json().motDePasseProvisoire, nouveau: 'Admin#Rotation27' } });
    expect((await app.inject({ method: 'GET', url: '/api/mes-absences', headers: { cookie: cookieAd } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/echanges', headers: { cookie: cookieAd } })).statusCode).toBe(200);

    // Sa part d'équité est calculée comme pour les autres agents.
    const equite = (await get('/api/equite')).json();
    expect(equite.lignes.find((l: { agentId: string }) => l.agentId === ad).ecart).not.toBeNull();
  });
});
