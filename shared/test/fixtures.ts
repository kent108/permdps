import type { Agent, Contexte } from '../src';

/** Équipe fictive : 7 à Valence, 3 à Montélimar, 3 à Romans, un admin. */
export const AGENTS: Agent[] = [
  ...['AB', 'CD', 'EF', 'GH', 'IJ', 'KL', 'MN'].map((id) => ({ id, initiales: id, ville: 'Valence' as const, role: 'agent' as const, rotation: true })),
  ...['OP', 'QR', 'ST'].map((id) => ({ id, initiales: id, ville: 'Montélimar' as const, role: 'agent' as const, rotation: true })),
  ...['UV', 'WX', 'YZ'].map((id) => ({ id, initiales: id, ville: 'Romans' as const, role: 'agent' as const, rotation: true })),
  { id: 'ZA', initiales: 'ZA', ville: 'Valence', role: 'admin', rotation: false },
];

export const agent = (id: string): Agent => AGENTS.find((a) => a.id === id)!;

export function contexte(partiel: Partial<Contexte> = {}): Contexte {
  return { agents: AGENTS, aptitudes: [], indisponibilites: [], ...partiel };
}
