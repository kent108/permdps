import { describe, expect, it } from 'vitest';
import {
  ajouterJours, agentsDuBloc, bilanEquite, compter, historiquePourGeneration, creneauxDuBloc, estFerie, genererBrouillon, nuitsAttendues,
  exclusParAlternance, joursOuvresDuBloc, numeroSemaine, peutAssurer, peutEtreTitulaire, problemesBloc, renfortsDuBloc, type Bloc,
} from '../src';
import { AGENTS, agent, contexte } from './fixtures';

function verifierRegles(blocs: Bloc[], ctx = contexte()) {
  blocs.forEach((b, i) => {
    expect(b.titulaireId, `titulaire du bloc ${b.id}`).not.toBeNull();
    const t = agent(b.titulaireId!);
    expect(peutEtreTitulaire(ctx, t, b)).toBe(true);
    // Un renfort de Valence chaque jour ouvré si le titulaire n'en est pas, aucun sinon.
    for (const id of renfortsDuBloc(b)) {
      expect(!!id, `renfort du bloc ${b.id}`).toBe(t.ville !== 'Valence');
      if (id) expect(agent(id).ville).toBe('Valence');
    }
    const precedent = blocs[i - 1];
    if (precedent) {
      const avant = agentsDuBloc(precedent);
      agentsDuBloc(b).forEach((id) => expect(avant.has(id), `${id} enchaîne sur ${b.id}`).toBe(false));
    }
  });
}

