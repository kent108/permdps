import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  agentsDuBloc, ajouterJours, candidatsBloc, exclusParAlternance, candidatsCreneau, cleCreneau, clesRemplacees, compter, creneauxDuBloc, creneauxDuPlanning,
  estFerie, jourSemaine, joursOuvresDuBloc, nuitsDuRenfort, problemesBloc, renfortsDuBloc,
  type Agent, type Bloc, type Contexte, type Creneau, type NiveauAptitude, type Ville,
} from '@permdps/shared';
import {
  api, ErreurApi, type AgentVue, type LigneEquiteVue, type BlocVue, type DetailPeriode, type PeriodeResume,
} from './api';
import { aujourdhui, dateFr, libelleAlternance } from './format';
import { PlanningImprimable, TableauMensuel, ZoneImpression } from './Impression';
import { Bouton, CHAMP, Menu, MessageErreur } from './ui';

const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MOIS_LONGS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const JOURS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];

/** 2027-01-04 → « 4 janv. » */
const court = (iso: string) => `${Number(iso.slice(8))} ${MOIS[Number(iso.slice(5, 7)) - 1]}`;
const periodeCourte = (debut: string, fin: string) => `${court(debut)} → ${court(fin)} ${fin.slice(0, 4)}`;

function prochainLundi(iso: string): string {
  const j = jourSemaine(iso);
  return j === 1 ? iso : ajouterJours(iso, (8 - j) % 7);
}

type Annuaire = Map<string, AgentVue>;

function Pastille({ id, annuaire, taille = 'grande' }: { id: string | null; annuaire: Annuaire; taille?: 'grande' | 'petite' }) {
  const t = taille === 'grande' ? 'text-xl px-2 py-0.5' : 'text-sm px-1.5 py-0.5';
  if (!id) {
    return <span className={`rounded-md border-2 border-dashed border-action font-semibold text-action-texte ${taille === 'grande' ? 'px-2 py-0.5 text-sm' : 'px-1 text-xs'}`}>À pourvoir</span>;
  }
  const a = annuaire.get(id);
  return (
    <span className={`initiales rounded-md text-white shadow-[0_0_0_1.5px_rgba(255,255,255,0.8)] ${t}`} style={{ background: a?.couleur ?? '#58626C' }}>
      {a?.initiales ?? '?'}
    </span>
  );
}

// ---------------------------------------------------------------------------

