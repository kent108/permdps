import { describe, expect, it } from 'vitest';
import { creneauxDuBloc, type Bloc } from '../src';
import { AGENTS } from './fixtures';

const resume = (bloc: Bloc) => creneauxDuBloc(bloc, AGENTS)
  .map((c) => `${c.date.slice(8)} ${c.moment} ${c.couverture} ${c.role} ${c.agentId}`);

describe('créneaux d’un bloc semaine', () => {
  it('titulaire de Valence : jour à Valence et nuits, sans renfort', () => {
    const c = resume({ id: 'b', type: 'semaine', debut: '2027-01-04', titulaireId: 'AB', renfortId: null });
    expect(c).toHaveLength(8);
    expect(c[0]).toBe('04 jour Valence titulaire AB');
    expect(c[1]).toBe('04 nuit toutes titulaire AB');
  });

  it('titulaire de Montélimar : jour sur sa ville, perm de jour à Valence, nuits', () => {
    const c = resume({ id: 'b', type: 'semaine', debut: '2027-01-04', titulaireId: 'OP', renfortId: 'CD' });
    expect(c.slice(0, 3)).toEqual([
      '04 jour Montélimar titulaire OP',
      '04 jour Valence renfort CD',
      '04 nuit toutes titulaire OP',
    ]);
    expect(c).toHaveLength(12);
  });

  it('aucune astreinte de jour à Romans quand le titulaire est de Valence', () => {
    const c = creneauxDuBloc({ id: 'b', type: 'semaine', debut: '2027-01-04', titulaireId: 'AB', renfortId: null }, AGENTS);
    expect(c.some((x) => x.couverture === 'Romans')).toBe(false);
  });
});

describe('créneaux d’un bloc week-end', () => {
  it('vendredi en journée = règle semaine, puis toutes les villes jusqu’au lundi 8h', () => {
    const c = resume({ id: 'b', type: 'weekend', debut: '2027-01-08', titulaireId: 'UV', renfortId: 'EF' });
    expect(c).toEqual([
      '08 jour Romans titulaire UV',
      '08 jour Valence renfort EF',
      '08 nuit toutes titulaire UV',
      '09 jour toutes titulaire UV',
      '09 nuit toutes titulaire UV',
      '10 jour toutes titulaire UV',
      '10 nuit toutes titulaire UV',
    ]);
  });

  it('nuits confiées à une autre personne', () => {
    const c = creneauxDuBloc({ id: 'b', type: 'weekend', debut: '2027-01-08', titulaireId: 'UV', renfortId: 'EF', nuitId: 'ZA' }, AGENTS);
    const nuits = c.filter((x) => x.moment === 'nuit');
    expect(nuits.every((x) => x.agentId === 'ZA' && x.role === 'nuit_deleguee')).toBe(true);
    expect(c.filter((x) => x.moment === 'jour' && x.date > '2027-01-08').every((x) => x.agentId === 'UV')).toBe(true);
  });
});
