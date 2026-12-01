import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, ErreurApi, type AgentVue, type BilanEquite, type LigneEquiteVue } from './api';
import { dateFr } from './format';
import { Feuille, ZoneImpression } from './Impression';
import { Bouton, CHAMP, Logo, MessageErreur } from './ui';

const nombre = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });

/**
 * « ▲ +2,3 » (en avance) ou « ▼ −1,4 » (en retrait), arrondi au dixième. Pas de vert ni de
 * rouge : un retrait n'est ni bien ni mal, c'est l'agent que la génération fera passer en premier.
 */
function Ecart({ valeur }: { valeur: number | null | undefined }) {
  if (valeur === null || valeur === undefined) return <span className="text-attenue">–</span>;
  const v = Math.round(valeur * 10) / 10;
  const texte = `${v > 0 ? '+' : v < 0 ? '−' : ''}${nombre(Math.abs(v))}`;
  if (Math.abs(v) < 0.5) return <span className="text-attenue">{texte}<span className="sr-only"> (à l’équilibre)</span></span>;
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-bold whitespace-nowrap
      ${v > 0 ? 'bg-[#e2e6f4] text-nuit' : 'bg-[#f3ecdc] text-[#6b4e0a]'}`}>
      <span aria-hidden="true" className="text-[0.7em]">{v > 0 ? '▲' : '▼'}</span>{texte}
      <span className="sr-only">{v > 0 ? ' en avance' : ' en retrait'}</span>
    </span>
  );
}

function Pastille({ agent }: { agent: AgentVue | undefined }) {
  return (
    <span className="initiales rounded-md px-1.5 py-0.5 text-base text-white" style={{ background: agent?.couleur ?? '#58626C' }}>
      {agent?.initiales ?? '?'}
    </span>
  );
}

/** Page « Équité » : ce que chacun a fait, sa part attendue, l'écart ; et la reprise du tableur. */
export function Equite() {
  const [agents, setAgents] = useState<AgentVue[]>([]);
  const [bilan, setBilan] = useState<BilanEquite | null>(null);
  const [filtre, setFiltre] = useState({ debut: '', fin: '', brouillons: false });
  const [erreur, setErreur] = useState('');
  const [exporter, setExporter] = useState(false);
  const fermerExport = useCallback(() => setExporter(false), []);

  const charger = useCallback(async (f: typeof filtre) => {
    setErreur('');
    try {
      const [a, b] = await Promise.all([api.agents(), api.equite(f)]);
      setAgents(a);
      setBilan(b);
    } catch (e) {
      setErreur(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    }
  }, []);

  useEffect(() => { charger({ debut: '', fin: '', brouillons: false }); }, [charger]);
  // Les dates affichées sont celles du bilan (par défaut : après la reprise, jusqu'au dernier planning).
  useEffect(() => {
    if (bilan?.debut && bilan.fin) setFiltre((f) => ({ ...f, debut: bilan.debut!, fin: bilan.fin! }));
  }, [bilan]);

  const annuaire = new Map(agents.map((a) => [String(a.id), a]));
  const lignes = [...(bilan?.lignes ?? [])].sort((x, y) =>
    (x.ecart ? 0 : 1) - (y.ecart ? 0 : 1) || (y.ecart?.nuits ?? 0) - (x.ecart?.nuits ?? 0));

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <h1 className="text-4xl font-bold [font-stretch:85%]">Équité</h1>
      <p className="mb-5 max-w-[75ch] text-attenue">
        Ce que chacun a assuré, échanges compris, comparé à sa part. La part est proratisée aux jours où l’agent
        était disponible et apte : un arrêt ou une restriction la réduit, sans pénaliser l’agent. La génération
        rattrape ces écarts : plus de blocs pour ceux en retrait, du repos pour ceux en avance.
      </p>
      {erreur && <div className="mb-4"><MessageErreur>{erreur}</MessageErreur></div>}

      <form className="mb-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); charger(filtre); }}>
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Du
          <input type="date" className={CHAMP} value={filtre.debut} onChange={(e) => setFiltre({ ...filtre, debut: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Au
          <input type="date" className={CHAMP} value={filtre.fin} onChange={(e) => setFiltre({ ...filtre, fin: e.target.value })} />
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-nuit" checked={filtre.brouillons}
            onChange={(e) => setFiltre({ ...filtre, brouillons: e.target.checked })} />
          Inclure les brouillons
        </label>
        <Bouton type="submit">Afficher</Bouton>
        {bilan && bilan.lignes.length > 0 && <Bouton onClick={() => setExporter(true)}>Exporter en PDF</Bouton>}
      </form>

      {bilan && !bilan.lignes.length && (
        <p className="rounded-2xl bg-surface p-5 text-attenue">Aucun planning publié sur ces dates pour l’instant.</p>
      )}
      {bilan && bilan.lignes.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-trait bg-surface">
          <TableauEquite bilan={bilan} lignes={lignes} annuaire={annuaire} />
        </div>
      )}
      <Explications />
      {exporter && bilan?.debut && (
        <ZoneImpression titre={`Équité du ${dateFr(bilan.debut)} au ${dateFr(bilan.fin!)}`.replaceAll('/', '-')} onFermer={fermerExport}>
          <Feuille>
            <header className="flex items-center justify-between gap-4">
              <h2 className="flex items-center gap-2 text-[18pt] font-bold [font-stretch:85%]"><Logo taille={26} />Astreintes : équité</h2>
              <p className="text-[9pt] text-attenue">
                {filtre.brouillons ? 'Brouillons inclus. ' : 'Plannings publiés. '}Édité le {dateFr(new Date().toISOString().slice(0, 10))}.
              </p>
            </header>
            <TableauEquite bilan={bilan} lignes={lignes} annuaire={annuaire} />
            <p className="text-[8pt] text-attenue">
              Part attendue proratisée aux jours où l’agent était disponible et apte. Écarts arrondis au dixième.
            </p>
          </Feuille>
        </ZoneImpression>
      )}

      <Reprise agents={agents} onEnregistre={() => charger({ ...filtre, debut: '', fin: '' })} />
    </main>
  );
}

/** Encadré repliable : comment lire le tableau. */
function Explications() {
  const Exemple = ({ children }: { children: ReactNode }) => (
    <span className="mt-1 block rounded-md bg-fond px-2 py-1 text-[13px] text-[#3b444d]">{children}</span>
  );
  return (
    <details className="group mt-4 rounded-2xl border border-trait bg-surface">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-5 font-semibold text-nuit [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-90">›</span>
        Comment lire ce tableau
      </summary>
      <div className="grid gap-x-8 gap-y-5 border-t border-trait px-5 py-5 text-sm leading-relaxed md:grid-cols-2">
        <section>
          <h2 className="mb-1 font-bold">Les colonnes (nuits, jours de titulaire, renforts)</h2>
          <dl className="flex flex-col gap-2">
            <div><dt className="inline font-semibold">Nuits : </dt><dd className="inline">nuits assurées entre les deux dates, échanges compris (une nuit cédée compte pour celui qui l’a prise).</dd></div>
            <div>
              <dt className="inline font-semibold">Part attendue : </dt>
              <dd className="inline">
                ce qu’il aurait dû faire. Toutes les nuits des agents sont partagées au prorata des jours où chacun était disponible
                et apte de nuit. Un arrêt réduit la part, sans pénaliser l’agent.
                <Exemple>91 nuits, 9 agents toujours présents : 10,1 nuits chacun.</Exemple>
              </dd>
            </div>
            <div><dt className="inline font-semibold">Reprise : </dt><dd className="inline">nuits saisies depuis le tableur (« Compteurs de départ », plus bas).</dd></div>
            <div>
              <dt className="inline font-semibold">Écart nuits : </dt>
              <dd className="inline">
                (Nuits − Part attendue) + (Reprise − moyenne des reprises).
                <Exemple>7 nuits pour une part de 10,1 : −3,1. Reprise de 20 pour une moyenne de 30 : −10. Écart : −13,1.</Exemple>
              </dd>
            </div>
            <div><dt className="inline font-semibold">W-e / férié : </dt><dd className="inline">le même calcul pour les nuits du vendredi, samedi, dimanche et des jours fériés. Entre parenthèses : la part venue de la reprise.</dd></div>
            <div>
              <dt className="inline font-semibold">Jours de titulaire : </dt>
              <dd className="inline">
                journées 8h – 18h tenues comme titulaire : sa ville du lundi au vendredi, les 3 villes le samedi et le dimanche.
                La part est proratisée aux jours où l’agent pouvait travailler de jour : un agent « jour uniquement » y a sa part.
              </dd>
            </div>
            <div><dt className="inline font-semibold">Renforts Valence : </dt><dd className="inline">journées de perm de jour à Valence quand le titulaire n’est pas de Valence ; agents de Valence seulement. Comptées à part des jours de titulaire.</dd></div>
            <div><dt className="inline font-semibold">Hors rotation : </dt><dd className="inline">vos créneaux comptent pour vous, sans part ni écart ; ils réduisent d’autant la part des agents.</dd></div>
          </dl>
        </section>
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="mb-1 font-bold">Lire l’écart</h2>
            <ul className="flex flex-col gap-1.5">
              <li><Ecart valeur={2} /> a fait 2 nuits de plus que sa part : en avance.</li>
              <li><Ecart valeur={-3} /> a fait 3 nuits de moins : en retrait, il passera en premier.</li>
              <li><span className="text-attenue">0,3</span> en gris : à l’équilibre (moins d’une demi-nuit).</li>
              <li>La somme des écarts fait à peu près zéro : l’avance des uns est le retrait des autres.</li>
              <li><strong>±1 à ±4 est normal :</strong> un bloc, c’est 3 ou 4 nuits d’un coup, on ne peut pas être plus fin.</li>
            </ul>
          </div>
          <div>
            <h2 className="mb-1 font-bold">Ce qu’en fait la génération</h2>
            <p>
              Elle rattrape les écarts : plus de blocs pour ceux en retrait, du repos pour ceux en avance. « Écart w-e » sert
              aux week-ends, le reste de « Écart nuits » aux semaines, « Écart renforts » aux renforts. Les jours de titulaire viennent avec les blocs et s’équilibrent avec eux. Les règles passent
              avant : aptitudes, indisponibilités, alternances, jamais deux blocs de suite.
            </p>
          </div>
          <div>
            <h2 className="mb-1 font-bold">Les dates</h2>
            <p>
              Par défaut : du lendemain des compteurs du tableur à la fin du dernier planning publié. C’est la vue complète,
              celle de la génération. Si vous avancez la date de début, la reprise est quand même ajoutée : pour une période
              seule, regardez « Nuits » et « Part attendue ». Cochez « Inclure les brouillons » pour voir l’effet d’un brouillon
              avant de le publier.
            </p>
          </div>
        </section>
      </div>
    </details>
  );
}

const GROUPE = {
  nuit: 'bg-nuit text-nuit-texte',
  jour: 'bg-jour text-[#6b4e0a]',
  renfort: 'bg-renfort text-ok',
};

function TableauEquite({ bilan, lignes, annuaire }: { bilan: BilanEquite; lignes: LigneEquiteVue[]; annuaire: Map<string, AgentVue> }) {
  const sous = 'px-3 pb-2 pt-1.5 font-semibold';
  const ecart = `bg-[#f6f8f7] ${sous}`;
  return (
    <table className="w-full min-w-[900px] border-collapse text-sm tabular-nums">
      <caption className="px-4 pt-3 text-left text-xs text-attenue">
        Du {dateFr(bilan.debut!)} au {dateFr(bilan.fin!)}
        {bilan.repriseAu ? `, plus la reprise du tableur arrêtée au ${dateFr(bilan.repriseAu)} (entre parenthèses)` : ''}.
        ▲ en avance sur sa part, ▼ en retrait.
      </caption>
      <thead className="text-left text-xs">
        <tr>
          <th scope="col" rowSpan={2} className="border-b border-trait p-3 align-bottom text-attenue">Agent</th>
          <th scope="colgroup" colSpan={6} className={`border-l-4 border-surface px-3 py-1.5 ${GROUPE.nuit}`}>Nuits · 18h – 8h, les 3 villes</th>
          <th scope="colgroup" colSpan={3} className={`border-l-4 border-surface px-3 py-1.5 ${GROUPE.jour}`}>Jours de titulaire · 8h – 18h</th>
          <th scope="colgroup" colSpan={2} className={`border-l-4 border-surface px-3 py-1.5 ${GROUPE.renfort}`}>Renforts Valence · 8h – 18h</th>
        </tr>
        <tr className="border-b border-trait text-attenue">
          <th scope="col" className={`border-l-4 border-surface ${sous}`}>Faites</th>
          <th scope="col" className={sous}>Part</th>
          <th scope="col" className={sous}>Reprise</th>
          <th scope="col" className={ecart}>Écart</th>
          <th scope="col" className={sous}>dont w-e / férié</th>
          <th scope="col" className={ecart}>Écart w-e</th>
          <th scope="col" className={`border-l-4 border-surface ${sous}`}>Faits</th>
          <th scope="col" className={sous}>Part</th>
          <th scope="col" className={ecart}>Écart</th>
          <th scope="col" className={`border-l-4 border-surface ${sous}`}>Faits</th>
          <th scope="col" className={ecart}>Écart</th>
        </tr>
      </thead>
      <tbody>
        {lignes.map((l) => <Ligne key={l.agentId} l={l} agent={annuaire.get(l.agentId)} />)}
      </tbody>
    </table>
  );
}

/** « 12 (+40) » : fait sur la période, plus la reprise du tableur. */
function Fait({ fait, reprise, fort = false }: { fait: number; reprise: number; fort?: boolean }) {
  return (
    <>
      <span className={fort ? 'font-semibold' : ''}>{fait}</span>
      {reprise > 0 && <span className="text-attenue"> (+{reprise})</span>}
    </>
  );
}

function Ligne({ l, agent }: { l: LigneEquiteVue; agent: AgentVue | undefined }) {
  const admin = !l.ecart;
  const horsValence = l.attendu?.renforts === null;
  const bord = 'border-l-4 border-surface';
  return (
    <tr className={`border-b border-trait last:border-0 ${admin ? 'text-attenue' : ''}`}>
      <th scope="row" className="p-3 text-left font-normal">
        <span className="flex items-center gap-2">
          <Pastille agent={agent} />
          {admin && <span className="text-xs">hors rotation</span>}
        </span>
      </th>
      <td className={`${bord} p-3 font-semibold`}>{l.fait.nuits}</td>
      <td className="p-3">{l.attendu ? nombre(l.attendu.nuits) : '–'}</td>
      <td className="p-3">{l.reprise.nuits || '–'}</td>
      <td className="bg-[#f6f8f7] p-3"><Ecart valeur={l.ecart?.nuits} /></td>
      <td className="p-3"><Fait fait={l.fait.nuitsWeekendFerie} reprise={l.reprise.nuitsWeekendFerie} /></td>
      <td className="bg-[#f6f8f7] p-3"><Ecart valeur={l.ecart?.nuitsWeekendFerie} /></td>
      <td className={`${bord} p-3`}><Fait fait={l.fait.jours} reprise={l.reprise.jours} fort /></td>
      <td className="p-3">{l.attendu ? nombre(l.attendu.jours) : '–'}</td>
      <td className="bg-[#f6f8f7] p-3"><Ecart valeur={l.ecart?.jours} /></td>
      <td className={`${bord} p-3`}>
        {horsValence ? <span className="text-attenue">–</span> : <Fait fait={l.fait.renforts} reprise={l.reprise.renforts} fort />}
      </td>
      <td className="bg-[#f6f8f7] p-3"><Ecart valeur={l.ecart?.renforts} /></td>
    </tr>
  );
}

type Saisie = Record<string, { nuits: string; nuitsWeekendFerie: string; jours: string; renforts: string }>;

/** Compteurs de départ, repris du tableur : saisis ici, jamais dans le code. */
function Reprise({ agents, onEnregistre }: { agents: AgentVue[]; onEnregistre: () => void }) {
  const [au, setAu] = useState('');
  const [saisie, setSaisie] = useState<Saisie>({});
  const [erreur, setErreur] = useState<string[]>([]);
  const [ok, setOk] = useState(false);
  const rotation = agents.filter((a) => a.actif && a.rotation);

  useEffect(() => {
    api.reprises().then((r) => {
      setAu(r.au ?? '');
      setSaisie(Object.fromEntries(r.lignes.map((l) => [l.agentId, {
        nuits: String(l.nuits), nuitsWeekendFerie: String(l.nuitsWeekendFerie), jours: String(l.jours), renforts: String(l.renforts),
      }])));
    }).catch(() => undefined);
  }, []);

  const valeur = (id: string, cle: keyof Saisie[string]) => saisie[id]?.[cle] ?? '';
  const changer = (id: string, cle: keyof Saisie[string], v: string) => {
    setOk(false);
    setSaisie((s) => ({ ...s, [id]: { nuits: '', nuitsWeekendFerie: '', jours: '', renforts: '', ...s[id], [cle]: v.replace(/\D/g, '') } }));
  };

  async function enregistrer() {
    setErreur([]);
    // Un agent sans aucun chiffre n'a pas de reprise (nouvel arrivant).
    const lignes = rotation.map((a) => String(a.id)).filter((id) => ['nuits', 'nuitsWeekendFerie', 'jours', 'renforts'].some((k) => valeur(id, k as 'nuits')))
      .map((id) => ({
        agentId: id, nuits: Number(valeur(id, 'nuits') || 0),
        nuitsWeekendFerie: Number(valeur(id, 'nuitsWeekendFerie') || 0), jours: Number(valeur(id, 'jours') || 0),
        renforts: Number(valeur(id, 'renforts') || 0),
      }));
    try {
      await api.enregistrerReprises({ au, lignes });
      setOk(true);
      onEnregistre();
    } catch (e) {
      setErreur(e instanceof ErreurApi ? [e.message, ...e.problemes] : ['Enregistrement impossible.']);
    }
  }

  const champ = 'min-h-10 w-20 rounded-lg border border-[#7d878e] bg-surface px-2 text-base tabular-nums focus-visible:border-nuit';
  return (
    <section aria-labelledby="reprise-h" className="mt-8 flex max-w-3xl flex-col gap-3 rounded-2xl border border-trait bg-surface p-5">
      <h2 id="reprise-h" className="text-2xl font-bold [font-stretch:85%]">Compteurs de départ</h2>
      <p className="text-sm text-attenue">
        Les totaux du tableur, pour que la génération tienne compte de ce qui a été fait avant le site. Ils comptent
        par rapport à la moyenne des agents saisis : laissez vide un agent arrivé récemment. Les nuits saisies ne
        comptent pas pour un agent qui n’est pas apte de nuit : il n’a pas de retard de nuits à rattraper.
      </p>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Arrêtés au
        <input type="date" className={`${CHAMP} max-w-xs`} value={au} onChange={(e) => { setOk(false); setAu(e.target.value); }} />
      </label>
      <div className="overflow-x-auto">
        <table className="border-collapse text-sm">
          <thead>
            <tr className="text-left text-xs text-attenue">
              <th scope="col" className="py-2 pr-4">Agent</th>
              <th scope="col" className="px-2 py-2">Nuits</th>
              <th scope="col" className="px-2 py-2">dont w-e / férié</th>
              <th scope="col" className="px-2 py-2">Jours de titulaire</th>
              <th scope="col" className="px-2 py-2">Renforts Valence (jours)</th>
            </tr>
          </thead>
          <tbody>
            {rotation.map((a) => {
              const id = String(a.id);
              return (
                <tr key={id} className="border-t border-trait">
                  <th scope="row" className="py-1.5 pr-4 text-left"><Pastille agent={a} /></th>
                  <td className="px-2 py-1.5">
                    <input inputMode="numeric" className={champ} aria-label={`${a.initiales} : nuits`} value={valeur(id, 'nuits')}
                      onChange={(e) => changer(id, 'nuits', e.target.value)} />
                  </td>
                  <td className="px-2 py-1.5">
                    <input inputMode="numeric" className={champ} aria-label={`${a.initiales} : nuits de week-end ou férié`} value={valeur(id, 'nuitsWeekendFerie')}
                      onChange={(e) => changer(id, 'nuitsWeekendFerie', e.target.value)} />
                  </td>
                  <td className="px-2 py-1.5">
                    <input inputMode="numeric" className={champ} aria-label={`${a.initiales} : jours de titulaire`} value={valeur(id, 'jours')}
                      onChange={(e) => changer(id, 'jours', e.target.value)} />
                  </td>
                  <td className="px-2 py-1.5">
                    {a.ville === 'Valence'
                      ? <input inputMode="numeric" className={champ} aria-label={`${a.initiales} : renforts`} value={valeur(id, 'renforts')}
                          onChange={(e) => changer(id, 'renforts', e.target.value)} />
                      : <span className="text-attenue">–</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {erreur.length > 0 && <MessageErreur>{erreur.join(' ')}</MessageErreur>}
      {ok && <p role="status" className="rounded-lg bg-ok-fond px-3 py-2 text-sm font-semibold text-ok">Compteurs enregistrés.</p>}
      <div><Bouton variante="principal" disabled={!au} onClick={enregistrer}>Enregistrer les compteurs</Bouton></div>
    </section>
  );
}
