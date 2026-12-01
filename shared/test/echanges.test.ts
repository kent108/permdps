import { describe, expect, it } from 'vitest';
import {
  candidatsCreneau, candidatsEchange, cleCreneau, clesRemplacees, creneauxACeder, creneauxDuPlanning, enchaine, type Bloc,
} from '../src';
import { AGENTS, contexte } from './fixtures';

// OP (Montélimar) titulaire en semaine avec CD en renfort, AB le week-end, EF la semaine suivante.
const BLOCS: Bloc[] = [
  { id: 's1', type: 'semaine', debut: '2027-01-04', titulaireId: 'OP', renfortId: 'CD', nuitId: null },
  { id: 'w1', type: 'weekend', debut: '2027-01-08', titulaireId: 'AB', renfortId: null, nuitId: null },
  { id: 's2', type: 'semaine', debut: '2027-01-11', titulaireId: 'EF', renfortId: null, nuitId: null },
];
const ids = (l: { id: string }[]) => l.map((a) => a.id);

describe('créneaux modifiés', () => {
  it('une affectation remplace la personne d’un seul créneau', () => {
    const c = creneauxDuPlanning(BLOCS, AGENTS, [{ blocId: 's1', date: '2027-01-05', moment: 'nuit', role: 'titulaire', agentId: 'GH' }]);
    const nuit = c.find((x) => x.blocId === 's1' && x.date === '2027-01-05' && x.moment === 'nuit')!;
    expect(nuit).toMatchObject({ agentId: 'GH', modifie: true });
    expect(c.find((x) => x.date === '2027-01-05' && x.moment === 'jour' && x.role === 'titulaire')!.agentId).toBe('OP');
  });

  it('distingue le jour du titulaire et celui du renfort', () => {
    const base = { blocId: 's1', date: '2027-01-05', moment: 'jour' as const };
    expect(cleCreneau({ ...base, role: 'titulaire' })).not.toBe(cleCreneau({ ...base, role: 'renfort' }));
  });

  it('un agent qui a cédé tout son week-end peut reprendre la semaine voisine', () => {
    const c = creneauxDuPlanning(BLOCS, AGENTS);
    const cedes = creneauxACeder(c, 'AB', 'bloc', 'w1').map((x) => ({ ...x, agentId: 'GH' }));
    const apres = creneauxDuPlanning(BLOCS, AGENTS, cedes);
    expect(enchaine('AB', 's2', BLOCS, apres)).toBe(false);
    expect(enchaine('GH', 's2', BLOCS, apres)).toBe(true);
  });
});

describe('à qui proposer un échange', () => {
  const c = creneauxDuPlanning(BLOCS, AGENTS);

  it('une nuit : tout agent apte, sauf ceux du bloc voisin et l’admin', () => {
    const r = ids(candidatsEchange(contexte(), 'OP', creneauxACeder(c, 'OP', 'nuit', 's1', '2027-01-05'), BLOCS, c));
    expect(r).not.toContain('AB'); // week-end juste après
    expect(r).not.toContain('ZA');
    // CD est en renfort ce jour-là, de jour : la nuit du même bloc lui reste possible.
    expect(r).toEqual(expect.arrayContaining(['CD', 'QR', 'UV', 'GH']));
  });

  it('une journée de titulaire à Montélimar : seulement des agents de Montélimar', () => {
    const r = ids(candidatsEchange(contexte(), 'OP', creneauxACeder(c, 'OP', 'jour', 's1', '2027-01-05'), BLOCS, c));
    expect(r).toEqual(['QR', 'ST']);
  });

  it('une journée de renfort : un agent de Valence pas déjà pris ce jour-là', () => {
    const r = ids(candidatsEchange(contexte(), 'CD', creneauxACeder(c, 'CD', 'jour', 's1', '2027-01-05'), BLOCS, c));
    // AB tient le week-end voisin : une journée de renfort ne bloque rien, il est proposé aussi.
    expect(r).toEqual(['AB', 'EF', 'GH', 'IJ', 'KL', 'MN']);
  });

  it('une nuit à un agent apte de jour seulement : refusé', () => {
    const ctx = contexte({ aptitudes: [{ agentId: 'UV', niveau: 'jour', debut: '2027-01-01' }] });
    expect(ids(candidatsEchange(ctx, 'OP', creneauxACeder(c, 'OP', 'nuit', 's1', '2027-01-05'), BLOCS, c))).not.toContain('UV');
  });

  it('le bloc entier : il faut pouvoir tout reprendre (jours sur la ville du titulaire)', () => {
    const r = ids(candidatsEchange(contexte(), 'OP', creneauxACeder(c, 'OP', 'bloc', 's1'), BLOCS, c));
    expect(r).toEqual(['QR', 'ST']);
  });

  it('rien à céder : personne', () => {
    expect(candidatsEchange(contexte(), 'GH', creneauxACeder(c, 'GH', 'bloc', 's1'), BLOCS, c)).toEqual([]);
  });
});

describe('modification d’un créneau par l’admin', () => {
  const c = creneauxDuPlanning(BLOCS, AGENTS);
  const nuit = c.find((x) => x.blocId === 's1' && x.date === '2027-01-05' && x.moment === 'nuit')!;
  const renfort = c.find((x) => x.blocId === 's1' && x.date === '2027-01-05' && x.role === 'renfort')!;

  it('une nuit : agents aptes, admin compris, sauf ceux du bloc voisin', () => {
    const l = ids(candidatsCreneau(contexte(), nuit, BLOCS, c));
    expect(l).toEqual(expect.arrayContaining(['OP', 'CD', 'GH', 'UV', 'ZA']));
    expect(l).not.toContain('AB'); // week-end voisin
    expect(ids(candidatsCreneau(contexte({ aptitudes: [{ agentId: 'GH', niveau: 'jour', debut: '2027-01-01' }] }), nuit, BLOCS, c)))
      .not.toContain('GH');
  });

  it('le renfort : un agent de Valence pas déjà de jour ce jour-là', () => {
    const l = ids(candidatsCreneau(contexte(), renfort, BLOCS, c));
    expect(l).toContain('CD'); // la personne actuelle
    expect(l).toContain('GH');
    expect(l).not.toContain('OP'); // Montélimar, et déjà de jour
    expect(l).not.toContain('UV');
  });

  it('changer le titulaire d’un bloc abandonne ses créneaux modifiés, pas ceux du renfort', () => {
    const avant = BLOCS[0]!;
    const cles = clesRemplacees(avant, { ...avant, titulaireId: 'QR' }, AGENTS);
    expect(cles).toContain('s1|2027-01-05|nuit');
    expect(cles).toContain('s1|2027-01-05|titulaire');
    expect(cles).not.toContain('s1|2027-01-05|renfort');
    // Un titulaire de Valence : plus de renfort, ses créneaux disparaissent.
    expect(clesRemplacees(avant, { ...avant, titulaireId: 'GH', renfortId: null }, AGENTS)).toContain('s1|2027-01-05|renfort');
  });
});
