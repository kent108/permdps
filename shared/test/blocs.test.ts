import { describe, expect, it } from 'vitest';
import { agentsDuBloc, candidatsBloc, candidatsEchange, creneauxDuBloc, genererBrouillon, problemesBloc, renfortsDuBloc, type Bloc } from '../src';
import { AGENTS } from './fixtures';
import { contexte } from './fixtures';

const semaine = (titulaireId: string | null, renfortId: string | null = null): Bloc =>
  ({ id: 's', type: 'semaine', debut: '2027-01-04', titulaireId, renfortId, nuitId: null });
const weekend = (titulaireId: string | null, nuitId: string | null = null, renfortId: string | null = null): Bloc =>
  ({ id: 'w', type: 'weekend', debut: '2027-01-08', titulaireId, renfortId, nuitId });
const ids = (liste: { id: string }[]) => liste.map((a) => a.id);

describe('candidats d’un bloc', () => {
  it('propose l’admin, mais pas les agents du bloc voisin', () => {
    const blocs = [semaine('AB'), weekend(null)];
    const c = candidatsBloc(contexte(), blocs[1]!, blocs);
    expect(ids(c.titulaires)).toContain('ZA');
    expect(ids(c.titulaires)).not.toContain('AB');
  });

  it('ne propose un renfort que de Valence, et seulement si le titulaire n’en est pas', () => {
    const blocs = [semaine('OP')];
    expect(ids(candidatsBloc(contexte(), blocs[0]!, blocs).renforts).every((id) => ['AB', 'CD', 'EF', 'GH', 'IJ', 'KL', 'MN', 'ZA'].includes(id))).toBe(true);
    expect(candidatsBloc(contexte(), semaine('AB'), [semaine('AB')]).renforts).toEqual([]);
  });

  it('accepte un titulaire de jour seulement le week-end si ses nuits sont confiées', () => {
    const ctx = contexte({ aptitudes: [{ agentId: 'UV', niveau: 'jour', debut: '2026-01-01' }] });
    expect(problemesBloc(ctx, weekend('UV'), [weekend('UV')])).toHaveLength(1);
    expect(problemesBloc(ctx, weekend('UV', 'ZA', 'AB'), [weekend('UV', 'ZA', 'AB')])).toEqual([]);
    expect(problemesBloc(ctx, weekend('AB', 'UV'), [weekend('AB', 'UV')])).toHaveLength(1);
  });

  it('signale un renfort inutile', () => {
    expect(problemesBloc(contexte(), semaine('AB', 'CD'), [semaine('AB', 'CD')])).toHaveLength(1);
  });

  it('accepte les nuits de semaine confiées à un autre, si titulaire apte de jour seulement', () => {
    const ctx = contexte({ aptitudes: [{ agentId: 'UV', niveau: 'jour', debut: '2026-09-01' }] });
    const b = { ...semaine('UV', 'CD'), nuitId: 'AB' };
    expect(problemesBloc(ctx, b, [b])).toEqual([]);
    expect(problemesBloc(ctx, { ...b, nuitId: null }, [{ ...b, nuitId: null }])).toHaveLength(1);
  });

  it('accepte un renfort différent chaque jour, même tenu par le titulaire du week-end voisin', () => {
    const b: Bloc = { ...semaine('OP'), renfortIds: ['AB', 'CD', 'EF', 'AB'] };
    const blocs = [b, weekend('AB')];
    expect(problemesBloc(contexte(), b, blocs)).toEqual([]);
    expect(ids(candidatsBloc(contexte(), blocs[1]!, blocs).titulaires)).toContain('CD');
    // Un jour confié à un agent d'une autre ville est signalé ; un jour vide est « à pourvoir ».
    expect(problemesBloc(contexte(), { ...b, renfortIds: ['AB', 'QR', null, null] }, blocs)).toHaveLength(1);
  });

  it('nuits au renfort du jour : titulaire de jour seulement, renforts aptes de nuit, sans bloquer les voisins', () => {
    const ctx = contexte({ aptitudes: [
      { agentId: 'UV', niveau: 'jour', debut: '2026-01-01' }, { agentId: 'GH', niveau: 'jour', debut: '2026-01-01' },
    ] });
    const b: Bloc = { ...semaine('UV'), renfortIds: ['AB', 'CD', 'EF', 'IJ'], nuitsAuRenfort: true };
    const blocs = [b, weekend('AB')];
    expect(problemesBloc(ctx, b, blocs)).toEqual([]);
    // Chaque nuit est tenue par le renfort du jour.
    const c = blocs.flatMap((x) => creneauxDuBloc(x, AGENTS));
    expect(c.filter((x) => x.blocId === 's' && x.moment === 'nuit').map((x) => x.agentId)).toEqual(['AB', 'CD', 'EF', 'IJ']);
    // Seul le titulaire est « d'astreinte sur le bloc » : AB peut tenir le week-end voisin.
    expect([...agentsDuBloc(b, c)]).toEqual(['UV']);
    // Un renfort qui n'est pas apte de nuit est refusé ; sans la règle, le titulaire ne peut pas tenir le bloc.
    expect(problemesBloc(ctx, { ...b, renfortIds: ['AB', 'GH', 'EF', 'IJ'] }, blocs)).toHaveLength(1);
    expect(problemesBloc(ctx, { ...b, nuitsAuRenfort: false }, blocs)).toHaveLength(1);
    // Céder la nuit du mardi : le titulaire du week-end voisin est proposé, pas un agent de jour seulement.
    const nuitMardi = c.filter((x) => x.blocId === 's' && x.date === '2027-01-05' && x.moment === 'nuit');
    const candidats = ids(candidatsEchange(ctx, 'CD', nuitMardi, blocs, c));
    expect(candidats).toContain('AB');
    expect(candidats).not.toContain('GH');
    // Titulaire de Valence : pas de renfort, donc pas de nuits au renfort.
    expect(problemesBloc(ctx, { ...semaine('KL'), nuitsAuRenfort: true }, [semaine('KL')])).toHaveLength(1);
  });

  it('accepte un bloc à pourvoir', () => {
    expect(problemesBloc(contexte(), semaine(null), [semaine(null)])).toEqual([]);
  });
});

describe('équilibre des renforts', () => {
  it('répartit les jours de renfort, pas seulement les blocs', () => {
    const blocs = genererBrouillon(contexte(), { debut: '2027-01-04', semaines: 13 });
    const jours = new Map<string, number>();
    blocs.flatMap((b) => renfortsDuBloc(b)).forEach((id) => { if (id) jours.set(id, (jours.get(id) ?? 0) + 1); });
    const valeurs = [...jours.values()];
    expect(Math.max(...valeurs) - Math.min(...valeurs)).toBeLessThanOrEqual(4);
  });
});

describe('génération à la suite d’une période', () => {
  it('n’enchaîne pas sur le dernier week-end de la période précédente', () => {
    const precedent: Bloc = { id: 'p', type: 'weekend', debut: '2027-01-01', titulaireId: 'AB', renfortId: null, nuitId: null };
    const blocs = genererBrouillon(contexte(), { debut: '2027-01-04', semaines: 2, precedent });
    expect(blocs[0]!.titulaireId).not.toBe('AB');
    // Il sort de nuit le lundi matin : pas de renfort ce jour-là.
    expect(renfortsDuBloc(blocs[0]!)[0]).not.toBe('AB');
  });
});