describe('génération d’un brouillon', () => {
  const opts = { debut: '2027-01-04', semaines: 13 };

  it('respecte les règles sur un trimestre', () => {
    const blocs = genererBrouillon(contexte(), opts);
    expect(blocs).toHaveLength(26);
    verifierRegles(blocs);
  });

  it('n’affecte jamais l’administrateur', () => {
    const blocs = genererBrouillon(contexte(), opts);
    expect(blocs.some((b) => b.titulaireId === 'ZA' || renfortsDuBloc(b).includes('ZA'))).toBe(false);
  });

  it('équilibre séparément les semaines et les week-ends', () => {
    const blocs = genererBrouillon(contexte(), opts);
    for (const type of ['semaine', 'weekend'] as const) {
      const n = new Map<string, number>();
      blocs.filter((b) => b.type === type).forEach((b) => n.set(b.titulaireId!, (n.get(b.titulaireId!) ?? 0) + 1));
      const valeurs = AGENTS.filter((a) => a.role === 'agent').map((a) => n.get(a.id) ?? 0);
      // L'espacement des villes peut décaler d'un bloc.
      expect(Math.max(...valeurs) - Math.min(...valeurs), type).toBeLessThanOrEqual(2);
    }
  });

  it('une ville autre que Valence ne tient pas deux blocs de suite, ni deux semaines ou week-ends consécutifs', () => {
    const blocs = genererBrouillon(contexte(), opts);
    const ville = (b: Bloc) => agent(b.titulaireId!).ville;
    blocs.forEach((b, i) => {
      if (ville(b) === 'Valence') return;
      if (i >= 1) expect(ville(blocs[i - 1]!), b.id).not.toBe(ville(b));
      if (i >= 2) expect(ville(blocs[i - 2]!), b.id).not.toBe(ville(b));
    });
  });

  it('tient compte des restrictions et indisponibilités, puis les oublie quand elles finissent', () => {
    const ctx = contexte({
      aptitudes: [
        { agentId: 'UV', niveau: 'jour', debut: '2026-09-01' },
        { agentId: 'WX', niveau: 'aucune', debut: '2026-10-01', fin: '2027-02-14' },
      ],
      indisponibilites: [{ agentId: 'YZ', debut: '2026-10-26' }],
    });
    const blocs = genererBrouillon(ctx, opts);
    verifierRegles(blocs, ctx);
    const titulaires = (avant: boolean) => blocs.filter((b) => (b.debut < '2027-02-15') === avant).map((b) => b.titulaireId);
    expect(titulaires(true)).not.toContain('WX');
    expect(titulaires(false)).toContain('WX');
    // UV, apte de jour seulement, peut être titulaire : ses nuits vont à quelqu'un d'autre.
    const deUV = blocs.filter((b) => b.titulaireId === 'UV');
    expect(deUV.length).toBeGreaterThan(0);
    deUV.flatMap((b) => creneauxDuBloc(b, AGENTS)).filter((c) => c.moment === 'nuit').forEach((c) => {
      expect(c.agentId).not.toBeNull();
      expect(c.agentId).not.toBe('UV');
    });
    expect(blocs.map((b) => b.titulaireId)).not.toContain('YZ');
  });

  it('un agent apte de jour seulement tient semaines et week-ends, ses nuits vont à d’autres', () => {
    const ctx = contexte({ aptitudes: [{ agentId: 'UV', niveau: 'jour', debut: '2026-09-01' }] });
    const blocs = genererBrouillon(ctx, { ...opts, nuitsDelegueesA: 'ZA' });
    const deUV = blocs.filter((b) => b.titulaireId === 'UV');
    expect(deUV.some((b) => b.type === 'semaine')).toBe(true);
    expect(deUV.some((b) => b.type === 'weekend')).toBe(true);
    deUV.forEach((b) => {
      // UV est de Romans : chaque jour ouvré, le renfort à Valence du jour enchaîne sur la nuit.
      expect(b.nuitsAuRenfort).toBe(true);
      const nuits = creneauxDuBloc(b, AGENTS).filter((c) => c.moment === 'nuit').map((c) => c.agentId);
      const renforts = renfortsDuBloc(b);
      if (b.type === 'weekend') {
        // Vendredi : le renfort ; samedi et dimanche : la personne désignée.
        expect(b.nuitId).toBe('ZA');
        expect(nuits).toEqual([renforts[0], 'ZA', 'ZA']);
      } else {
        expect(b.nuitId).toBeNull();
        expect(nuits).toEqual(renforts);
        // Une personne différente chaque jour : personne ne sort de nuit pour reprendre un renfort.
        expect(new Set(nuits).size).toBe(4);
      }
      nuits.forEach((id, i) => expect(peutAssurer(ctx, agent(id!), { date: ajouterJours(b.debut, i), moment: 'nuit', couverture: 'toutes' })).toBe(true));
      expect(problemesBloc(ctx, b, blocs)).toEqual([]);
    });
    // Celui qui a fait la nuit du jeudi n'est ni de renfort ni titulaire le vendredi.
    blocs.forEach((b, i) => {
      const avant = blocs[i - 1];
      if (!avant?.nuitsAuRenfort || avant.type !== 'semaine') return;
      const jeudi = renfortsDuBloc(avant)[3];
      expect([b.titulaireId, renfortsDuBloc(b)[0]]).not.toContain(jeudi);
    });
    verifierRegles(blocs, ctx);
  });

  it('un agent de Valence apte de jour seulement n’a pas de renfort : quelqu’un prend toutes ses nuits', () => {
    const ctx = contexte({ aptitudes: [{ agentId: 'AB', niveau: 'jour', debut: '2026-09-01' }] });
    const blocs = genererBrouillon(ctx, { ...opts, nuitsDelegueesA: 'ZA' });
    const deAB = blocs.filter((b) => b.titulaireId === 'AB');
    expect(deAB.some((b) => b.type === 'semaine')).toBe(true);
    deAB.forEach((b) => {
      expect(b.nuitsAuRenfort).toBeUndefined();
      if (b.type === 'weekend') expect(b.nuitId).toBe('ZA');
      else expect(agent(b.nuitId!).rotation).toBe(true);
      expect(problemesBloc(ctx, b, blocs)).toEqual([]);
    });
  });

  it('sans personne désignée, un agent de jour seulement ne tient que des semaines', () => {
    const ctx = contexte({ aptitudes: [{ agentId: 'UV', niveau: 'jour', debut: '2026-09-01' }] });
    const blocs = genererBrouillon(ctx, opts);
    blocs.filter((b) => b.titulaireId === 'UV').forEach((b) => expect(b.type).toBe('semaine'));
  });

  it('les perms de jour à Valence sont tenues par des agents disponibles', () => {
    // Le trimestre va jusqu'au dimanche 4 avril : l'indisponibilité doit le couvrir en entier.
    const ctx = contexte({ indisponibilites: [{ agentId: 'CD', debut: '2027-01-01', fin: '2027-04-30' }] });
    const blocs = genererBrouillon(ctx, opts);
    expect(blocs.some((b) => renfortsDuBloc(b).includes('CD') || b.titulaireId === 'CD')).toBe(false);
    blocs.forEach((b) => renfortsDuBloc(b).forEach((id, i) => {
      if (id) expect(peutAssurer(ctx, agent(id), { date: joursOuvresDuBloc(b)[i]!, moment: 'jour', couverture: 'Valence' })).toBe(true);
    }));
  });

  it('renfort à Valence : une personne différente chaque jour de la semaine', () => {
    const blocs = genererBrouillon(contexte(), opts);
    let semainesAvecRenfort = 0;
    for (let i = 0; i < blocs.length; i += 2) {
      // Du lundi au vendredi : les 4 jours du bloc semaine et le vendredi du bloc week-end.
      const ids = [blocs[i]!, blocs[i + 1]!].flatMap((b) => renfortsDuBloc(b)).filter((id) => !!id);
      expect(new Set(ids).size, `semaine du ${blocs[i]!.debut}`).toBe(ids.length);
      if (ids.length >= 4) semainesAvecRenfort++;
    }
    expect(semainesAvecRenfort).toBeGreaterThan(0);
  });

  it('une journée de renfort ne bloque ni le bloc voisin ni l’espacement', () => {
    const blocs = genererBrouillon(contexte(), opts);
    // Sur un trimestre, au moins un agent tient un bloc juste avant ou après une semaine où il est de renfort.
    const voisin = blocs.some((b, i) => renfortsDuBloc(b).some((id) => !!id
      && [blocs[i - 1], blocs[i + 1]].some((v) => v?.titulaireId === id)));
    expect(voisin).toBe(true);
    // Mais jamais de renfort le matin où l'on sort de nuit.
    blocs.forEach((b, i) => {
      const veille = blocs[i - 1];
      if (veille) expect([veille.titulaireId, veille.nuitId]).not.toContain(renfortsDuBloc(b)[0] ?? 'personne');
    });
  });

  it('refuse une période qui ne commence pas un lundi', () => {
    expect(() => genererBrouillon(contexte(), { debut: '2027-01-05', semaines: 1 })).toThrow();
  });
});

