import { useCallback, useEffect, useState } from 'react';
import { jourSemaine } from '@permdps/shared';
import { api, ErreurApi, type AgentVue, type CongeDemande, type CreneauEchange, type EchangeVue } from './api';
import { Bouton, MessageErreur } from './ui';

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const dateLongue = (iso: string) => `${JOURS[jourSemaine(iso) - 1]} ${Number(iso.slice(8))} ${MOIS[Number(iso.slice(5, 7)) - 1]}`;

function libelle(c: CreneauEchange): string {
  if (c.moment === 'nuit') return 'Nuit départementale';
  if (c.role === 'renfort') return 'Renfort jour Valence';
  if (c.couverture === 'toutes') return 'Jour, toutes les villes';
  return `Jour ${c.couverture}`;
}

function Pastille({ agent }: { agent: AgentVue | undefined }) {
  return (
    <span className="initiales rounded-md px-1.5 py-0.5 text-lg text-white" style={{ background: agent?.couleur ?? '#58626C' }}>
      {agent?.initiales ?? '?'}
    </span>
  );
}

/** Page « À traiter » de l'administrateur : échanges à valider, créneaux à pourvoir. */
export function ATraiter({ moiId, onCompte, onVoirPlanning }: { moiId: number; onCompte: (n: number) => void; onVoirPlanning: () => void }) {
  const moi = String(moiId);
  const Concerne = () => (
    <p className="rounded-lg bg-[#e2e6f4] px-3 py-2 text-sm font-semibold text-nuit">
      Vous êtes concerné : vérifiez que la décision reste équitable pour les autres.
    </p>
  );
  const [donnees, setDonnees] = useState<Awaited<ReturnType<typeof api.aTraiter>> | null>(null);
  const [agents, setAgents] = useState<Map<string, AgentVue>>(new Map());
  const [erreurs, setErreurs] = useState<Record<number, string>>({});
  const [erreur, setErreur] = useState('');

  const charger = useCallback(async () => {
    try {
      const [d, a] = await Promise.all([api.aTraiter(), api.agents()]);
      setDonnees(d);
      setAgents(new Map(a.map((x) => [String(x.id), x])));
      onCompte(d.echanges.length + d.congesDemandes.length);
    } catch (e) {
      setErreur(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    }
  }, [onCompte]);

  useEffect(() => { charger(); }, [charger]);

  async function deciderConge(c: CongeDemande, accepter: boolean) {
    setErreurs((x) => ({ ...x, [-c.id]: '' }));
    try {
      await (accepter ? api.accepterAbsence(c.id) : api.refuserAbsence(c.id));
      await charger();
    } catch (x) {
      setErreurs((y) => ({ ...y, [-c.id]: x instanceof ErreurApi ? x.message : 'Action impossible.' }));
    }
  }

  async function decider(e: EchangeVue, valider: boolean) {
    setErreurs((x) => ({ ...x, [e.id]: '' }));
    try {
      await (valider ? api.validerEchange(e.id) : api.rejeterEchange(e.id));
      await charger();
    } catch (x) {
      setErreurs((y) => ({ ...y, [e.id]: x instanceof ErreurApi ? x.message : 'Action impossible.' }));
    }
  }

  const objet = (e: EchangeVue) => {
    if (e.type === 'bloc') {
      const d = e.creneaux.map((c) => c.date).sort();
      return `son bloc du ${dateLongue(d[0]!)} au ${dateLongue(d.at(-1)!)}`;
    }
    return `sa ${e.type === 'nuit' ? 'nuit' : 'journée'} du ${dateLongue(e.date!)}`;
  };

  // Créneaux à pourvoir, groupés par date.
  const parDate = new Map<string, CreneauEchange[]>();
  for (const c of donnees?.aPourvoir ?? []) parDate.set(c.date, [...(parDate.get(c.date) ?? []), c]);

  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <h1 className="text-4xl font-bold [font-stretch:85%]">À traiter</h1>
      <p className="mb-6 max-w-[70ch] text-attenue">
        Les échanges acceptés par les deux agents, et les congés demandés au-delà du quota d’une ville, attendent votre décision.
        Les règles sont revérifiées au moment de valider.
      </p>
      {erreur && <MessageErreur>{erreur}</MessageErreur>}
      {!donnees && !erreur && <p role="status" className="text-attenue">Chargement…</p>}

      {donnees && (
        <div className="flex flex-col gap-8">
          <section aria-labelledby="ech-h">
            <h2 id="ech-h" className="mb-3 text-xl font-bold">
              Échanges à valider {donnees.echanges.length > 0 && <span className="ml-1 rounded-full bg-action-fond px-2 text-base text-action-texte">{donnees.echanges.length}</span>}
            </h2>
            {donnees.echanges.length === 0 && <p className="rounded-2xl bg-surface p-5 text-attenue">Aucun échange en attente.</p>}
            <div className="flex flex-col gap-3">
              {donnees.echanges.map((e) => {
                const de = agents.get(e.deId);
                const vers = agents.get(e.versId);
                return (
                  <article key={e.id} className="flex flex-col gap-3 rounded-2xl border-2 border-action bg-surface p-5">
                    <div className="flex flex-wrap items-center gap-2 text-lg">
                      <Pastille agent={de} /> <span>cède {objet(e)} à</span> <Pastille agent={vers} />
                    </div>
                    {(e.deId === moi || e.versId === moi) && <Concerne />}
                    <ul className="flex flex-col gap-0.5 text-sm text-[#3b444d]">
                      {e.creneaux.map((c) => (
                        <li key={`${c.date}-${c.moment}-${c.role}`}>{libelle(c)}, {dateLongue(c.date)}, {c.moment === 'nuit' ? '18h – 8h' : '8h – 18h'}</li>
                      ))}
                    </ul>
                    <p className="text-sm text-attenue">Accepté par {vers?.initiales}. Les créneaux validés comptent pour {vers?.initiales} dans l’équité.</p>
                    {erreurs[e.id] && <MessageErreur>{erreurs[e.id]}</MessageErreur>}
                    <div className="flex flex-wrap gap-2">
                      <Bouton variante="principal" onClick={() => decider(e, true)}>Valider l’échange</Bouton>
                      <Bouton onClick={() => decider(e, false)}>Refuser</Bouton>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {donnees.congesDemandes.length > 0 && (
            <section aria-labelledby="cg-h">
              <h2 id="cg-h" className="mb-3 text-xl font-bold">
                Congés au-delà du quota <span className="ml-1 rounded-full bg-action-fond px-2 text-base text-action-texte">{donnees.congesDemandes.length}</span>
              </h2>
              <div className="flex flex-col gap-3">
                {donnees.congesDemandes.map((c) => {
                  const agent = agents.get(c.agentId);
                  const plage = !c.fin || c.fin === c.debut ? `le ${dateLongue(c.debut)}` : `du ${dateLongue(c.debut)} au ${dateLongue(c.fin)}`;
                  return (
                    <article key={c.id} className="flex flex-col gap-3 rounded-2xl border-2 border-action bg-surface p-5">
                      <div className="flex flex-wrap items-center gap-2 text-lg">
                        <Pastille agent={agent} /> <span>demande des congés {plage}</span>
                      </div>
                      {c.agentId === moi && <Concerne />}
                      <ul className="flex flex-col gap-0.5 text-sm text-[#3b444d]">
                        {c.depassements.map((d) => (
                          <li key={d.date} className="flex flex-wrap items-center gap-1.5">
                            <span>{dateLongue(d.date).replace(/^./, (x) => x.toUpperCase())}</span> : quota {agent?.ville} de {d.quota}, déjà en congés
                            {d.deja.map((id) => <Pastille key={id} agent={agents.get(id)} />)}
                          </li>
                        ))}
                      </ul>
                      {erreurs[-c.id] && <MessageErreur>{erreurs[-c.id]}</MessageErreur>}
                      <div className="flex flex-wrap gap-2">
                        <Bouton variante="principal" onClick={() => deciderConge(c, true)}>Accepter les congés</Bouton>
                        <Bouton onClick={() => deciderConge(c, false)}>Refuser</Bouton>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {donnees.brouillonsARevoir.length > 0 && (
            <section aria-labelledby="br-h">
              <h2 id="br-h" className="mb-3 text-xl font-bold">Brouillons à régénérer</h2>
              <div className="flex flex-col gap-3">
                {donnees.brouillonsARevoir.map((b) => (
                  <article key={b.periodeId} className="flex flex-col gap-2 rounded-2xl bg-surface p-5">
                    <p className="font-semibold">
                      Brouillon du {dateLongue(b.debut)} au {dateLongue(b.fin)} : {b.absences.length} absence{b.absences.length > 1 ? 's' : ''} saisie{b.absences.length > 1 ? 's' : ''} après sa génération.
                    </p>
                    <ul className="flex flex-col gap-1 text-sm text-[#3b444d]">
                      {b.absences.map((a, i) => (
                        <li key={i} className="flex flex-wrap items-center gap-1.5">
                          <Pastille agent={agents.get(a.agentId)} />
                          {a.type === 'conges' ? 'congés' : 'indisponible'} {!a.fin || a.fin === a.debut ? `le ${dateLongue(a.debut)}` : `du ${dateLongue(a.debut)} au ${dateLongue(a.fin)}`}
                        </li>
                      ))}
                    </ul>
                    <p className="text-sm text-attenue">Régénérez le brouillon (page Planning) pour en tenir compte avant de le publier.</p>
                    <div><Bouton onClick={onVoirPlanning}>Ouvrir le planning</Bouton></div>
                  </article>
                ))}
              </div>
            </section>
          )}

          <section aria-labelledby="ap-h">
            <h2 id="ap-h" className="mb-3 text-xl font-bold">
              Créneaux à pourvoir {donnees.aPourvoir.length > 0 && <span className="ml-1 rounded-full bg-action-fond px-2 text-base text-action-texte">{donnees.aPourvoir.length}</span>}
            </h2>
            {parDate.size === 0
              ? <p className="rounded-2xl bg-surface p-5 text-attenue">Tout est couvert dans les plannings publiés.</p>
              : (
                <>
                  <ul className="overflow-hidden rounded-2xl bg-surface">
                    {[...parDate].map(([date, cs]) => (
                      <li key={date} className="flex flex-wrap items-baseline gap-x-3 border-b border-trait px-4 py-3 last:border-b-0">
                        <span className="w-48 font-semibold capitalize">{dateLongue(date)}</span>
                        <span className="text-[#3b444d]">{cs.map(libelle).join(' · ')}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3"><Bouton onClick={onVoirPlanning}>Ouvrir le planning pour les pourvoir</Bouton></div>
                </>
              )}
          </section>
        </div>
      )}
    </main>
  );
}