export function Planning() {
  const [periodes, setPeriodes] = useState<PeriodeResume[]>([]);
  const [agents, setAgents] = useState<AgentVue[]>([]);
  const [ctx, setCtx] = useState<Contexte | null>(null);
  const [choisie, setChoisie] = useState<number | 'nouvelle' | null>(null);
  const [detail, setDetail] = useState<DetailPeriode | null>(null);
  const [erreur, setErreur] = useState('');
  const [mensuel, setMensuel] = useState(false);
  const fermerMensuel = useCallback(() => setMensuel(false), []);
  const [exportPeriode, setExportPeriode] = useState(false);
  const fermerExportPeriode = useCallback(() => setExportPeriode(false), []);

  const charger = useCallback(async () => {
    try {
      const [p, a, d] = await Promise.all([api.periodes(), api.agents(), api.disponibilites()]);
      setPeriodes(p);
      setAgents(a);
      setCtx({
        agents: a.filter((x) => x.actif).map((x) => ({ id: String(x.id), initiales: x.initiales, ville: x.ville as Ville, role: x.role, rotation: x.rotation })),
        aptitudes: d.aptitudes.map((x) => ({ agentId: String(x.agentId), niveau: x.niveau as NiveauAptitude, debut: x.debut, ...(x.fin && { fin: x.fin }) })),
        indisponibilites: d.indisponibilites.filter((x) => x.statut === 'acceptee')
          .map((x) => ({ agentId: String(x.agentId), debut: x.debut, ...(x.fin && { fin: x.fin }), type: x.type })),
        alternances: d.alternances.map((x) => ({ agentId: String(x.agentId), parite: x.parite, blocs: x.blocs, debut: x.debut, ...(x.fin && { fin: x.fin }) })),
      });
      setChoisie((c) => c ?? (p.find((x) => x.statut === 'brouillon') ?? p.at(-1))?.id ?? 'nouvelle');
    } catch (e) {
      setErreur(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    }
  }, []);

  useEffect(() => { charger(); }, [charger]);

  useEffect(() => {
    if (typeof choisie !== 'number') { setDetail(null); return; }
    api.periode(choisie).then(setDetail).catch((e) => setErreur(e instanceof ErreurApi ? e.message : 'Chargement impossible.'));
  }, [choisie]);

  const annuaire: Annuaire = useMemo(() => new Map(agents.map((a) => [String(a.id), a])), [agents]);

  async function apresChangement(d?: DetailPeriode) {
    if (d) setDetail(d);
    setPeriodes(await api.periodes());
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl font-bold [font-stretch:85%]">Planning</h1>
          <p className="max-w-[70ch] text-attenue">
            Générez un brouillon par période, ajustez les blocs, puis publiez. Rien n’est visible des agents avant la publication.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {periodes.length > 0 && (
            <Menu libelle="Exporter en PDF" choix={[
              ...(typeof choisie === 'number' && detail ? [{ libelle: 'Calendrier de la période affichée', onClick: () => setExportPeriode(true) }] : []),
              { libelle: 'Tableau mensuel (agents × jours)', onClick: () => setMensuel(true) },
            ]} />
          )}
          <Bouton variante="principal" onClick={() => setChoisie('nouvelle')}>Nouvelle période</Bouton>
        </div>
      </div>
      {erreur && <div className="mb-4"><MessageErreur>{erreur}</MessageErreur></div>}
      {mensuel && <ExportMensuel periodes={periodes} agents={agents} indisponibilites={ctx?.indisponibilites ?? []} onFermer={fermerMensuel} />}

      {periodes.length > 0 && (
        <nav aria-label="Périodes" className="mb-5 flex flex-wrap gap-2">
          {periodes.map((p) => (
            <button key={p.id} type="button" onClick={() => setChoisie(p.id)} aria-current={choisie === p.id ? 'page' : undefined}
              className={`flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm ${choisie === p.id ? 'border-nuit bg-[#e2e6f4] font-bold text-nuit' : 'border-trait bg-surface font-medium'}`}>
              {periodeCourte(p.debut, p.fin)}
              <Statut statut={p.statut} />
              {p.creneauxAPourvoir > 0 && (
                <span className="rounded-full bg-action-fond px-2 text-xs font-bold text-action-texte">{p.creneauxAPourvoir} à pourvoir</span>
              )}
            </button>
          ))}
        </nav>
      )}

      {choisie === 'nouvelle' && ctx && (
        <NouvellePeriode ctx={ctx} periodes={periodes} annuaire={annuaire}
          onCree={async (d) => { await apresChangement(d); setChoisie(d.periode.id); }}
          onAnnuler={periodes.length ? () => setChoisie(periodes.at(-1)!.id) : undefined} />
      )}

      {typeof choisie === 'number' && detail && ctx && detail.periode.id === choisie && (
        <VuePeriode detail={detail} ctx={ctx} annuaire={annuaire} exporter={exportPeriode} onFermerExport={fermerExportPeriode}
          onModifie={async (d) => { setDetail(d ?? await api.periode(detail.periode.id)); }}
          onPublie={apresChangement}
          onSupprime={async () => { setChoisie(null); setDetail(null); await charger(); }}
          rafraichirCompteurs={() => apresChangement()} />
      )}
    </main>
  );
}

/** PDF d'un mois, agents en lignes et jours en colonnes, toutes périodes confondues. */
function ExportMensuel({ periodes, agents, indisponibilites, onFermer }: {
  periodes: PeriodeResume[]; agents: AgentVue[]; indisponibilites: Contexte['indisponibilites']; onFermer: () => void;
}) {
  const [voirAbsences, setVoirAbsences] = useState(true);
  const liste: string[] = [];
  for (let m = periodes[0]!.debut.slice(0, 7); m <= periodes.at(-1)!.fin.slice(0, 7);) {
    liste.push(m);
    const [a, n] = m.split('-').map(Number) as [number, number];
    m = n === 12 ? `${a + 1}-01` : `${a}-${String(n + 1).padStart(2, '0')}`;
  }
  const courant = aujourdhui().slice(0, 7);
  const [mois, setMois] = useState(liste.includes(courant) ? courant : liste[0]!);
  const [creneaux, setCreneaux] = useState<Creneau[] | null>(null);
  const [erreur, setErreur] = useState('');

  const debutMois = `${mois}-01`;
  const finMois = `${mois}-31`;
  const concernees = periodes.filter((p) => p.debut <= finMois && p.fin >= debutMois);

  useEffect(() => {
    let actif = true;
    setCreneaux(null);
    Promise.all(concernees.map((p) => api.periode(p.id))).then((details) => {
      if (!actif) return;
      // Tous les agents, même désactivés : un ancien planning peut les citer.
      const moteur: Agent[] = agents.map((a) => ({ id: String(a.id), initiales: a.initiales, ville: a.ville as Ville, role: a.role, rotation: a.rotation }));
      setCreneaux(creneauxDuPlanning(details.flatMap((d) => d.blocs), moteur, details.flatMap((d) => d.affectations)));
    }).catch((e) => setErreur(e instanceof ErreurApi ? e.message : 'Chargement impossible.'));
    return () => { actif = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mois]);

  const nom = `${MOIS_LONGS[Number(mois.slice(5)) - 1]} ${mois.slice(0, 4)}`;
  return (
    <ZoneImpression titre={`Astreintes ${nom}`} onFermer={onFermer} outils={
      <>
        <label className="flex items-center gap-2 text-sm font-semibold">
          Mois
          <select className={`${CHAMP} min-h-10 font-normal capitalize`} value={mois} onChange={(e) => setMois(e.target.value)}>
            {liste.map((m) => <option key={m} value={m}>{MOIS_LONGS[Number(m.slice(5)) - 1]} {m.slice(0, 4)}</option>)}
          </select>
        </label>
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-nuit" checked={voirAbsences} onChange={(e) => setVoirAbsences(e.target.checked)} />
          Congés
        </label>
      </>
    }>
      {erreur && <MessageErreur>{erreur}</MessageErreur>}
      {!creneaux && !erreur && <p role="status" className="text-attenue">Chargement…</p>}
      {creneaux && (
        <TableauMensuel mois={mois} creneaux={creneaux} agents={agents}
          brouillon={concernees.some((p) => p.statut === 'brouillon')}
          couvert={(d) => concernees.some((p) => p.debut <= d && d <= p.fin)}
          indisponible={voirAbsences
            // Seuls les congés : une indisponibilité ponctuelle reste privée.
            ? (id, d) => indisponibilites.some((x) => x.type === 'conges' && x.agentId === id && x.debut <= d && (!x.fin || d <= x.fin))
            : undefined} />
      )}
    </ZoneImpression>
  );
}

function Statut({ statut }: { statut: 'brouillon' | 'publiee' }) {
  return statut === 'publiee'
    ? <span className="rounded-full bg-ok-fond px-2 text-xs font-bold text-ok">Publié</span>
    : <span className="rounded-full bg-[#e2e6f4] px-2 text-xs font-bold text-nuit">Brouillon</span>;
}

// ---------------------------------------------------------------------------

function NouvellePeriode({ ctx, periodes, annuaire, onCree, onAnnuler }: {
  ctx: Contexte; periodes: PeriodeResume[]; annuaire: Annuaire;
  onCree: (d: DetailPeriode) => void; onAnnuler?: () => void;
}) {
  const suite = periodes.length ? ajouterJours(periodes.at(-1)!.fin, 1) : prochainLundi(aujourdhui());
  const [debut, setDebut] = useState(suite);
  const [semaines, setSemaines] = useState(13);
  const [nuits, setNuits] = useState('');
  const [minimum, setMinimum] = useState(true);
  const [erreur, setErreur] = useState<{ message: string; problemes: string[] } | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const lundi = !!debut && jourSemaine(debut) === 1;
  const fin = lundi ? ajouterJours(debut, semaines * 7 - 1) : null;
  const joursSeulement = ctx.agents.filter((a) => ctx.aptitudes.some((x) => x.agentId === a.id && x.niveau === 'jour'
    && (!fin || (x.debut <= fin && (!x.fin || x.fin >= debut)))));

  async function generer() {
    setEnvoi(true);
    setErreur(null);
    try {
      onCree(await api.genererPeriode({ debut, semaines, nuitsDelegueesA: nuits || null, minimum }));
    } catch (e) {
      setErreur(e instanceof ErreurApi ? { message: e.message, problemes: e.problemes } : { message: 'Génération impossible.', problemes: [] });
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section aria-labelledby="gen-h" className="flex max-w-3xl flex-col gap-4 rounded-2xl border border-trait bg-surface p-6">
      <div>
        <h2 id="gen-h" className="text-2xl font-bold [font-stretch:85%]">Générer un brouillon</h2>
        <p className="mt-1 text-sm text-attenue">
          Chaque bloc (lundi – jeudi, puis vendredi – dimanche) reçoit un titulaire, et un renfort de jour à Valence si le titulaire
          n’en est pas. Le moteur respecte les restrictions, les indisponibilités, les alternances et le non-enchaînement.
          Il rattrape les écarts de la page Équité (compteurs du tableur et plannings publiés) : un agent en retrait reçoit
          plus de blocs, un agent en avance est mis au repos. Semaines, week-ends et renforts sont équilibrés séparément.
        </p>
      </div>
      <div className="flex flex-wrap gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Premier lundi
          <input type="date" className={CHAMP} value={debut} onChange={(e) => setDebut(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Durée
          <select className={CHAMP} value={semaines} onChange={(e) => setSemaines(Number(e.target.value))}>
            {[4, 8, 9, 13, 17, 26].map((n) => <option key={n} value={n}>{n} semaines{n === 13 ? ' (un trimestre)' : ''}</option>)}
          </select>
        </label>
      </div>
      <p className={`text-sm ${lundi ? 'text-attenue' : 'font-semibold text-action-texte'}`}>
        {lundi ? `Du lundi ${dateFr(debut)} au dimanche ${dateFr(fin!)}.` : 'Choisissez un lundi.'}
      </p>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Nuits des week-ends tenus par un agent apte de jour uniquement
        <select className={`${CHAMP} max-w-md font-normal`} value={nuits} onChange={(e) => setNuits(e.target.value)}>
          <option value="">Personne : ces agents ne tiennent pas de week-end (seulement des semaines)</option>
          {ctx.agents.map((a) => (
            <option key={a.id} value={a.id}>{annuaire.get(a.id)?.initiales}{!a.rotation ? ' (hors rotation, compté dans l’équité)' : ''}</option>
          ))}
        </select>
        <span className="font-normal text-attenue">
          {joursSeulement.length
            ? `Concerné sur la période : ${joursSeulement.map((a) => a.initiales).join(', ')}.`
            : 'Aucun agent n’a de restriction « jour uniquement » sur la période.'}
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm font-semibold">
        <input type="checkbox" className="mt-0.5 size-4 accent-nuit" checked={minimum} onChange={(e) => setMinimum(e.target.checked)} />
        <span>
          Chacun tient au moins une semaine et un week-end
          <span className="block font-normal text-attenue">S’il y est apte. Décochez pour rattraper plus vite les écarts : un agent en avance peut alors n’avoir aucun bloc d’un type.</span>
        </span>
      </label>
      <Alternances ctx={ctx} annuaire={annuaire} debut={debut} fin={fin} />
      {erreur && <MessageErreur>{erreur.message} {erreur.problemes.join(' ')}</MessageErreur>}
      <div className="flex flex-wrap gap-2">
        <Bouton variante="principal" className="min-h-12 px-5 text-base" disabled={!lundi || envoi} onClick={generer}>
          {envoi ? 'Génération…' : 'Générer un brouillon'}
        </Bouton>
        {onAnnuler && <Bouton onClick={onAnnuler}>Annuler</Bouton>}
      </div>
    </section>
  );
}

/** Rappel des alternances prises en compte par la génération (saisies dans la fiche de chaque agent). */
function Alternances({ ctx, annuaire, debut, fin }: { ctx: Contexte; annuaire: Annuaire; debut: string; fin: string | null }) {
  const liste = (ctx.alternances ?? []).filter((a) => !fin || (a.debut <= fin && (!a.fin || a.fin >= debut)));
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <p className="font-semibold">Alternances prises en compte</p>
      {liste.length === 0
        ? <p className="text-attenue">Aucune. Elles se saisissent dans la fiche de l’agent (page Agents).</p>
        : (
          <ul className="flex flex-col gap-1">
            {liste.map((a, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <Pastille id={a.agentId} annuaire={annuaire} taille="petite" />
                {libelleAlternance(a)}{a.fin ? ` jusqu’au ${dateFr(a.fin)}` : ''}{a.debut > debut ? ` à partir du ${dateFr(a.debut)}` : ''}
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function VuePeriode({ detail, ctx, annuaire, exporter, onFermerExport, onModifie, onPublie, onSupprime, rafraichirCompteurs }: {
  detail: DetailPeriode; ctx: Contexte; annuaire: Annuaire;
  /** Aperçu PDF du calendrier de la période (ouvert depuis le menu « Exporter en PDF »). */
  exporter: boolean; onFermerExport: () => void;
  /** Après une modification : le détail renvoyé par le serveur, ou à recharger. */
  onModifie: (d?: DetailPeriode) => void; onPublie: (d: DetailPeriode) => void; onSupprime: () => void; rafraichirCompteurs: () => void;
}) {
  const { periode, blocs } = detail;
  const [vue, setVue] = useState<'blocs' | 'mois'>('blocs');
  const [selection, setSelection] = useState<string | null>(null);
  const [confirmer, setConfirmer] = useState<'publier' | 'supprimer' | 'regenerer' | null>(null);
  const [saisie, setSaisie] = useState('');
  const [nuits, setNuits] = useState('');
  const [minimum, setMinimum] = useState(true);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');

  const tous = useMemo(() => [...detail.voisins, ...blocs].sort((a, b) => a.debut.localeCompare(b.debut)), [detail.voisins, blocs]);
  // Avec les blocs voisins, pour le non-enchaînement ; la période seule pour l'affichage.
  const creneauxTous = useMemo(() => creneauxDuPlanning(tous, ctx.agents, detail.affectations), [tous, ctx.agents, detail.affectations]);
  const creneaux = useMemo(() => creneauxTous.filter((c) => blocs.some((b) => b.id === c.blocId)), [creneauxTous, blocs]);
  const problemes = useMemo(() => new Map(blocs.map((b) => [b.id, problemesBloc(ctx, b, tous)])), [blocs, ctx, tous]);
  const aPourvoir = creneaux.filter((c) => !c.agentId).length;
  const aRevoir = [...problemes.values()].filter((p) => p.length).length;
  const bloc = blocs.find((b) => b.id === selection) ?? null;

  const brouillon = periode.statut === 'brouillon';
  const demander = (action: 'publier' | 'supprimer' | 'regenerer') => { setConfirmer(action); setSaisie(''); setErreur(''); };

  async function agir(action: 'publier' | 'supprimer' | 'regenerer') {
    setErreur('');
    setEnvoi(true);
    try {
      if (action === 'publier') onPublie(await api.publierPeriode(periode.id));
      else if (action === 'regenerer') { setSelection(null); onPublie(await api.regenererPeriode(periode.id, nuits || null, minimum)); }
      else { await api.supprimerPeriode(periode.id, brouillon ? undefined : saisie.trim()); onSupprime(); }
      setConfirmer(null);
    } catch (e) {
      setErreur(e instanceof ErreurApi ? e.message : 'Action impossible.');
    } finally {
      setEnvoi(false);
    }
  }

  // Régénérer garde les semaines déjà commencées.
  let depart = periode.debut;
  while (depart <= aujourdhui()) depart = ajouterJours(depart, 7);
  const commencees = blocs.filter((b) => b.debut < depart).length;
  const confirmationOk = confirmer !== 'supprimer' || brouillon || saisie.trim() === 'SUPPRIMER';
  return (
    <section aria-labelledby="periode-h" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-[70ch]">
          <h2 id="periode-h" className="text-3xl font-bold [font-stretch:85%]">
            {brouillon ? 'Brouillon' : 'Planning publié'} : du {dateFr(periode.debut)} au {dateFr(periode.fin)}
          </h2>
          <p className="mt-1 text-[#3b444d]">
            {blocs.length} blocs
            {aPourvoir > 0 && <>, <strong className="text-action-texte">{aPourvoir} créneau{aPourvoir > 1 ? 'x' : ''} à pourvoir</strong></>}
            {aRevoir > 0 && <>, <strong className="text-action-texte">{aRevoir} bloc{aRevoir > 1 ? 's' : ''} à revoir</strong></>}
            {aPourvoir === 0 && aRevoir === 0 && ', tout est couvert'}.
          </p>
          <p className="mt-1 text-sm text-attenue">
            {brouillon
              ? 'Visible par vous seul jusqu’à la publication. Cliquez sur un bloc pour changer le titulaire, le renfort ou les nuits, ou un seul créneau.'
              : `Publié le ${dateFr(periode.publieLe!.slice(0, 10))}. Cliquez sur un bloc pour le modifier en entier ou créneau par créneau : c’est visible tout de suite.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {brouillon && (
            <Bouton variante="principal" className="min-h-12 px-5 text-base" onClick={() => demander('publier')}>Publier le planning</Bouton>
          )}
          <Bouton className="min-h-12" onClick={() => demander('regenerer')}>Régénérer</Bouton>
          <span className="flex items-center border-l border-trait pl-2">
            <Bouton variante="danger" className="min-h-12" onClick={() => demander('supprimer')}>{brouillon ? 'Supprimer le brouillon' : 'Supprimer'}</Bouton>
          </span>
        </div>
      </div>

      {confirmer && (
        <div role="alertdialog" aria-labelledby="conf-h" aria-describedby="conf-d"
          className={`flex flex-col gap-3 rounded-xl bg-surface p-4 ${confirmer === 'publier' ? 'border border-trait' : 'border-2 border-action'}`}>
          <p id="conf-h" className="font-semibold">
            {confirmer === 'publier' && `Publier ? Tous les agents verront ce planning.${aPourvoir ? ` ${aPourvoir} créneau${aPourvoir > 1 ? 'x restent' : ' reste'} à pourvoir.` : ''}`}
            {confirmer === 'regenerer' && 'Régénérer cette période avec les agents et les restrictions d’aujourd’hui ?'}
            {confirmer === 'supprimer' && (brouillon ? 'Supprimer ce brouillon ?' : 'Supprimer ce planning publié ?')}
          </p>
          {confirmer !== 'publier' && (
            <ul id="conf-d" className="list-disc pl-5 text-sm text-[#3b444d]">
              {confirmer === 'regenerer' && (
                <>
                  {commencees > 0 && <li>Les {commencees} blocs des semaines déjà commencées sont gardés tels quels.</li>}
                  <li>Les autres blocs sont recalculés : vos modifications, les créneaux changés un par un et les échanges sur ces blocs sont perdus.</li>
                  {!brouillon && <li><strong>La période repasse en brouillon</strong> : les agents ne la voient plus jusqu’à ce que vous la republiiez.</li>}
                </>
              )}
              {confirmer === 'supprimer' && (
                <>
                  <li>Les blocs, les créneaux modifiés et les échanges de cette période sont effacés. C’est définitif.</li>
                  {!brouillon && <li>Les agents ne verront plus ces dates dans leur planning.</li>}
                </>
              )}
            </ul>
          )}
          {confirmer === 'regenerer' && (
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              Nuits des week-ends tenus par un agent apte de jour uniquement
              <select className={`${CHAMP} max-w-md font-normal`} value={nuits} onChange={(e) => setNuits(e.target.value)}>
                <option value="">Personne : ces agents ne tiennent pas de week-end (seulement des semaines)</option>
                {ctx.agents.map((a) => (
                  <option key={a.id} value={a.id}>{annuaire.get(a.id)?.initiales}{!a.rotation ? ' (hors rotation, compté dans l’équité)' : ''}</option>
                ))}
              </select>
            </label>
          )}
          {confirmer === 'regenerer' && (
            <label className="flex items-start gap-2 text-sm font-semibold">
              <input type="checkbox" className="mt-0.5 size-4 accent-nuit" checked={minimum} onChange={(e) => setMinimum(e.target.checked)} />
              <span>
                Chacun tient au moins une semaine et un week-end
                <span className="block font-normal text-attenue">S’il y est apte. Décochez pour rattraper plus vite les écarts : un agent en avance peut alors n’avoir aucun bloc d’un type.</span>
              </span>
            </label>
          )}
          {confirmer === 'supprimer' && !brouillon && (
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              Pour confirmer, tapez SUPPRIMER
              <input className={`${CHAMP} max-w-xs font-normal`} value={saisie} onChange={(e) => setSaisie(e.target.value)}
                autoComplete="off" spellCheck={false} autoFocus />
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <Bouton variante="principal" disabled={envoi || !confirmationOk} onClick={() => agir(confirmer)}>
              {{ publier: 'Oui, publier', regenerer: envoi ? 'Calcul…' : 'Oui, régénérer', supprimer: 'Oui, supprimer' }[confirmer]}
            </Bouton>
            <Bouton onClick={() => setConfirmer(null)}>Annuler</Bouton>
          </div>
        </div>
      )}
      {erreur && <MessageErreur>{erreur}</MessageErreur>}
      {exporter && (
        <ZoneImpression titre={`Astreintes du ${dateFr(periode.debut)} au ${dateFr(periode.fin)}`.replaceAll('/', '-')} onFermer={onFermerExport}>
          <PlanningImprimable debut={periode.debut} fin={periode.fin} statut={periode.statut} creneaux={creneaux} annuaire={annuaire} />
        </ZoneImpression>
      )}

      <div role="tablist" aria-label="Affichage" className="flex gap-1">
        {([['blocs', 'Blocs'], ['mois', 'Vue mois']] as const).map(([id, libelle]) => (
          <button key={id} type="button" role="tab" aria-selected={vue === id} onClick={() => setVue(id)}
            className={`min-h-10 rounded-lg px-3 text-sm ${vue === id ? 'bg-[#e2e6f4] font-bold text-nuit' : 'font-medium'}`}>
            {libelle}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[999_1_600px] overflow-x-auto rounded-2xl border border-trait bg-surface p-4">
          {vue === 'blocs'
            ? <GrilleBlocs blocs={blocs} annuaire={annuaire} problemes={problemes} selection={selection} onChoisir={setSelection}
                modifies={new Set(creneaux.filter((c) => c.modifie).map((c) => c.blocId))} />
            : <VueMois periode={periode} blocs={blocs} creneaux={creneaux} annuaire={annuaire} selection={selection} onChoisir={setSelection} />}
        </div>
        {/* Reste visible pendant qu'on fait défiler la grille. */}
        {/* Zone qui défile : atteignable au clavier (tabIndex) et annoncée comme une région. */}
        <div tabIndex={0} role="region" aria-label={bloc ? 'Édition du bloc' : 'Répartition'}
          className="flex min-w-0 flex-[1_1_300px] flex-col gap-4 rounded-2xl border border-trait bg-surface p-5
          lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto">
          {bloc
            ? <EditionBloc key={bloc.id} bloc={bloc} tous={tous} ctx={ctx} annuaire={annuaire} problemes={problemes.get(bloc.id) ?? []}
                creneaux={creneauxTous} affectations={detail.affectations}
                onFermer={() => setSelection(null)}
                onEnregistre={(d) => { onModifie(d); rafraichirCompteurs(); }} />
            : <Repartition ctx={ctx} blocs={blocs} creneaux={creneaux} annuaire={annuaire} fin={periode.fin} />}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------

function GrilleBlocs({ blocs, annuaire, problemes, selection, onChoisir, modifies }: {
  blocs: BlocVue[]; annuaire: Annuaire; problemes: Map<string, string[]>; selection: string | null; onChoisir: (id: string) => void;
  /** Blocs dont au moins un créneau a changé de main (échange ou modification de l'admin). */
  modifies: Set<string>;
}) {
  const semaines: [BlocVue, BlocVue | undefined][] = [];
  for (let i = 0; i < blocs.length; i += 2) semaines.push([blocs[i]!, blocs[i + 1]]);
  return (
    <div className="flex min-w-[600px] flex-col gap-1.5">
      <div aria-hidden="true" className="grid grid-cols-[116px_minmax(0,4fr)_minmax(0,3fr)] gap-1.5 text-xs font-semibold text-attenue">
        <span /><span>Lundi – jeudi</span><span>Vendredi – dimanche</span>
      </div>
      {semaines.map(([s, w], i) => (
        <div key={s.id} className="grid grid-cols-[116px_minmax(0,4fr)_minmax(0,3fr)] gap-1.5">
          <div className="self-center text-xs leading-tight">
            <div className="font-bold">Semaine {i + 1}</div>
            <div className="text-attenue">{court(s.debut)} – {court(ajouterJours(s.debut, 6))}</div>
          </div>
          {[s, w].map((b) => b && (
            <CaseBloc key={b.id} bloc={b} annuaire={annuaire} problemes={problemes.get(b.id) ?? []}
              choisi={selection === b.id} onClick={() => onChoisir(b.id)} modifie={modifies.has(b.id)} />
          ))}
        </div>
      ))}
    </div>
  );
}

function CaseBloc({ bloc, annuaire, problemes, choisi, onClick, modifie }: {
  bloc: BlocVue; annuaire: Annuaire; problemes: string[]; choisi: boolean; onClick: () => void; modifie: boolean;
}) {
  const t = bloc.titulaireId ? annuaire.get(bloc.titulaireId) : undefined;
  const besoinRenfort = !!t && t.ville !== 'Valence';
  const renforts = renfortsDuBloc(bloc);
  // La même personne tous les jours : une seule pastille.
  const renfortsAffiches = new Set(renforts).size === 1 ? renforts.slice(0, 1) : renforts;
  const vide = !bloc.titulaireId || (besoinRenfort && renforts.some((id) => !id));
  const libelle = `${bloc.type === 'semaine' ? 'Semaine' : 'Week-end'} du ${dateFr(bloc.debut)}, titulaire ${t?.initiales ?? 'à pourvoir'}`;
  return (
    <button type="button" onClick={onClick} aria-pressed={choisi} aria-label={libelle}
      className={`flex min-h-15 flex-col items-start justify-center gap-0.5 rounded-lg px-3 py-2 text-left
        ${bloc.type === 'weekend' ? 'bg-[#e2e6f4]' : 'bg-[#f6f8f7]'}
        ${problemes.length || vide ? 'border-2 border-dashed border-action' : 'border border-trait'}
        ${choisi ? 'outline-3 outline-offset-2 outline-nuit' : ''}`}>
      <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <Pastille id={bloc.titulaireId} annuaire={annuaire} />
        {t && <span className="text-xs text-attenue">{t.ville}</span>}
        {problemes.length > 0 && <span className="rounded-md bg-action-fond px-1.5 text-xs font-bold text-action-texte">À revoir</span>}
        {modifie && <span className="rounded-md bg-ok-fond px-1.5 text-xs font-bold text-ok" title="Au moins un créneau a changé de main (échange ou modification) : voir le détail du bloc">Modifié</span>}
      </span>
      {(besoinRenfort || bloc.nuitId) && (
        <span className="flex flex-wrap items-center gap-1 text-xs text-attenue">
          {besoinRenfort && <>{bloc.nuitsAuRenfort ? 'Renfort Valence + nuit' : 'Renfort Valence'} {renfortsAffiches.map((id, i) => <Pastille key={i} id={id} annuaire={annuaire} taille="petite" />)}</>}
          {bloc.nuitId && <>Nuits <Pastille id={bloc.nuitId} annuaire={annuaire} taille="petite" /></>}
        </span>
      )}
    </button>
  );
}

// ---------------------------------------------------------------------------

function VueMois({ periode, blocs, creneaux, annuaire, selection, onChoisir }: {
  periode: DetailPeriode['periode']; blocs: BlocVue[]; creneaux: Creneau[]; annuaire: Annuaire;
  selection: string | null; onChoisir: (id: string) => void;
}) {
  const mois: string[] = [];
  for (let d = periode.debut.slice(0, 7); d <= periode.fin.slice(0, 7);) {
    mois.push(d);
    const [a, m] = d.split('-').map(Number) as [number, number];
    d = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
  }
  const blocDuJour = (date: string) => blocs.find((b) => b.debut <= date && date <= ajouterJours(b.debut, b.type === 'semaine' ? 3 : 2));

  return (
    <div className="flex min-w-[640px] flex-col gap-8">
      {mois.map((m) => {
        const premier = `${m}-01`;
        const debutGrille = ajouterJours(premier, -(jourSemaine(premier) - 1));
        const jours: string[] = [];
        for (let d = debutGrille; d.slice(0, 7) <= m; d = ajouterJours(d, 1)) jours.push(d);
        while (jours.length % 7) jours.push(ajouterJours(jours.at(-1)!, 1));
        return (
          <section key={m} aria-label={`${MOIS_LONGS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`}>
            <h3 className="mb-2 text-lg font-bold capitalize">{MOIS_LONGS[Number(m.slice(5)) - 1]} {m.slice(0, 4)}</h3>
            <div className="grid grid-cols-7 gap-1">
              {JOURS.map((j) => <div key={j} className="text-xs font-semibold text-attenue">{j}</div>)}
              {jours.map((d) => {
                const b = d.slice(0, 7) === m ? blocDuJour(d) : undefined;
                if (!b) return <div key={d} className="min-h-20 rounded-md bg-fond/60" />;
                const jour = creneaux.filter((c) => c.date === d && c.moment === 'jour');
                const nuit = creneaux.find((c) => c.date === d && c.moment === 'nuit');
                return (
                  <button key={d} type="button" onClick={() => onChoisir(b.id)} aria-pressed={selection === b.id}
                    aria-label={`${dateFr(d)} : modifier le bloc`}
                    className={`flex min-h-20 flex-col gap-1 rounded-md border p-1 text-left ${selection === b.id ? 'border-nuit outline-2 outline-nuit' : 'border-trait'}`}>
                    <span className="text-xs font-semibold">
                      {Number(d.slice(8))}{estFerie(d) && <span className="ml-1 text-nuit">férié</span>}
                    </span>
                    <span className="flex flex-wrap gap-1">
                      {jour.map((c) => <Pastille key={c.role} id={c.agentId} annuaire={annuaire} taille="petite" />)}
                    </span>
                    {nuit && (
                      <span className="mt-auto flex items-center gap-1 rounded bg-nuit px-1 py-0.5 text-xs text-nuit-texte">
                        nuit <Pastille id={nuit.agentId} annuaire={annuaire} taille="petite" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------

function EditionBloc({ bloc, tous, ctx, annuaire, problemes, creneaux, affectations, onFermer, onEnregistre }: {
  bloc: BlocVue; tous: BlocVue[]; ctx: Contexte; annuaire: Annuaire; problemes: string[];
  creneaux: Creneau[]; affectations: DetailPeriode['affectations'];
  onFermer: () => void; onEnregistre: (d?: DetailPeriode) => void;
}) {
  const [choix, setChoix] = useState({ titulaireId: bloc.titulaireId, renfortIds: renfortsDuBloc(bloc), nuitId: bloc.nuitId, nuitsAuRenfort: !!bloc.nuitsAuRenfort });
  // Au clic sur un bloc, le clavier et le lecteur d'écran arrivent sur le panneau.
  const titre = useRef<HTMLHeadingElement>(null);
  useEffect(() => { titre.current?.focus({ preventScroll: true }); }, []);
  const [erreur, setErreur] = useState<string[]>([]);
  const [ok, setOk] = useState(false);

  const titulaire = ctx.agents.find((a) => a.id === choix.titulaireId);
  const besoinRenfort = !!titulaire && titulaire.ville !== 'Valence';
  // Sans renfort, les nuits ne peuvent pas lui revenir.
  const auRenfort = besoinRenfort && choix.nuitsAuRenfort;
  const propose: Bloc = { ...bloc, ...choix, renfortId: null, nuitsAuRenfort: auRenfort };
  const autres = tous.map((b) => (b.id === bloc.id ? propose : b));
  const c = candidatsBloc(ctx, propose, autres);
  const modifie = choix.titulaireId !== bloc.titulaireId || choix.nuitId !== bloc.nuitId
    || (besoinRenfort && choix.renfortIds.join() !== renfortsDuBloc(bloc).join()) || auRenfort !== !!bloc.nuitsAuRenfort;
  const fin = ajouterJours(bloc.debut, bloc.type === 'semaine' ? 3 : 2);
  const alternance = (a: Agent) => (exclusParAlternance(ctx, a.id, bloc) ? ' (écarté par son alternance)' : '');
  const modifiesIci = new Set(affectations.filter((a) => a.blocId === bloc.id).map(cleCreneau));
  const perdus = modifie ? clesRemplacees(bloc, { ...propose, renfortIds: besoinRenfort ? choix.renfortIds : null }, ctx.agents)
    .filter((k) => modifiesIci.has(k)).length : 0;

  async function enregistrer() {
    setErreur([]);
    try {
      const b = await api.modifierBloc(bloc.id, { ...choix, renfortIds: besoinRenfort ? choix.renfortIds : null, nuitsAuRenfort: auRenfort });
      onEnregistre();
      setChoix({ titulaireId: b.titulaireId, renfortIds: renfortsDuBloc({ ...bloc, ...b }), nuitId: b.nuitId ?? null, nuitsAuRenfort: !!b.nuitsAuRenfort });
      setOk(true);
    } catch (e) {
      setErreur(e instanceof ErreurApi ? [e.message, ...e.problemes] : ['Enregistrement impossible.']);
    }
  }

  return (
    <>
      <div>
        <p className="text-sm text-attenue">Du {dateFr(bloc.debut)} au {dateFr(fin)}</p>
        <h3 ref={titre} tabIndex={-1} className="text-2xl font-bold [font-stretch:85%] focus:outline-none">{bloc.type === 'semaine' ? 'Bloc semaine' : 'Bloc week-end'}</h3>
        <p className="mt-1 text-xs text-attenue">
          {bloc.type === 'semaine'
            ? 'Le titulaire fait les nuits pour les 3 villes et le jour sur sa ville.'
            : 'Vendredi en journée : règle de semaine. Du vendredi 18h au lundi 8h : jour et nuit pour les 3 villes.'}
        </p>
      </div>
      {problemes.length > 0 && !modifie && <MessageErreur>{problemes.join(' ')}</MessageErreur>}

      {besoinRenfort && (
        <label className="flex items-start gap-2 text-sm font-semibold">
          <input type="checkbox" className="mt-0.5 size-4 accent-nuit" checked={choix.nuitsAuRenfort}
            onChange={(e) => { setOk(false); setChoix({ ...choix, nuitsAuRenfort: e.target.checked, ...(e.target.checked && bloc.type === 'semaine' && { nuitId: null }) }); }} />
          <span>
            {bloc.type === 'semaine' ? 'Chaque nuit est assurée par le renfort Valence du jour' : 'La nuit du vendredi est assurée par le renfort Valence'}
            <span className="block font-normal text-attenue">Pour un titulaire apte de jour seulement : le renfort fait le jour à Valence puis la nuit.</span>
          </span>
        </label>
      )}
      {!(auRenfort && bloc.type === 'semaine') && (
        <ChoixAgent label={bloc.type === 'semaine' ? 'Nuits du lundi au jeudi' : auRenfort ? 'Nuits du samedi et du dimanche' : 'Nuits du week-end'}
          note={alternance} valeur={choix.nuitId} candidats={c.nuits} annuaire={annuaire}
          vide="Le titulaire" aide="À confier à quelqu’un d’autre seulement si le titulaire n’est apte que de jour."
          onChange={(v) => { setOk(false); setChoix({ ...choix, nuitId: v }); }} />
      )}
      <ChoixAgent label="Titulaire" note={alternance} valeur={choix.titulaireId} candidats={c.titulaires} annuaire={annuaire} vide="À pourvoir"
        onChange={(v) => { setOk(false); setChoix({ ...choix, titulaireId: v }); }} />
      {besoinRenfort && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold">Perm de jour à Valence (renfort), de 8h à 18h{nuitsDuRenfort(propose, titulaire ?? null).length > 0 && ', puis la nuit'}</legend>
          <div className={`grid gap-2 ${bloc.type === 'semaine' ? 'grid-cols-2' : ''}`}>
            {joursOuvresDuBloc(bloc).map((date, i) => (
              <ChoixAgent key={date} label={JOURS_LONGS[jourSemaine(date) - 1]!} note={alternance} valeur={choix.renfortIds[i] ?? null}
                candidats={c.renfortsJours[i] ?? []} annuaire={annuaire} vide="À pourvoir"
                onChange={(v) => { setOk(false); setChoix({ ...choix, renfortIds: choix.renfortIds.map((x, j) => (j === i ? v : x)) }); }} />
            ))}
          </div>
          {bloc.type === 'semaine' && <p className="text-xs font-normal text-attenue">En général une personne différente par jour. Une journée de renfort ne bloque pas les blocs voisins.</p>}
        </fieldset>
      )}
      <p className="text-xs text-attenue">
        Seules les personnes qui respectent les règles sont proposées : aptitude, indisponibilités, et pas de bloc juste avant ou juste après (sauf pour le renfort).
      </p>
      {perdus > 0 && (
        <p className="rounded-lg bg-action-fond px-3 py-2 text-sm text-action-texte">
          {perdus} créneau{perdus > 1 ? 'x' : ''} modifié{perdus > 1 ? 's' : ''} un par un (échange ou modification)
          {perdus > 1 ? ' reprendront' : ' reprendra'} ce choix.
        </p>
      )}
      {erreur.length > 0 && <MessageErreur>{erreur.join(' ')}</MessageErreur>}
      {ok && <p role="status" className="rounded-lg bg-ok-fond px-3 py-2 text-sm font-semibold text-ok">Bloc enregistré.</p>}
      <div className="flex flex-wrap gap-2">
        <Bouton variante="principal" disabled={!modifie} onClick={enregistrer}>Enregistrer le bloc</Bouton>
        <Bouton onClick={onFermer}>Fermer</Bouton>
      </div>
      <CreneauxBloc bloc={bloc} tous={tous} ctx={ctx} annuaire={annuaire} creneaux={creneaux} onEnregistre={onEnregistre} />
    </>
  );
}

const JOURS_LONGS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

function libelleCreneau(c: Creneau): string {
  if (c.moment === 'nuit') return 'Nuit · 18h – 8h';
  if (c.role === 'renfort') return 'Renfort Valence · 8h – 18h';
  return `Jour ${c.couverture === 'toutes' ? '3 villes' : c.couverture} · 8h – 18h`;
}

/** Le détail du bloc, créneau par créneau : l'admin peut en changer un seul, ou le laisser à pourvoir. */
function CreneauxBloc({ bloc, tous, ctx, annuaire, creneaux, onEnregistre }: {
  bloc: BlocVue; tous: BlocVue[]; ctx: Contexte; annuaire: Annuaire; creneaux: Creneau[];
  onEnregistre: (d: DetailPeriode) => void;
}) {
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [valeur, setValeur] = useState('');
  const [erreur, setErreur] = useState<string[]>([]);
  const [envoi, setEnvoi] = useState(false);

  const duBloc = creneaux.filter((c) => c.blocId === bloc.id);
  const prevus = new Map(creneauxDuBloc(bloc, ctx.agents).map((c) => [cleCreneau(c), c.agentId]));
  const dates = [...new Set(duBloc.map((c) => c.date))];

  function ouvrir(c: Creneau) {
    setOuvert(cleCreneau(c));
    setValeur(c.agentId ?? '');
    setErreur([]);
  }

  async function enregistrer(c: Creneau, agentId: string | null) {
    setEnvoi(true);
    setErreur([]);
    try {
      const d = await api.modifierCreneau({ blocId: c.blocId, date: c.date, moment: c.moment, role: c.role, agentId });
      setOuvert(null);
      onEnregistre(d);
    } catch (e) {
      setErreur(e instanceof ErreurApi ? [e.message, ...e.problemes] : ['Enregistrement impossible.']);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section aria-labelledby="creneaux-h" className="mt-2 flex flex-col gap-2 border-t border-trait pt-4">
      <h4 id="creneaux-h" className="text-lg font-bold">Créneau par créneau</h4>
      <p className="-mt-1 text-xs text-attenue">Pour remplacer quelqu’un sur un seul jour ou une seule nuit, sans toucher au reste du bloc.</p>
      {dates.map((date) => (
        <div key={date} className="flex flex-col gap-1">
          <p className="text-sm font-semibold">
            {JOURS_LONGS[jourSemaine(date) - 1]} {Number(date.slice(8))} {MOIS[Number(date.slice(5, 7)) - 1]}
            {estFerie(date) && <span className="ml-1 text-nuit">férié</span>}
          </p>
          <ul className="flex flex-col gap-1">
            {duBloc.filter((c) => c.date === date).map((c) => {
              const cle = cleCreneau(c);
              const prevu = prevus.get(cle) ?? null;
              const nuit = c.moment === 'nuit';
              if (ouvert !== cle) {
                return (
                  <li key={cle} className={`flex min-h-11 items-center gap-2 rounded-lg px-2 py-1 ${nuit ? 'bg-[#e2e6f4]' : 'bg-[#f6f8f7]'}`}>
                    <span className="min-w-0 flex-1 text-sm leading-tight">
                      {libelleCreneau(c).split(' · ')[0]}
                      <span className="block text-xs text-attenue">{libelleCreneau(c).split(' · ')[1]}</span>
                    </span>
                    {c.modifie && (
                      <span className="text-xs font-bold text-ok" title={`Prévu par le bloc : ${prevu ? annuaire.get(prevu)?.initiales : 'à pourvoir'}`}>
                        modifié
                      </span>
                    )}
                    <Pastille id={c.agentId} annuaire={annuaire} taille="petite" />
                    <button type="button" onClick={() => ouvrir(c)} aria-label={`Modifier : ${libelleCreneau(c)}, ${dateFr(date)}`}
                      className="min-h-9 rounded-md px-2 text-sm font-semibold text-nuit underline-offset-2 hover:underline">
                      Modifier
                    </button>
                  </li>
                );
              }
              const candidats = candidatsCreneau(ctx, c, tous, creneaux);
              const choix = valeur || null;
              return (
                <li key={cle} className="flex flex-col gap-2 rounded-lg border-2 border-nuit bg-surface p-3">
                  <label className="flex flex-col gap-1.5 text-sm font-semibold">
                    {libelleCreneau(c)}, {dateFr(date)}
                    <select className={`${CHAMP} font-normal`} value={valeur} onChange={(e) => setValeur(e.target.value)} autoFocus>
                      <option value="">À pourvoir</option>
                      {c.agentId && !candidats.some((a) => a.id === c.agentId) && (
                        <option value={c.agentId}>{annuaire.get(c.agentId)?.initiales ?? '?'} (actuel, ne respecte plus les règles)</option>
                      )}
                      {candidats.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.initiales}, {a.ville}{a.id === prevu ? ' (prévu par le bloc)' : ''}{!a.rotation ? ' (hors rotation, compté dans l’équité)' : ''}
                        </option>
                      ))}
                    </select>
                    <span className="text-xs font-normal text-attenue">
                      Seules les personnes aptes, disponibles, libres à ce moment et sans bloc voisin sont proposées.
                    </span>
                  </label>
                  {erreur.length > 0 && <MessageErreur>{erreur.join(' ')}</MessageErreur>}
                  <div className="flex flex-wrap gap-2">
                    <Bouton variante="principal" disabled={envoi || choix === c.agentId} onClick={() => enregistrer(c, choix)}>
                      {choix ? `Confier à ${annuaire.get(choix)?.initiales ?? '?'}` : 'Laisser à pourvoir'}
                    </Bouton>
                    {c.modifie && prevu !== c.agentId && (
                      <Bouton disabled={envoi} onClick={() => enregistrer(c, prevu)}>
                        Revenir au bloc ({prevu ? annuaire.get(prevu)?.initiales : 'à pourvoir'})
                      </Bouton>
                    )}
                    <Bouton variante="discret" onClick={() => setOuvert(null)}>Annuler</Bouton>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

function ChoixAgent({ label, valeur, candidats, annuaire, vide, aide, note, onChange }: {
  label: string; valeur: string | null; candidats: Agent[]; annuaire: Annuaire; vide: string; aide?: ReactNode;
  /** Précision affichée après le nom (ex. alternance). */
  note?: (a: Agent) => string;
  onChange: (v: string | null) => void;
}) {
  const horsRegles = valeur && !candidats.some((a) => a.id === valeur);
  return (
    <label className="flex flex-col gap-1.5 text-sm font-semibold">
      {label}
      <select className={`${CHAMP} font-normal`} value={valeur ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{vide}</option>
        {horsRegles && <option value={valeur}>{annuaire.get(valeur)?.initiales ?? '?'} (ne respecte pas les règles)</option>}
        {candidats.map((a) => (
          <option key={a.id} value={a.id}>
            {a.initiales}, {a.ville}{!a.rotation ? ' (hors rotation, compté dans l’équité)' : ''}{note?.(a) ?? ''}
          </option>
        ))}
      </select>
      {aide && <span className="text-xs font-normal text-attenue">{aide}</span>}
    </label>
  );
}

// ---------------------------------------------------------------------------

/** Délai souhaité entre deux blocs d'un même agent : en dessous, l'intervalle est signalé. */
const DELAI_JOURS = 21;
const signe = (n: number) => { const r = Math.round(n); return r > 0 ? `+${r}` : r < 0 ? `−${-r}` : '0'; };

function Repartition({ ctx, blocs, creneaux, annuaire, fin }: {
  ctx: Contexte; blocs: BlocVue[]; creneaux: Creneau[]; annuaire: Annuaire; fin: string;
}) {
  // Écart de chacun à la fin de la période, compteurs de départ et brouillons compris.
  const [ecarts, setEcarts] = useState<Map<string, LigneEquiteVue['ecart']>>(new Map());
  useEffect(() => {
    let actif = true;
    api.equite({ debut: '', fin, brouillons: true })
      .then((b) => { if (actif) setEcarts(new Map(b.lignes.map((l) => [l.agentId, l.ecart]))); })
      .catch(() => { if (actif) setEcarts(new Map()); });
    return () => { actif = false; };
  }, [fin, creneaux]);

  const cpt = compter(creneaux);
  const lignes = ctx.agents
    .map((a) => {
      const jours = blocs.filter((b) => agentsDuBloc(b).has(a.id)).map((b) => Date.parse(b.debut) / 86_400_000);
      const intervalles = jours.slice(1).map((j, i) => j - jours[i]!);
      return {
        a,
        semaines: blocs.filter((b) => b.type === 'semaine' && (b.titulaireId === a.id || b.nuitId === a.id)).length,
        weekends: blocs.filter((b) => b.type === 'weekend' && b.titulaireId === a.id).length,
        nuits: cpt.get(a.id)?.nuits ?? 0,
        renforts: cpt.get(a.id)?.renforts ?? 0,
        intervalle: intervalles.length ? Math.round(Math.min(...intervalles)) : null,
        ecart: ecarts.get(a.id)?.nuits ?? null,
      };
    })
    .filter((l) => l.a.rotation || l.nuits || l.semaines || l.weekends || l.renforts);
  const rapproches = lignes.filter((l) => l.intervalle !== null && l.intervalle < DELAI_JOURS).length;
  return (
    <>
      <h3 className="text-lg font-bold">Répartition</h3>
      <p className="-mt-2 text-xs text-attenue">Sur cette période. Vos créneaux d’admin sont comptés aussi.</p>
      <table className="w-full border-collapse text-sm tabular-nums">
        <thead>
          <tr className="text-left text-xs text-attenue">
            <th scope="col" className="py-1.5 pr-1">Agent</th>
            <th scope="col" className="px-1 py-1.5">Sem.</th>
            <th scope="col" className="whitespace-nowrap px-1 py-1.5">W-E</th>
            <th scope="col" className="px-1 py-1.5">Nuits</th>
            <th scope="col" className="px-1 py-1.5">Renf.</th>
            <th scope="col" className="px-1 py-1.5">Interv.</th>
            <th scope="col" className="py-1.5 pl-1">Écart</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((l) => (
            <tr key={l.a.id} className="border-t border-trait">
              <th scope="row" className="py-1.5 pr-1 text-left"><Pastille id={l.a.id} annuaire={annuaire} taille="petite" /></th>
              <td className="px-1 py-1.5">{l.semaines}</td>
              <td className="px-1 py-1.5">{l.weekends}</td>
              <td className="px-1 py-1.5">{l.nuits}</td>
              <td className="px-1 py-1.5">{l.renforts}</td>
              <td className={`whitespace-nowrap px-1 py-1.5 ${l.intervalle !== null && l.intervalle < DELAI_JOURS ? 'font-bold text-action-texte' : ''}`}>
                {l.intervalle === null ? '–' : `${l.intervalle} j`}
              </td>
              <td className="whitespace-nowrap py-1.5 pl-1">{l.ecart === null ? '–' : signe(l.ecart)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-attenue">
        <strong className="font-semibold">Sem.</strong> : blocs semaine tenus, nuits assurées pour un autre comprises.{' '}
        <strong className="font-semibold">Interv.</strong> : plus court intervalle entre deux blocs de l’agent (titulaire ou nuits, hors renfort)
        {rapproches > 0
          ? <> ; <strong className="text-action-texte">{rapproches} agent{rapproches > 1 ? 's ont' : ' a'} deux blocs à moins de 3 semaines</strong>.</>
          : ', 3 semaines au moins pour tous.'}{' '}
        <strong className="font-semibold">Écart</strong> : nuits en plus (+) ou en moins (−) que sa part à la fin de cette période, compteurs de départ compris.
      </p>
    </>
  );
}