describe('équité', () => {
  it('compte nuits, nuits de week-end et renforts, administrateur compris', () => {
    const blocs: Bloc[] = [
      { id: 's', type: 'semaine', debut: '2027-01-04', titulaireId: 'OP', renfortId: 'CD' },
      { id: 'w', type: 'weekend', debut: '2027-01-08', titulaireId: 'UV', renfortId: 'EF', nuitId: 'ZA' },
    ];
    const c = compter(blocs.flatMap((b) => creneauxDuBloc(b, AGENTS)));
    expect(c.get('OP')).toEqual({ nuits: 4, nuitsWeekendFerie: 0, jours: 4, renforts: 0 });
    expect(c.get('CD')).toEqual({ nuits: 0, nuitsWeekendFerie: 0, jours: 0, renforts: 4 });
    expect(c.get('UV')).toEqual({ nuits: 0, nuitsWeekendFerie: 0, jours: 3, renforts: 0 });
    expect(c.get('EF')).toEqual({ nuits: 0, nuitsWeekendFerie: 0, jours: 0, renforts: 1 });
    expect(c.get('ZA')).toEqual({ nuits: 3, nuitsWeekendFerie: 3, jours: 0, renforts: 0 });
  });

  it('l’attendu est proratisé : un arrêt le réduit', () => {
    const ctx = contexte({ indisponibilites: [{ agentId: 'AB', debut: '2027-01-01', fin: '2027-01-15' }] });
    const att = nuitsAttendues(ctx, 310, '2027-01-01', '2027-01-31');
    expect(att.get('AB')!).toBeLessThan(att.get('CD')!);
    expect(att.has('ZA')).toBe(false);
    const total = [...att.values()].reduce((s, x) => s + x, 0);
    expect(total).toBeCloseTo(310);
  });

  it('jours fériés, y compris ceux qui dépendent de Pâques', () => {
    expect(estFerie('2027-03-29')).toBe(true); // lundi de Pâques 2027
    expect(estFerie('2027-05-06')).toBe(true); // Ascension 2027
    expect(estFerie('2027-03-30')).toBe(false);
  });
});

