import { describe, expect, it } from 'vitest';
import {
  candidatsPourBloc, candidatsPourCreneau, creneauxDuBloc, enchaine, estDisponible,
  niveauAu, peutAssurer, peutEtreTitulaire, type Bloc,
} from '../src';
import { AGENTS, agent, contexte } from './fixtures';

const BLOCS: Bloc[] = [
  { id: 's1', type: 'semaine', debut: '2027-01-04', titulaireId: 'OP', renfortId: 'CD' },
  { id: 'w1', type: 'weekend', debut: '2027-01-08', titulaireId: 'AB', renfortId: null },
  { id: 's2', type: 'semaine', debut: '2027-01-11', titulaireId: 'EF', renfortId: null },
];

describe('aptitudes et disponibilités', () => {
  it('sans restriction, tout le monde est apte jour et nuit', () => {
    expect(niveauAu(contexte(), 'UV', '2027-01-04')).toBe('jour_nuit');
  });

  it('une restriction de nuit datée prend fin toute seule', () => {
    const ctx = contexte({ aptitudes: [{ agentId: 'UV', niveau: 'jour', debut: '2027-01-01', fin: '2027-01-31' }] });
    const nuit = { moment: 'nuit' as const, couverture: 'toutes' as const };
    expect(peutAssurer(ctx, agent('UV'), { ...nuit, date: '2027-01-15' })).toBe(false);
    expect(peutAssurer(ctx, agent('UV'), { ...nuit, date: '2027-02-01' })).toBe(true);
    expect(peutAssurer(ctx, agent('UV'), { date: '2027-01-15', moment: 'jour', couverture: 'Romans' })).toBe(true);
  });

  it('« aucune astreinte » exclut aussi le jour', () => {
    const ctx = contexte({ aptitudes: [{ agentId: 'WX', niveau: 'aucune', debut: '2027-01-01' }] });
    expect(estDisponible(ctx, 'WX', '2027-06-01')).toBe(false);
  });

  it('plusieurs indisponibilités, dont une sans fin', () => {
    const ctx = contexte({ indisponibilites: [
      { agentId: 'KL', debut: '2027-01-05', fin: '2027-01-06' },
      { agentId: 'KL', debut: '2027-02-01' },
    ] });
    expect(estDisponible(ctx, 'KL', '2027-01-05')).toBe(false);
    expect(estDisponible(ctx, 'KL', '2027-01-07')).toBe(true);
    expect(estDisponible(ctx, 'KL', '2027-12-31')).toBe(false);
  });

  it('le jour d’une ville est réservé aux agents de cette ville', () => {
    const jour = { date: '2027-01-04', moment: 'jour' as const, couverture: 'Montélimar' as const };
    expect(peutAssurer(contexte(), agent('QR'), jour)).toBe(true);
    expect(peutAssurer(contexte(), agent('AB'), jour)).toBe(false);
  });
});

describe('titulaire', () => {
  const we = { type: 'weekend' as const, debut: '2027-01-08' };
  const ctx = contexte({ aptitudes: [{ agentId: 'UV', niveau: 'jour', debut: '2027-01-01' }] });

  it('un agent apte de jour seulement ne peut pas être titulaire…', () => {
    expect(peutEtreTitulaire(ctx, agent('UV'), we)).toBe(false);
  });

  it('…sauf un week-end dont les nuits sont confiées à quelqu’un d’autre', () => {
    expect(peutEtreTitulaire(ctx, agent('UV'), { ...we, nuitId: 'ZA' })).toBe(true);
  });

  it('il doit être disponible tous les jours du bloc', () => {
    const indispo = contexte({ indisponibilites: [{ agentId: 'GH', debut: '2027-01-09', fin: '2027-01-09' }] });
    expect(peutEtreTitulaire(indispo, agent('GH'), we)).toBe(false);
  });
});

describe('non-enchaînement semaine / week-end', () => {
  it('bloque le bloc juste avant et juste après', () => {
    expect(enchaine('AB', 's1', BLOCS)).toBe(true);
    expect(enchaine('AB', 's2', BLOCS)).toBe(true);
    expect(enchaine('CD', 'w1', BLOCS)).toBe(false); // renfort du bloc précédent : une journée de renfort ne bloque rien
    expect(enchaine('CD', 's2', BLOCS)).toBe(false);
  });

  it('les candidats d’un échange excluent ceux qui enchaîneraient', () => {
    const creneaux = BLOCS.flatMap((b) => creneauxDuBloc(b, AGENTS));
    const nuit = creneaux.find((c) => c.blocId === 'w1' && c.moment === 'nuit')!;
    const ids = candidatsPourCreneau(contexte(), nuit, BLOCS, creneaux).map((a) => a.id);
    expect(ids).not.toContain('AB'); // déjà dessus
    expect(ids).not.toContain('OP'); // bloc précédent
    expect(ids).not.toContain('EF'); // bloc suivant
    expect(ids).toContain('GH');
  });

  it('un bloc entier ne va qu’à quelqu’un qui peut assurer chaque créneau', () => {
    const creneaux = BLOCS.flatMap((b) => creneauxDuBloc(b, AGENTS));
    const ids = candidatsPourBloc(contexte(), 'OP', 's1', BLOCS, creneaux).map((a) => a.id);
    expect(ids.sort()).toEqual(['QR', 'ST']); // jour à Montélimar + nuits
  });
});
