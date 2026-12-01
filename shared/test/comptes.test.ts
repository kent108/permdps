import { describe, expect, it } from 'vitest';
import { problemesIdentifiant, problemesMotDePasse } from '../src';

describe('mot de passe', () => {
  it('accepte un mot de passe long et varié', () => {
    expect(problemesMotDePasse('Astreinte#2027')).toEqual([]);
  });

  it('refuse moins de 10 caractères', () => {
    expect(problemesMotDePasse('Ab1#cd')).toContain('Au moins 10 caractères.');
  });

  it('exige minuscule, majuscule, chiffre et caractère spécial', () => {
    expect(problemesMotDePasse('astreintes2027')).toEqual(['Au moins une majuscule.', 'Au moins un caractère spécial.']);
  });

  it('refuse un mot de passe qui contient l’identifiant', () => {
    expect(problemesMotDePasse('Valence-Nuit42!', 'nuit42')).toContain('Ne doit pas contenir l’identifiant.');
  });
});

describe('identifiant', () => {
  it('doit être différent des initiales et assez long', () => {
    expect(problemesIdentifiant('AB', 'AB')).toEqual(['Au moins 6 caractères.', 'Doit être différent des initiales.']);
    expect(problemesIdentifiant('ab.valence7', 'AB')).toEqual([]);
  });

  it('refuse les espaces et caractères spéciaux', () => {
    expect(problemesIdentifiant('ab valence')).toContain('Lettres, chiffres, point, tiret ou tiret bas uniquement.');
  });
});
