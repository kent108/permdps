import { useCallback, useEffect, useState } from 'react';
import { api, ErreurApi, type AgentVue, type LigneJournal } from './api';
import { Bouton, CHAMP, MessageErreur } from './ui';

const OBJETS: Record<string, string> = {
  periode: 'Période', bloc: 'Bloc', echange: 'Échange', absence: 'Absence', aptitude: 'Aptitude', alternance: 'Alternance',
};

/** Résultat lisible d'après le code de réponse. */
function resultat(statut: number): { texte: string; echec: boolean } {
  if (statut < 400) return { texte: 'Réussi', echec: false };
  const motifs: Record<number, string> = {
    400: 'refusé (données)', 401: 'refusé (non connecté ou identifiants)', 403: 'refusé (non autorisé)',
    404: 'refusé (introuvable)', 409: 'refusé (conflit)', 413: 'refusé (trop volumineux)', 429: 'refusé (trop d’essais)',
  };
  return { texte: motifs[statut] ?? `erreur (${statut})`, echec: true };
}

/** 2026-11-24T18:05:09.123Z → « 24/11/2026 19:05:09 » (heure locale). */
const dateHeure = (iso: string) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'medium' });

function Pastille({ agent }: { agent: AgentVue | undefined }) {
  if (!agent) return <span className="text-attenue">inconnu</span>;
  return (
    <span className="initiales rounded-md px-1.5 py-0.5 text-sm text-white" style={{ background: agent.couleur }}>{agent.initiales}</span>
  );
}

/** Page « Journal » : qui a fait quoi, quand et d'où. Réservée à l'administrateur. */
export function Journal() {
  const [agents, setAgents] = useState<AgentVue[]>([]);
  const [lignes, setLignes] = useState<LigneJournal[]>([]);
  const [suite, setSuite] = useState(false);
  const [conservation, setConservation] = useState<number | null>(null);
  const [filtre, setFiltre] = useState({ agent: '', echecs: false });
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const charger = useCallback(async (f: typeof filtre, avant?: number) => {
    setErreur('');
    setEnvoi(true);
    try {
      const [a, j] = await Promise.all([api.agents(), api.journal({ ...f, avant })]);
      setAgents(a);
      setLignes((l) => (avant ? [...l, ...j.lignes] : j.lignes));
      setSuite(j.suite);
      setConservation(j.conservationJours);
    } catch (e) {
      setErreur(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    } finally {
      setEnvoi(false);
    }
  }, []);

  useEffect(() => { charger({ agent: '', echecs: false }); }, [charger]);

  const annuaire = new Map(agents.map((a) => [String(a.id), a]));
  const objet = (cible: string | null) => {
    if (!cible) return <span className="text-attenue">–</span>;
    const [type, id] = cible.split(':');
    if (type === 'agent') return <Pastille agent={annuaire.get(id!)} />;
    return <span>{OBJETS[type!] ?? type} n° {id}</span>;
  };
  const appliquer = (f: typeof filtre) => { setFiltre(f); charger(f); };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <h1 className="text-4xl font-bold [font-stretch:85%]">Journal</h1>
      <p className="mb-5 max-w-[75ch] text-attenue">
        Toutes les actions qui modifient quelque chose, réussies ou refusées : connexions, comptes, mots de passe,
        absences, plannings, échanges. Les consultations ne sont pas notées, ni aucun mot de passe.
        {conservation !== null && ` Chaque ligne est effacée automatiquement après ${conservation} jours.`}
      </p>
      {erreur && <div className="mb-4"><MessageErreur>{erreur}</MessageErreur></div>}

      <div className="mb-4 flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Auteur
          <select className={`${CHAMP} font-normal`} value={filtre.agent} onChange={(e) => appliquer({ ...filtre, agent: e.target.value })}>
            <option value="">Tous</option>
            {agents.map((a) => <option key={a.id} value={String(a.id)}>{a.initiales} ({a.identifiant})</option>)}
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="size-4 accent-nuit" checked={filtre.echecs}
            onChange={(e) => appliquer({ ...filtre, echecs: e.target.checked })} />
          Refus et erreurs seulement
        </label>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-trait bg-surface">
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <caption className="sr-only">Journal des actions, de la plus récente à la plus ancienne</caption>
          <thead>
            <tr className="text-left text-xs text-attenue">
              <th scope="col" className="px-3 py-2">Date</th>
              <th scope="col" className="px-3 py-2">Auteur</th>
              <th scope="col" className="px-3 py-2">Action</th>
              <th scope="col" className="px-3 py-2">Objet</th>
              <th scope="col" className="px-3 py-2">Résultat</th>
              <th scope="col" className="px-3 py-2">Adresse IP</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => {
              const r = resultat(l.statut);
              return (
                <tr key={l.id} className="border-t border-trait align-top">
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{dateHeure(l.date)}</td>
                  <td className="px-3 py-2">{l.agentId ? <Pastille agent={annuaire.get(l.agentId)} /> : <span className="text-attenue">–</span>}</td>
                  <td className="px-3 py-2">
                    {l.action}
                    {l.detail && <span className="block text-xs text-attenue">{l.detail}</span>}
                  </td>
                  <td className="px-3 py-2">{objet(l.cible)}</td>
                  <td className={`px-3 py-2 ${r.echec ? 'font-semibold text-action-texte' : 'text-ok'}`}>{r.texte}</td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums text-attenue">{l.ip}</td>
                </tr>
              );
            })}
            {!lignes.length && !envoi && (
              <tr><td colSpan={6} className="px-3 py-6 text-center text-attenue">Aucune action à afficher.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {suite && (
        <div className="mt-4">
          <Bouton disabled={envoi} onClick={() => charger(filtre, lignes.at(-1)?.id)}>{envoi ? 'Chargement…' : 'Afficher les plus anciennes'}</Bouton>
        </div>
      )}
    </main>
  );
}