describe('alternance (semaines paires ou impaires)', () => {
  it('numérote les semaines comme le calendrier', () => {
    expect(numeroSemaine('2026-11-09')).toBe(46);
    expect(numeroSemaine('2026-11-15')).toBe(46); // dimanche : même semaine
    expect(numeroSemaine('2027-01-04')).toBe(1);
    expect(numeroSemaine('2026-12-31')).toBe(53);
    expect(numeroSemaine('2021-01-03')).toBe(53); // dimanche rattaché à 2020
  });

  it('écarte l’agent des week-ends pairs seulement, à partir de sa date', () => {
    const ctx = contexte({ alternances: [{ agentId: 'AB', parite: 'paire', blocs: 'weekend', debut: '2026-11-16' }] });
    const blocs = genererBrouillon(ctx, { debut: '2026-11-02', semaines: 12 });
    const ab = blocs.filter((b) => [b.titulaireId, ...renfortsDuBloc(b)].includes('AB'));
    expect(ab.length).toBeGreaterThan(0);
    for (const b of ab) {
      const exclu = b.type === 'weekend' && numeroSemaine(b.debut) % 2 === 0 && b.debut >= '2026-11-16';
      expect(exclu, `AB sur ${b.id}`).toBe(false);
    }
    verifierRegles(blocs, ctx);
  });

  it('« tous » écarte semaine et week-end, y compris comme renfort', () => {
    const ctx = contexte({ alternances: ['CD', 'EF'].map((agentId) => ({ agentId, parite: 'impaire' as const, blocs: 'tous' as const, debut: '2026-01-01' })) });
    const blocs = genererBrouillon(ctx, { debut: '2026-11-02', semaines: 12 });
    for (const b of blocs.filter((x) => numeroSemaine(x.debut) % 2 === 1)) {
      expect([b.titulaireId, ...renfortsDuBloc(b)]).not.toContain('CD');
      expect([b.titulaireId, ...renfortsDuBloc(b)]).not.toContain('EF');
    }
    expect(exclusParAlternance(ctx, 'CD', { type: 'semaine', debut: '2026-11-09' })).toBe(false); // semaine 46
    expect(exclusParAlternance(ctx, 'CD', { type: 'weekend', debut: '2026-11-20' })).toBe(true); // semaine 47
  });
});

describe('bilan d’équité', () => {
  const blocs: Bloc[] = [
    { id: 's1', type: 'semaine', debut: '2027-01-04', titulaireId: 'OP', renfortId: 'CD' },
    { id: 'w1', type: 'weekend', debut: '2027-01-08', titulaireId: 'AB', renfortId: null },
    { id: 's2', type: 'semaine', debut: '2027-01-11', titulaireId: 'EF', renfortId: null },
    { id: 'w2', type: 'weekend', debut: '2027-01-15', titulaireId: 'ZA', renfortId: null },
  ];
  const creneaux = blocs.flatMap((b) => creneauxDuBloc(b, AGENTS));
  const ligne = (l: ReturnType<typeof bilanEquite>, id: string) => l.find((x) => x.agentId === id)!;

  it('les écarts des agents s’annulent ; l’admin compte pour lui, sans attendu', () => {
    const l = bilanEquite(contexte(), creneaux, '2027-01-04', '2027-01-17');
    expect(ligne(l, 'ZA')).toMatchObject({ fait: { nuits: 3 }, attendu: null, ecart: null });
    // 11 nuits faites par les agents, réparties sur 13 agents à égalité.
    expect(ligne(l, 'OP').attendu!.nuits).toBeCloseTo(11 / 13);
    expect(ligne(l, 'OP').ecart!.nuits).toBeCloseTo(4 - 11 / 13);
    const total = l.filter((x) => x.ecart).reduce((s, x) => s + x.ecart!.nuits, 0);
    expect(total).toBeCloseTo(0);
    // Renforts : agents de Valence seulement.
    expect(ligne(l, 'OP').ecart!.renforts).toBeNull();
    expect(ligne(l, 'CD').ecart!.renforts).toBeCloseTo(4 - 4 / 7);
  });

  it('un arrêt réduit l’attendu', () => {
    const ctx = contexte({ indisponibilites: [{ agentId: 'GH', debut: '2027-01-04', fin: '2027-01-17' }] });
    const l = bilanEquite(ctx, creneaux, '2027-01-04', '2027-01-17');
    expect(ligne(l, 'GH').attendu!.nuits).toBe(0);
    expect(ligne(l, 'GH').ecart!.nuits).toBe(0);
  });

  it('la reprise compte par rapport à la moyenne des agents repris', () => {
    const reprises = new Map([
      ['AB', { nuits: 30, nuitsWeekendFerie: 10, jours: 30, renforts: 0 }],
      ['CD', { nuits: 20, nuitsWeekendFerie: 6, jours: 20, renforts: 8 }],
    ]);
    const l = bilanEquite(contexte(), [], '2027-01-04', '2027-01-17', reprises);
    expect(ligne(l, 'AB').ecart!.nuits).toBe(5);
    expect(ligne(l, 'CD').ecart!.nuits).toBe(-5);
    expect(ligne(l, 'GH').ecart!.nuits).toBe(0); // pas de reprise : pas de retard
    expect(ligne(l, 'CD').ecart!.renforts).toBe(4);
    expect(ligne(l, 'AB').ecart!.jours).toBe(5);
  });

  it('les journées de titulaire sont comptées à part des nuits et des renforts', () => {
    const l = bilanEquite(contexte(), creneaux, '2027-01-04', '2027-01-17');
    // s1 : OP de jour à Montélimar (4) et CD en renfort (4) ; w1 : AB vendredi + samedi + dimanche (3).
    expect(ligne(l, 'OP').fait).toMatchObject({ nuits: 4, jours: 4, renforts: 0 });
    expect(ligne(l, 'CD').fait).toMatchObject({ nuits: 0, jours: 0, renforts: 4 });
    expect(ligne(l, 'AB').fait).toMatchObject({ nuits: 3, jours: 3 });
    // 11 journées faites par les agents (ZA en a 3 de plus, hors rotation), réparties sur 13.
    expect(ligne(l, 'OP').attendu!.jours).toBeCloseTo(11 / 13);
    const total = l.filter((x) => x.ecart).reduce((s, x) => s + x.ecart!.jours, 0);
    expect(total).toBeCloseTo(0);
  });
});

describe('rattrapage des écarts', () => {
  const titulaire = (blocs: Bloc[], id: string, type: Bloc['type']) => blocs.filter((b) => b.type === type && b.titulaireId === id).length;

  it('un agent en retrait reçoit plus de blocs ; un agent en avance est mis au repos', () => {
    const historique = { AB: { semaine: -3, weekend: 0, renforts: 0 }, CD: { semaine: 3, weekend: 0, renforts: 0 } };
    const blocs = genererBrouillon(contexte(), { debut: '2027-01-04', semaines: 13, historique });
    const sansHist = genererBrouillon(contexte(), { debut: '2027-01-04', semaines: 13 });
    expect(titulaire(blocs, 'AB', 'semaine')).toBeGreaterThan(titulaire(sansHist, 'AB', 'semaine'));
    expect(titulaire(blocs, 'CD', 'semaine')).toBe(0);
    verifierRegles(blocs);
  });

  it('un retard se résorbe en quelques périodes, reprise du tableur comprise', () => {
    const ctx = contexte();
    const reprises = new Map(AGENTS.filter((a) => a.role === 'agent').map((a) => [a.id, {
      nuits: a.id === 'AB' ? 0 : 24, nuitsWeekendFerie: a.id === 'AB' ? 0 : 9, jours: 0, renforts: 0,
    }]));
    let blocs: Bloc[] = [];
    const ecartAB: number[] = [];
    for (let p = 0; p < 4; p++) {
      const debut = ajouterJours('2027-01-04', p * 7 * 13);
      const creneaux = blocs.flatMap((b) => creneauxDuBloc(b, AGENTS));
      const bilan = bilanEquite(ctx, creneaux, '2027-01-04', ajouterJours(debut, -1), reprises);
      ecartAB.push(bilan.find((l) => l.agentId === 'AB')!.ecart!.nuits);
      blocs = [...blocs, ...genererBrouillon(ctx, {
        debut, semaines: 13, historique: historiquePourGeneration(bilan), precedent: blocs.at(-1) ?? null,
      })];
    }
    // AB part avec ~22 nuits de retard (cas extrême). Avec 3 semaines entre deux blocs, il
    // rattrape moins vite, mais le retard fond : divisé par deux dès le premier trimestre.
    expect(ecartAB[0]).toBeLessThan(-20);
    expect(ecartAB[1]!).toBeGreaterThan(ecartAB[0]! / 2 - 1);
    expect(ecartAB[3]!).toBeGreaterThan(-12);
    verifierRegles(blocs);
  });

  it('un arrêt ne crée pas de dette : au retour, l’agent n’enchaîne pas les blocs', () => {
    const ctx = contexte({ indisponibilites: [{ agentId: 'GH', debut: '2027-01-04', fin: '2027-02-28' }] });
    const blocs = genererBrouillon(ctx, { debut: '2027-01-04', semaines: 26 });
    const apres = blocs.filter((b) => b.debut >= '2027-03-01');
    const parAgent = AGENTS.filter((a) => a.role === 'agent').map((a) => apres.filter((b) => b.titulaireId === a.id).length);
    expect(apres.filter((b) => b.titulaireId === 'GH').length).toBeLessThanOrEqual(Math.max(...parAgent.filter((_, i) => AGENTS[i]!.id !== 'GH')) + 1);
    verifierRegles(blocs, ctx);
  });

  it('un agent de jour seulement n’a pas de retard de nuits à rattraper (reprise ignorée)', () => {
    // UV : jour seulement, reprise à 0 nuit ; les autres à ~30. Ses week-ends ont les nuits tenues par ZA.
    const ctx = contexte({ aptitudes: [{ agentId: 'UV', niveau: 'jour', debut: '2026-09-01' }] });
    const reprises = new Map(AGENTS.filter((a) => a.role === 'agent').map((a) => [a.id, {
      nuits: a.id === 'UV' ? 0 : 30 + (a.id.charCodeAt(0) % 3), nuitsWeekendFerie: a.id === 'UV' ? 0 : 10, jours: 0, renforts: 0,
    }]));
    const bilan = bilanEquite(ctx, [], '2027-01-04', '2027-01-03', reprises);
    expect(bilan.find((l) => l.agentId === 'UV')!.ecart).toMatchObject({ nuits: 0, nuitsWeekendFerie: 0 });
    // UV ne baisse pas la moyenne des autres.
    const autres = bilan.filter((l) => l.ecart && l.agentId !== 'UV');
    expect(autres.reduce((s, l) => s + l.ecart!.nuits, 0)).toBeCloseTo(0);
    const blocs = genererBrouillon(ctx, {
      debut: '2027-01-04', semaines: 13, nuitsDelegueesA: 'ZA', historique: historiquePourGeneration(bilan),
    });
    // 13 week-ends pour 12 agents capables : UV en a au plus 2, pas 4.
    expect(titulaire(blocs, 'UV', 'weekend')).toBeLessThanOrEqual(2);
    verifierRegles(blocs, ctx);
  });

  it('espace les blocs d’un même agent d’au moins 3 semaines, tant que c’est possible', () => {
    const blocs = genererBrouillon(contexte(), { debut: '2027-01-04', semaines: 13 });
    const dernier = new Map<string, string>();
    let rapproches = 0;
    for (const b of blocs) {
      for (const id of agentsDuBloc(b)) {
        const d = dernier.get(id);
        if (d && b.debut < ajouterJours(d, 21)) rapproches++;
        dernier.set(id, b.debut);
      }
    }
    expect(rapproches).toBe(0);
  });

  it('étale le rattrapage sur la période au lieu de le concentrer au début', () => {
    const historique = { OP: { semaine: -1.5, weekend: -1, renforts: 0 } };
    const blocs = genererBrouillon(contexte(), { debut: '2027-01-04', semaines: 13, historique });
    const deOP = blocs.filter((b) => b.titulaireId === 'OP').map((b) => b.debut);
    expect(deOP.length).toBeGreaterThanOrEqual(3);
    // Pas tout en janvier : le dernier bloc est au moins en mars.
    expect(deOP.at(-1)! >= '2027-03-01').toBe(true);
  });

  it('avec le minimum, chacun tient au moins une semaine et un week-end, sans enchainer', () => {
    // CD et OP ont de l'avance : sans minimum, ils sont mis au repos sur un type de bloc.
    const historique = { CD: { semaine: 2, weekend: 2, renforts: 0 }, OP: { semaine: 2, weekend: -1, renforts: 0 } };
    const ctx = contexte({ aptitudes: [{ agentId: 'WX', niveau: 'aucune', debut: '2026-01-01' }] });
    const opts = { debut: '2027-01-04', semaines: 13, historique };
    const sans = genererBrouillon(ctx, opts);
    expect(titulaire(sans, 'CD', 'semaine') * titulaire(sans, 'CD', 'weekend')).toBe(0);
    const blocs = genererBrouillon(ctx, { ...opts, minimumParType: true });
    for (const a of AGENTS.filter((x) => x.rotation && x.id !== 'WX')) {
      expect(titulaire(blocs, a.id, 'semaine'), `semaines de ${a.id}`).toBeGreaterThanOrEqual(1);
      expect(titulaire(blocs, a.id, 'weekend'), `week-ends de ${a.id}`).toBeGreaterThanOrEqual(1);
    }
    expect(titulaire(blocs, 'WX', 'semaine') + titulaire(blocs, 'WX', 'weekend')).toBe(0);
    verifierRegles(blocs, ctx);
  });

  it('le minimum tient compte des alternances : un week-end sur deux suffit', () => {
    // Petite équipe, AB très en avance et sans week-end les semaines paires (la dernière est paire).
    const agents = AGENTS.filter((a) => ['AB', 'CD', 'EF', 'GH', 'IJ', 'OP', 'QR', 'UV'].includes(a.id));
    const ctx = contexte({
      agents, alternances: [{ agentId: 'AB', parite: 'paire', blocs: 'weekend', debut: '2026-01-01' }],
      // Absent l'avant-dernière semaine : sa dernière occasion est donc bien avant la fin.
      indisponibilites: [{ agentId: 'AB', debut: '2027-04-26', fin: '2027-05-02', type: 'conges' }],
    });
    const historique = { AB: { semaine: 0, weekend: 3, renforts: 0 } };
    const blocs = genererBrouillon(ctx, { debut: '2027-02-08', semaines: 13, historique, minimumParType: true });
    for (const a of agents) expect(titulaire(blocs, a.id, 'weekend'), `week-ends de ${a.id}`).toBeGreaterThanOrEqual(1);
    blocs.filter((b) => b.titulaireId === 'AB' && b.type === 'weekend').forEach((b) => expect(numeroSemaine(b.debut) % 2).toBe(1));
  });

  it('les renforts se rattrapent aussi', () => {
    const historique = { AB: { semaine: 0, weekend: 0, renforts: 12 } };
    const blocs = genererBrouillon(contexte(), { debut: '2027-01-04', semaines: 8, historique });
    expect(blocs.filter((b) => renfortsDuBloc(b).includes('AB'))).toHaveLength(0);
  });
});

describe('admin qui prend aussi des astreintes', () => {
  const ctx = contexte({ agents: AGENTS.map((a) => (a.id === 'ZA' ? { ...a, rotation: true } : a)) });

  it('la génération le place et l’équité lui donne une part', () => {
    const blocs = genererBrouillon(ctx, { debut: '2027-01-04', semaines: 13 });
    expect(blocs.some((b) => b.titulaireId === 'ZA')).toBe(true);
    const l = bilanEquite(ctx, blocs.flatMap((b) => creneauxDuBloc(b, ctx.agents)), '2027-01-04', '2027-04-04');
    expect(l.find((x) => x.agentId === 'ZA')!.attendu).not.toBeNull();
    verifierRegles(blocs, ctx);
  });

  it('hors rotation (par défaut), il n’est jamais placé', () => {
    const blocs = genererBrouillon(contexte(), { debut: '2027-01-04', semaines: 13 });
    expect(blocs.some((b) => [b.titulaireId, ...renfortsDuBloc(b)].includes('ZA'))).toBe(false);
  });
});
