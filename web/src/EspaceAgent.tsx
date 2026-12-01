import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ajouterJours, creneauxDuPlanning, estFerie, jourSemaine, type Agent, type Creneau, type Ville,
} from '@permdps/shared';
import {
  api, ErreurApi, type DemandeEchange, type EchangeVue, type Moi, type PlanningPublie,
} from './api';
import { aujourdhui } from './format';
import { MesAbsences } from './MesAbsences';
import { LogoOrganisation } from './organisation';
import { Logo, MessageErreur } from './ui';

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const ABR = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const num = (iso: string) => Number(iso.slice(8));
const mois = (iso: string) => MOIS[Number(iso.slice(5, 7)) - 1]!;
/** « lundi 9 novembre » */
const dateLongue = (iso: string) => `${JOURS[jourSemaine(iso) - 1]} ${num(iso)} ${mois(iso)}`;
const lundiDe = (iso: string) => ajouterJours(iso, 1 - jourSemaine(iso));
/** Largeur du contenu : téléphone d'abord, un peu plus large sur tablette et ordinateur. */
/** Téléphone : une colonne étroite ; tablette : plus large ; PC : pleine largeur, onglets en haut. */
const LARGEUR = 'max-w-lg md:max-w-3xl lg:max-w-6xl';
/** Écrans d'un seul sujet (échange) : jamais plus large qu'une tablette. */
const LARGEUR_ETROITE = 'max-w-lg md:max-w-2xl';

/** Pastille de couleur des créneaux, comme dans la maquette. */
const GENRE = {
  nuit: { fond: '#232C6B', bord: '#232C6B' },
  jour: { fond: '#FFF4D6', bord: '#C9A642' },
  renfort: { fond: '#E2EEE8', bord: '#6E9A86' },
};
type CreneauSimple = Pick<Creneau, 'date' | 'moment' | 'role'> & { couverture: string };
const genre = (c: CreneauSimple) => (c.moment === 'nuit' ? GENRE.nuit : c.role === 'renfort' ? GENRE.renfort : GENRE.jour);
const heures = (c: CreneauSimple) => (c.moment === 'nuit' ? '18h – 8h le lendemain' : '8h – 18h');
function libelle(c: CreneauSimple, court = false): string {
  if (c.moment === 'nuit') return court ? 'Nuit' : 'Nuit départementale';
  if (c.role === 'renfort') return court ? 'Jour Valence, renfort' : 'Renfort jour Valence';
  if (c.couverture === 'toutes') return court ? 'Jour, toutes villes' : 'Jour, toutes les villes';
  return `Jour ${c.couverture}`;
}
const memeCreneau = (a: CreneauSimple, b: CreneauSimple) => a.date === b.date && a.moment === b.moment && a.role === b.role;

function Puce({ c }: { c: CreneauSimple }) {
  const g = genre(c);
  return <span aria-hidden="true" className="size-2.5 flex-none rounded-[2px] border" style={{ background: g.fond, borderColor: g.bord }} />;
}

type Annuaire = Map<string, PlanningPublie['agents'][number]>;

/** Ce que l'agent est en train d'échanger (écran de choix du collègue). */
type Flux = DemandeEchange & { creneaux: Creneau[] };

export function EspaceAgent({ moi, onMotDePasse, onDeconnexion, integre, onCompte }: {
  moi: Moi; onMotDePasse?: () => void; onDeconnexion?: () => void;
  /**
   * Admin qui prend aussi des astreintes : seulement ce contenu, dans la page d'administration
   * (son en-tête et son menu à lui).
   */
  integre?: 'astreintes' | 'absences';
  /** Nombre de réponses d'échange attendues, pour le menu de l'admin. */
  onCompte?: (n: number) => void;
}) {
  const [onglet, setOnglet] = useState<'astreintes' | 'planning' | 'absences'>(integre ?? 'astreintes');
  const [donnees, setDonnees] = useState<PlanningPublie | null>(null);
  const [echanges, setEchanges] = useState<EchangeVue[]>([]);
  const [erreur, setErreur] = useState('');
  const [menu, setMenu] = useState(false);
  const [flux, setFlux] = useState<Flux | null>(null);

  const charger = useCallback(async () => {
    try {
      const [p, e] = await Promise.all([api.planning(), api.echanges()]);
      setDonnees(p);
      setEchanges(e);
      setErreur('');
    } catch (e) {
      setErreur(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    }
  }, []);

  useEffect(() => {
    charger();
    // Pas de notification par e-mail : on rafraîchit quand l'agent revient sur l'application.
    const auRetour = () => { if (document.visibilityState === 'visible') charger(); };
    document.addEventListener('visibilitychange', auRetour);
    return () => document.removeEventListener('visibilitychange', auRetour);
  }, [charger]);

  const me = String(moi.id);
  const annuaire: Annuaire = useMemo(() => new Map((donnees?.agents ?? []).map((a) => [a.id, a])), [donnees]);
  const creneaux = useMemo(() => {
    if (!donnees) return [];
    const agents: Agent[] = donnees.agents.map((a) => ({ id: a.id, initiales: a.initiales, ville: a.ville as Ville, role: a.role, rotation: a.rotation }));
    return creneauxDuPlanning(donnees.blocs, agents, donnees.affectations)
      .sort((x, y) => x.date.localeCompare(y.date) || (x.moment === y.moment ? 0 : x.moment === 'jour' ? -1 : 1));
  }, [donnees]);
  const aRepondre = echanges.filter((e) => e.versId === me && e.statut === 'attente_agent').length;
  useEffect(() => { onCompte?.(aRepondre); }, [aRepondre, onCompte]);

  if (flux && donnees) {
    return <FluxEchange flux={flux} annuaire={annuaire} integre={!!integre} onFermer={(change) => { setFlux(null); if (change) charger(); }} />;
  }

  if (integre) {
    return (
      <main className="mx-auto flex max-w-6xl flex-col px-4 py-6 sm:px-6">
        {erreur && <MessageErreur>{erreur}</MessageErreur>}
        {integre === 'absences' && <MesAbsences />}
        {integre === 'astreintes' && !donnees && !erreur && <p role="status" className="py-8 text-attenue">Chargement…</p>}
        {integre === 'astreintes' && donnees && (
          <MesAstreintes moi={moi} donnees={donnees} creneaux={creneaux} annuaire={annuaire} echanges={echanges}
            onEchanger={setFlux} onChange={charger} />
        )}
      </main>
    );
  }

  return (
    // Hauteur de l'écran : en-tête et barre du bas fixes, seul le contenu peut défiler.
    <div className="flex h-dvh flex-col">
      <header className={`mx-auto flex w-full ${LARGEUR} flex-none items-center justify-between px-4 pt-3 pb-2 lg:px-6 lg:pt-4 lg:pb-3`}>
        <div className="flex items-center gap-2">
          <Logo taille={24} />
          <span className="initiales text-lg">permDPS</span>
          <LogoOrganisation hauteur={26} />
        </div>
        <nav aria-label="Navigation" className="ml-6 mr-auto hidden gap-1 lg:flex">
          {([['astreintes', 'Mes astreintes', aRepondre], ['planning', 'Planning du service', 0], ['absences', 'Mes absences', 0]] as const).map(([id, texte, badge]) => (
            <button key={id} type="button" onClick={() => setOnglet(id)} aria-current={onglet === id ? 'page' : undefined}
              className={`flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm ${onglet === id ? 'bg-[#e2e6f4] font-bold text-nuit' : 'font-medium'}`}>
              {texte}
              {badge > 0 && (
                <span className="rounded-full bg-[#b4470f] px-1.5 text-xs font-bold text-white"
                  aria-label={`${badge} réponse${badge > 1 ? 's' : ''} attendue${badge > 1 ? 's' : ''}`}>{badge}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="relative flex items-center gap-2 text-sm text-attenue">
          <span>{moi.ville}</span>
          <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="menu" aria-label="Mon compte"
            className="initiales inline-flex size-11 items-center justify-center rounded-full text-white"
            style={{ background: moi.couleur }}>
            {moi.initiales}
          </button>
          {menu && (
            <MenuCompte onFermer={() => setMenu(false)}>
              <button type="button" role="menuitem" onClick={() => { setMenu(false); onMotDePasse?.(); }}
                className="min-h-11 rounded-lg px-3 text-left font-semibold hover:bg-fond">Changer mon mot de passe</button>
              <button type="button" role="menuitem" onClick={onDeconnexion}
                className="min-h-11 rounded-lg px-3 text-left font-semibold hover:bg-fond">Se déconnecter</button>
            </MenuCompte>
          )}
        </div>
      </header>

      {/* Un onglet à la fois : barre du bas sur téléphone et tablette, onglets en haut sur PC. */}
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className={`mx-auto flex min-h-full w-full ${LARGEUR} flex-col px-4 pb-4 lg:px-6 lg:pb-6`}>
        {erreur && <MessageErreur>{erreur}</MessageErreur>}
        {!donnees && !erreur && <p role="status" className="py-8 text-attenue">Chargement…</p>}
        {onglet === 'absences' && <MesAbsences />}
        {donnees && onglet === 'astreintes' && (
          <MesAstreintes moi={moi} donnees={donnees} creneaux={creneaux} annuaire={annuaire} echanges={echanges}
            onEchanger={setFlux} onChange={charger} />
        )}
        {donnees && onglet === 'planning' && <PlanningService moi={moi} donnees={donnees} creneaux={creneaux} annuaire={annuaire} />}
        </div>
      </main>

      <nav aria-label="Navigation" className="flex-none border-t border-trait bg-surface lg:hidden">
        <div className={`mx-auto grid ${LARGEUR_ETROITE} grid-cols-3 px-3 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))]`}>
          <OngletBas actif={onglet === 'astreintes'} onClick={() => setOnglet('astreintes')} libelle="Mes astreintes" badge={aRepondre}
            icone={<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />} />
          <OngletBas actif={onglet === 'planning'} onClick={() => setOnglet('planning')} libelle="Planning du service"
            icone={<><rect x="3" y="4.5" width="18" height="16.5" rx="2" /><path d="M3 9.5h18M8 2.5v4M16 2.5v4" /></>} />
          <OngletBas actif={onglet === 'absences'} onClick={() => setOnglet('absences')} libelle="Mes absences"
            icone={<><rect x="3" y="4.5" width="18" height="16.5" rx="2" /><path d="M3 9.5h18M8 2.5v4M16 2.5v4M9.5 13.5l5 5M14.5 13.5l-5 5" /></>} />
        </div>
      </nav>
    </div>
  );
}

/** Menu déroulant du compte : Échap ou un clic à côté le ferment ; le focus va sur le premier choix. */
function MenuCompte({ onFermer, children }: { onFermer: () => void; children: React.ReactNode }) {
  const zone = useRef<HTMLDivElement>(null);
  useEffect(() => {
    zone.current?.querySelector('button')?.focus();
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') onFermer(); };
    const clic = (e: PointerEvent) => {
      if (zone.current && !zone.current.parentElement?.contains(e.target as Node)) onFermer();
    };
    document.addEventListener('keydown', touche);
    document.addEventListener('pointerdown', clic);
    return () => {
      document.removeEventListener('keydown', touche);
      document.removeEventListener('pointerdown', clic);
    };
  }, [onFermer]);
  return (
    <div ref={zone} role="menu" aria-label="Mon compte"
      className="absolute top-13 right-0 z-10 flex w-56 flex-col rounded-xl border border-trait bg-surface p-1.5 text-encre shadow-lg">
      {children}
    </div>
  );
}

function OngletBas({ actif, onClick, libelle, icone, badge = 0 }: {
  actif: boolean; onClick: () => void; libelle: string; icone: React.ReactNode; badge?: number;
}) {
  return (
    <button type="button" onClick={onClick} aria-current={actif ? 'page' : undefined}
      aria-label={badge ? `${libelle}, ${badge} réponse${badge > 1 ? 's' : ''} attendue${badge > 1 ? 's' : ''}` : undefined}
      className={`flex min-h-13 flex-col items-center justify-center gap-0.5 text-xs font-semibold ${actif ? 'text-nuit' : 'text-attenue'}`}>
      <span className="relative inline-flex">
        <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {icone}
        </svg>
        {badge > 0 && (
          <span aria-hidden="true" className="absolute -top-1 -right-2.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#b4470f] px-1 text-xs font-bold text-white">
            {badge}
          </span>
        )}
      </span>
      {libelle}
    </button>
  );
}

// ---------------------------------------------------------------------------

/** « sa nuit du mardi 5 janvier », « sa journée… », « son bloc du lundi 4 au jeudi 7 janvier » */
function objetEchange(e: Pick<EchangeVue, 'type' | 'date' | 'creneaux'>, possessif: 'sa' | 'votre' = 'sa'): string {
  if (e.type === 'bloc') {
    const dates = e.creneaux.map((c) => c.date).sort();
    const [d, f] = [dates[0], dates.at(-1)];
    const p = possessif === 'sa' ? 'son' : 'votre';
    return d && f ? `${p} bloc du ${dateLongue(d)} au ${dateLongue(f)}` : `${p} bloc`;
  }
  return `${possessif} ${e.type === 'nuit' ? 'nuit' : 'journée'} du ${dateLongue(e.date!)}`;
}

function MesAstreintes({ moi, donnees, creneaux, annuaire, echanges, onEchanger, onChange }: {
  moi: Moi; donnees: PlanningPublie; creneaux: Creneau[]; annuaire: Annuaire; echanges: EchangeVue[];
  onEchanger: (f: Flux) => void; onChange: () => void;
}) {
  const me = String(moi.id);
  const jour = aujourdhui();
  const miens = creneaux.filter((c) => c.agentId === me);
  const aVenir = miens.filter((c) => c.date >= jour);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState<number | null>(null);

  const recus = echanges.filter((e) => e.versId === me && e.statut === 'attente_agent');
  const suivis = echanges.filter((e) => !(e.versId === me && e.statut === 'attente_agent'));
  /** L'échange en cours (proposé par moi) qui porte sur ce créneau, s'il y en a un. */
  const enCours = (c: Creneau) => echanges.find((e) => e.deId === me && ['attente_agent', 'attente_admin'].includes(e.statut)
    && e.blocId === c.blocId && e.creneaux.some((x) => memeCreneau(x, c)));

  const groupes: { blocId: string; creneaux: Creneau[] }[] = [];
  for (const c of aVenir) {
    const g = groupes.at(-1);
    if (g?.blocId === c.blocId) g.creneaux.push(c);
    else groupes.push({ blocId: c.blocId, creneaux: [c] });
  }

  const annee = jour.slice(0, 4);
  const cetteAnnee = miens.filter((c) => c.date.startsWith(annee));
  const nuits = cetteAnnee.filter((c) => c.moment === 'nuit').length;
  const renforts = cetteAnnee.filter((c) => c.role === 'renfort').length;

  function presentation(g: { blocId: string; creneaux: Creneau[] }) {
    const b = donnees.blocs.find((x) => x.id === g.blocId)!;
    const fin = ajouterJours(b.debut, b.type === 'semaine' ? 3 : 2);
    const plage = `Du ${dateLongue(b.debut)} au ${dateLongue(fin)}`;
    const t = b.titulaireId ? annuaire.get(b.titulaireId) : undefined;
    if (g.creneaux.every((c) => c.modifie)) return { titre: 'Après échange', sous: plage + '.' };
    if (b.titulaireId === me) {
      const nuitsAutre = b.nuitId ? annuaire.get(b.nuitId)?.initiales : undefined;
      // Les nuits des jours ouvrés reviennent au renfort à Valence du jour.
      const auRenfort = !!b.nuitsAuRenfort && moi.ville !== 'Valence';
      return {
        titre: 'Titulaire du bloc',
        sous: plage + (b.type === 'semaine'
          ? (auRenfort ? `. Jour ${moi.ville} ; chaque nuit est assurée par le renfort Valence du jour.`
            : nuitsAutre ? `. Jour ${moi.ville} ; nuits assurées par ${nuitsAutre}.` : `. Nuit départementale et jour ${moi.ville}.`)
          : `. Vendredi : jour ${moi.ville}${auRenfort ? ', nuit assurée par le renfort Valence' : ''}. Du vendredi 18h au lundi 8h : ${nuitsAutre ? `les journées pour les trois villes, nuits ${auRenfort ? 'du samedi et du dimanche ' : ''}assurées par ${nuitsAutre}` : 'jour et nuit pour les trois villes'}.`),
      };
    }
    const joursRenfort = g.creneaux.filter((c) => c.role === 'renfort');
    if (joursRenfort.length && g.creneaux.every((c) => c.role === 'renfort' || (c.moment === 'nuit' && joursRenfort.some((r) => r.date === c.date)))
      && g.creneaux.some((c) => c.moment === 'nuit')) {
      // Renfort de jour qui enchaîne sur la nuit (titulaire apte de jour seulement).
      const jours = joursRenfort.map((c) => dateLongue(c.date)).join(', ');
      return {
        titre: 'Renfort jour Valence, puis nuit',
        sous: `Le ${jours} : jour à Valence de 8h à 18h, puis nuit départementale jusqu’à 8h. Le titulaire, ${t?.initiales ?? '?'} (${t?.ville ?? '?'}), assure la journée sur sa ville.`,
      };
    }
    if (g.creneaux.every((c) => c.role === 'renfort')) {
      // Le renfort se tient jour par jour : on donne les jours de l'agent, pas tout le bloc.
      const jours = g.creneaux.map((c) => dateLongue(c.date)).join(', ');
      return { titre: 'Renfort jour Valence', sous: `Le ${jours}, de 8h à 18h. Le titulaire, ${t?.initiales ?? '?'}, est de ${t?.ville ?? '?'}.` };
    }
    return {
      titre: b.type === 'weekend' ? 'Nuits du week-end' : 'Nuits de la semaine',
      sous: `${plage}. Nuit départementale ; le titulaire, ${t?.initiales ?? '?'}, assure les journées.`,
    };
  }

  async function repondre(e: EchangeVue, accepter: boolean) {
    setErreur('');
    setEnvoi(e.id);
    try {
      await (accepter ? api.accepterEchange(e.id) : api.refuserEchange(e.id));
      onChange();
    } catch (x) {
      setErreur(x instanceof ErreurApi ? x.message : 'Action impossible.');
    } finally {
      setEnvoi(null);
    }
  }

  async function annuler(e: EchangeVue) {
    setErreur('');
    try {
      await api.annulerEchange(e.id);
      onChange();
    } catch (x) {
      setErreur(x instanceof ErreurApi ? x.message : 'Action impossible.');
    }
  }

  return (
    <>
      {recus.length > 0 && (
        <section aria-labelledby="attendu-h" className="mt-1.5">
          <h2 id="attendu-h" className="mb-2 text-[15px] font-bold text-action-texte">Votre réponse est attendue</h2>
          {recus.map((e) => {
            const de = annuaire.get(e.deId);
            return (
              <article key={e.id} className="mb-2.5 flex flex-col gap-2.5 rounded-2xl border-2 border-action bg-surface p-4">
                <div className="flex items-center gap-3">
                  <span className="initiales rounded-lg px-2 py-1 text-[26px] text-white" style={{ background: de?.couleur }}>{de?.initiales}</span>
                  <div className="font-bold">{de?.initiales} vous propose {objetEchange(e)}</div>
                </div>
                <ul className="flex flex-col gap-1 text-sm text-[#3b444d]">
                  {e.creneaux.map((c) => (
                    <li key={`${c.date}-${c.moment}-${c.role}`} className="flex items-center gap-1.5">
                      <Puce c={c} />{libelle(c)}, {dateLongue(c.date)}, {heures(c)}
                    </li>
                  ))}
                </ul>
                <p className="text-[13px] text-attenue">Si vous acceptez, l’administrateur valide ensuite l’échange.</p>
                <div className="flex gap-2">
                  <button type="button" disabled={envoi === e.id} onClick={() => repondre(e, true)}
                    className="min-h-12 flex-1 rounded-xl bg-nuit font-semibold text-white disabled:opacity-50">Accepter</button>
                  <button type="button" disabled={envoi === e.id} onClick={() => repondre(e, false)}
                    className="min-h-12 flex-1 rounded-xl border border-[#7d878e] bg-surface font-semibold disabled:opacity-50">Refuser</button>
                </div>
              </article>
            );
          })}
        </section>
      )}

      <h1 className="mt-3.5 mb-0.5 text-[26px] leading-tight font-bold [font-stretch:85%]">Mes prochaines astreintes</h1>
      <p className="mb-3 text-sm text-attenue">Jour et nuit s’échangent séparément, ou tout le bloc d’un coup.</p>
      {erreur && <div className="mb-3"><MessageErreur>{erreur}</MessageErreur></div>}

      {groupes.length === 0 && (
        <p className="rounded-2xl bg-surface p-5 text-attenue">
          {donnees.blocs.length ? 'Aucune astreinte prévue pour vous dans le planning publié.' : 'Le planning n’est pas encore publié.'}
        </p>
      )}

      <div className="flex flex-col lg:gap-4">
      {groupes.map((g, i) => {
        const { titre, sous } = presentation(g);
        const libre = g.creneaux.every((c) => !enCours(c));
        const dates = [...new Set(g.creneaux.map((c) => c.date))];
        return (
          <section key={g.blocId} className="mb-4 lg:mb-0" aria-label={`${titre}, ${sous}`}>
            {/* Une carte par bloc, une ligne par jour : sur téléphone, la journée et la nuit l'une sous l'autre ;
                sur PC, le résumé à gauche et la journée et la nuit côte à côte. */}
            <div className="overflow-hidden rounded-2xl bg-surface lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
              <div className="flex flex-col gap-1.5 border-b border-[#e8ecee] bg-[#fafbfb] p-4 lg:gap-2 lg:border-r lg:border-b-0 lg:p-5">
                {i === 0 && (
                  <span className="self-start rounded-full bg-[#e2e6f4] px-2 py-0.5 text-xs font-bold text-nuit">Prochaine astreinte</span>
                )}
                <h2 className="text-base leading-tight font-bold lg:text-lg">
                  {titre}<span className="sr-only">, {sous}</span>
                </h2>
                <p aria-hidden="true" className="text-[13px] text-attenue">{sous}</p>
                {g.creneaux.length > 1 && libre && (
                  <button type="button" onClick={() => onEchanger({ type: 'bloc', blocId: g.blocId, creneaux: g.creneaux })}
                    className="mt-1 min-h-11 self-start rounded-xl border border-nuit bg-surface px-3.5 text-sm font-semibold text-nuit lg:mt-auto">
                    Échanger tout le bloc
                  </button>
                )}
              </div>
              <ul>
                {dates.map((date) => {
                  const duJour = g.creneaux.filter((c) => c.date === date);
                  const jourC = duJour.find((c) => c.moment === 'jour');
                  const nuitC = duJour.find((c) => c.moment === 'nuit');
                  return (
                    <li key={date} className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-3 border-b border-[#e8ecee] px-3 py-2.5 last:border-b-0
                      lg:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)] lg:px-4">
                      <div className="text-center leading-none lg:text-left">
                        <div className="text-xs text-attenue">{ABR[jourSemaine(date) - 1]}</div>
                        <div className="initiales text-[22px]">{num(date)}</div>
                        {estFerie(date) && <div className="mt-0.5 text-xs font-semibold text-nuit">férié</div>}
                      </div>
                      <div className="flex flex-col gap-1.5 lg:contents">
                        {jourC ? <CaseCreneau c={jourC} ec={enCours(jourC)} annuaire={annuaire} onEchanger={onEchanger} />
                          : <div className="hidden lg:block" />}
                        {nuitC ? <CaseCreneau c={nuitC} ec={enCours(nuitC)} annuaire={annuaire} onEchanger={onEchanger} />
                          : <div className="hidden lg:block" />}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>
        );
      })}
      </div>

      {suivis.length > 0 && (
        <section className="mb-4">
          <h2 className="mb-1.5 text-base font-bold">Échanges en cours</h2>
          <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2 lg:gap-3 xl:grid-cols-3">
            {suivis.map((e) => <SuiviEchange key={e.id} e={e} me={me} annuaire={annuaire} onAnnuler={() => annuler(e)} />)}
          </div>
        </section>
      )}

      {cetteAnnee.length > 0 && (
        <p className="mt-1 rounded-xl bg-[#e3e7e6] px-3.5 py-3 text-[13px] text-[#3b444d]">
          En {annee}, au planning publié : {nuits} nuit{nuits > 1 ? 's' : ''}
          {moi.ville === 'Valence' && `, ${renforts} jour${renforts > 1 ? 's' : ''} de renfort Valence`}.
        </p>
      )}
    </>
  );
}

/** Un créneau dans la ligne d'un jour, avec son bouton « Échanger » ou l'échange en cours. */
function CaseCreneau({ c, ec, annuaire, onEchanger }: {
  c: Creneau; ec: EchangeVue | undefined; annuaire: Annuaire; onEchanger: (f: Flux) => void;
}) {
  const nuit = c.moment === 'nuit';
  const vers = ec ? annuaire.get(ec.versId)?.initiales : '';
  return (
    <div className={`flex min-h-12 items-center gap-2 rounded-xl py-1.5 pr-1.5 pl-3 lg:min-h-14 lg:gap-3 lg:py-2 lg:pr-3
      ${nuit ? 'bg-[#eef0f8]' : c.role === 'renfort' ? 'bg-renfort/60' : 'bg-jour/60'}`}>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[15px] leading-tight font-semibold">
          <Puce c={c} />
          <span className="lg:hidden">{nuit ? 'Nuit · 3 villes' : libelle(c, true)}</span>
          <span className="hidden lg:inline">{libelle(c)}</span>
        </div>
        <div className="text-[13px] text-attenue">{nuit ? '18h – 8h' : '8h – 18h'}</div>
        {ec && (
          <div className="text-[13px] font-semibold text-nuit">
            {ec.statut === 'attente_agent' ? `Proposé à ${vers}, en attente` : `Accepté par ${vers}, à valider`}
          </div>
        )}
      </div>
      {!ec && (
        <button type="button" onClick={() => onEchanger({ type: c.moment, blocId: c.blocId, date: c.date, creneaux: [c] })}
          aria-label={`Échanger : ${libelle(c)}, ${dateLongue(c.date)}`}
          className="min-h-11 flex-none rounded-lg px-2.5 text-sm font-semibold text-nuit hover:bg-white/70
            lg:min-h-10 lg:rounded-xl lg:border lg:border-[#7d878e] lg:bg-surface lg:px-3 lg:text-encre lg:hover:border-nuit lg:hover:text-nuit">
          Échanger
        </button>
      )}
    </div>
  );
}

function SuiviEchange({ e, me, annuaire, onAnnuler }: { e: EchangeVue; me: string; annuaire: Annuaire; onAnnuler: () => void }) {
  const autre = annuaire.get(e.deId === me ? e.versId : e.deId)?.initiales ?? '?';
  const etape = { attente_agent: 1, attente_admin: 2, valide: 3 }[e.statut as string] ?? 0;
  const refuse = ['refuse_agent', 'refuse_admin', 'annule'].includes(e.statut);
  const texte = {
    attente_agent: `Étape 2 sur 3 : réponse de ${autre}`,
    attente_admin: 'Étape 3 sur 3 : validation de l’administrateur',
    valide: 'Validé : le planning est à jour',
    refuse_agent: e.deId === me ? `Refusé par ${autre}` : 'Vous avez refusé',
    refuse_admin: 'Refusé par l’administrateur',
    annule: 'Proposition annulée',
  }[e.statut];
  const titre = e.deId === me ? objetEchange(e, 'votre') : objetEchange(e);
  return (
    <article className="flex flex-col gap-2 rounded-2xl bg-surface p-3.5">
      <div className="font-semibold">{titre.charAt(0).toUpperCase() + titre.slice(1)}</div>
      <div className="text-sm text-[#3b444d]">{e.deId === me ? `Vous le cédez à ${autre}` : `${autre} vous le cède`}</div>
      <div aria-hidden="true" className="grid grid-cols-3 gap-1">
        {[1, 2, 3].map((i) => (
          <span key={i} className={`h-1.5 rounded-full ${refuse ? 'bg-[#e3e7e6]' : i <= etape ? 'bg-nuit' : 'bg-trait'}`} />
        ))}
      </div>
      <div className={`text-[13px] font-semibold ${refuse ? 'text-attenue' : e.statut === 'valide' ? 'text-ok' : 'text-nuit'}`}>{texte}</div>
      {e.deId === me && e.statut === 'attente_agent' && (
        <button type="button" onClick={onAnnuler}
          className="min-h-10 self-start rounded-xl border border-[#7d878e] bg-surface px-3 text-sm font-semibold">
          Annuler la proposition
        </button>
      )}
    </article>
  );
}

// ---------------------------------------------------------------------------

function FluxEchange({ flux, annuaire, onFermer, integre = false }: {
  flux: Flux; annuaire: Annuaire; onFermer: (change: boolean) => void;
  /** Dans la page de l'admin : sous son en-tête, donc moins haut que l'écran. */
  integre?: boolean;
}) {
  const [candidats, setCandidats] = useState<string[] | null>(null);
  const [choix, setChoix] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoye, setEnvoye] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const demande: DemandeEchange = { type: flux.type, blocId: flux.blocId, ...(flux.date && { date: flux.date }) };

  useEffect(() => {
    api.candidatsEchange(demande).then(setCandidats)
      .catch((e) => { setCandidats([]); setErreur(e instanceof ErreurApi ? e.message : 'Chargement impossible.'); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function proposer() {
    setEnvoi(true);
    setErreur('');
    try {
      await api.proposerEchange({ ...demande, versId: choix });
      setEnvoye(annuaire.get(choix)?.initiales ?? '');
    } catch (e) {
      setErreur(e instanceof ErreurApi ? e.message : 'Envoi impossible.');
    } finally {
      setEnvoi(false);
    }
  }

  const titreObjet = flux.type === 'bloc' ? `Tout le bloc (${flux.creneaux.length} créneaux)` : libelle(flux.creneaux[0]!);
  const quand = flux.type === 'bloc'
    ? `Du ${dateLongue(flux.creneaux[0]!.date)} au ${dateLongue(flux.creneaux.at(-1)!.date)}`
    : `${dateLongue(flux.date!)}, ${heures(flux.creneaux[0]!)}`;
  const tri = (candidats ?? []).map((id) => annuaire.get(id)!).filter(Boolean)
    .sort((a, b) => a.ville.localeCompare(b.ville) || a.initiales.localeCompare(b.initiales));

  return (
    <div className={`flex flex-col ${integre ? 'h-[calc(100dvh-var(--hauteur-entete,4.5rem))]' : 'h-dvh'}`}>
      <header className={`mx-auto flex w-full ${LARGEUR_ETROITE} flex-none items-center gap-2 px-2 pt-3 pb-2`}>
        <button type="button" onClick={() => onFermer(!!envoye)} aria-label="Retour"
          className="inline-flex size-11 items-center justify-center rounded-xl">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <h1 className="text-lg font-bold">Échanger une astreinte</h1>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className={`mx-auto flex w-full ${LARGEUR_ETROITE} flex-col gap-4 px-4 pb-4`}>
          {envoye !== null ? (
            <div className="flex flex-col gap-3 pt-6">
              <h2 className="text-[28px] leading-tight font-bold [font-stretch:85%]">Proposition envoyée à {envoye}</h2>
              <p className="text-[#3b444d]">
                {envoye} doit d’abord accepter, puis l’administrateur valide. Vous restez d’astreinte tant que l’échange
                n’est pas validé. Vous pouvez annuler tant que {envoye} n’a pas répondu.
              </p>
              <button type="button" onClick={() => onFermer(true)}
                className="mt-2 min-h-12 rounded-xl bg-nuit font-semibold text-white">Retour à mes astreintes</button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3 rounded-2xl bg-surface p-4">
                <span aria-hidden="true" className="size-4 flex-none rounded border" style={{ background: genre(flux.creneaux[0]!).fond, borderColor: genre(flux.creneaux[0]!).bord }} />
                <div>
                  <div className="font-bold">{titreObjet}</div>
                  <div className="text-sm text-[#3b444d]">{quand.charAt(0).toUpperCase() + quand.slice(1)}</div>
                </div>
              </div>

              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 font-bold">À qui le proposer ?</legend>
                <p className="-mt-1 mb-1 text-[13px] text-attenue">
                  Seuls les collègues qui peuvent le reprendre sont proposés : aptitude, disponibilité, ville pour le jour,
                  et pas d’astreinte sur le bloc juste avant ou juste après.
                </p>
                {candidats === null && <p role="status" className="text-attenue">Recherche des collègues…</p>}
                {candidats?.length === 0 && !erreur && (
                  <p className="rounded-2xl bg-surface p-4 text-attenue">
                    Aucun collègue ne peut reprendre ce créneau pour l’instant. Contactez l’administrateur.
                  </p>
                )}
                {tri.map((a) => (
                  <label key={a.id} className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border-2 bg-surface px-3.5
                    ${choix === a.id ? 'border-nuit bg-[#e2e6f4]' : 'border-transparent'}`}>
                    <input type="radio" name="collegue" value={a.id} checked={choix === a.id} onChange={() => setChoix(a.id)}
                      className="size-5 accent-nuit" />
                    <span className="initiales rounded-md px-2 py-0.5 text-xl text-white" style={{ background: a.couleur }}>{a.initiales}</span>
                    <span className="text-sm text-attenue">{a.ville}</span>
                  </label>
                ))}
              </fieldset>
              {erreur && <MessageErreur>{erreur}</MessageErreur>}
            </>
          )}
        </div>
      </main>

      {envoye === null && (
        <div className="flex-none border-t border-trait bg-surface">
          <div className={`mx-auto ${LARGEUR_ETROITE} px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]`}>
            <button type="button" disabled={!choix || envoi} onClick={proposer}
              className="min-h-12 w-full rounded-xl bg-nuit font-semibold text-white disabled:opacity-40">
              {choix ? `Proposer à ${annuaire.get(choix)?.initiales}` : 'Choisissez un collègue'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}


// ---------------------------------------------------------------------------
// Planning du service : vue semaine et vue mois, sans défilement.
// La grille occupe la hauteur disponible ; les lignes se partagent l'espace.

function PlanningService({ moi, donnees, creneaux, annuaire }: {
  moi: Moi; donnees: PlanningPublie; creneaux: Creneau[]; annuaire: Annuaire;
}) {
  const me = String(moi.id);
  const premier = donnees.periodes[0]?.debut ?? null;
  const dernier = donnees.periodes.at(-1)?.fin ?? null;
  const borner = (d: string) => (!premier || !dernier ? d : d < premier ? premier : d > dernier ? dernier : d);
  const depart = borner(aujourdhui());
  const [vue, setVue] = useState<'semaine' | 'mois'>('semaine');
  const [lundi, setLundi] = useState(() => lundiDe(depart));
  const [moisCourant, setMoisCourant] = useState(() => depart.slice(0, 7));
  const parJour = useMemo(() => {
    const m = new Map<string, Creneau[]>();
    for (const c of creneaux) m.set(c.date, [...(m.get(c.date) ?? []), c]);
    return m;
  }, [creneaux]);

  if (!premier || !dernier) {
    return <p className="mt-4 rounded-2xl bg-surface p-5 text-attenue">Le planning n’est pas encore publié.</p>;
  }

  const dimanche = ajouterJours(lundi, 6);
  const [an, mo] = moisCourant.split('-').map(Number) as [number, number];
  const decalerMois = (n: number) => {
    const d = new Date(Date.UTC(an, mo - 1 + n, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  };
  const nav = vue === 'semaine'
    ? {
        titre: mois(lundi) === mois(dimanche)
          ? `Du ${num(lundi)} au ${num(dimanche)} ${mois(dimanche)}`
          : `Du ${num(lundi)} ${mois(lundi)} au ${num(dimanche)} ${mois(dimanche)}`,
        sous: dimanche.slice(0, 4),
        avant: lundi > premier ? () => setLundi(ajouterJours(lundi, -7)) : null,
        apres: dimanche < dernier ? () => setLundi(ajouterJours(lundi, 7)) : null,
      }
    : {
        titre: `${majuscule(MOIS[mo - 1]!)} ${an}`,
        sous: 'Nuit départementale',
        avant: moisCourant > premier.slice(0, 7) ? () => setMoisCourant(decalerMois(-1)) : null,
        apres: moisCourant < dernier.slice(0, 7) ? () => setMoisCourant(decalerMois(1)) : null,
      };

  function changerVue(v: 'semaine' | 'mois') {
    // On garde la même période sous les yeux en changeant de vue.
    if (v === 'mois') setMoisCourant(borner(lundi > depart ? lundi : depart).slice(0, 7));
    else setLundi(lundiDe(borner(moisCourant === depart.slice(0, 7) ? depart : `${moisCourant}-01`)));
    setVue(v);
  }

  return (
    <section aria-label="Planning du service" className="flex min-h-0 flex-1 flex-col gap-2 pt-1">
      <div className="flex flex-none items-center justify-between gap-2">
        <Fleche sens={-1} onClick={nav.avant} libelle={vue === 'semaine' ? 'Semaine précédente' : 'Mois précédent'} />
        <div className="min-w-0 text-center">
          <h1 className="text-xl leading-tight font-bold [font-stretch:85%] sm:text-[22px]">{nav.titre}</h1>
          <div className="text-xs text-attenue">{nav.sous}</div>
        </div>
        <Fleche sens={1} onClick={nav.apres} libelle={vue === 'semaine' ? 'Semaine suivante' : 'Mois suivant'} />
      </div>

      <div role="group" aria-label="Affichage" className="grid flex-none grid-cols-2 gap-1 rounded-xl bg-[#e3e7e6] p-1">
        {([['semaine', 'Semaine'], ['mois', 'Mois']] as const).map(([v, l]) => (
          <button key={v} type="button" aria-pressed={vue === v} onClick={() => changerVue(v)}
            className={`min-h-11 rounded-[9px] text-sm font-semibold ${vue === v ? 'bg-surface shadow-sm' : 'text-attenue'}`}>{l}</button>
        ))}
      </div>

      {vue === 'semaine'
        ? <VueSemaine lundi={lundi} parJour={parJour} annuaire={annuaire} me={me} />
        : <VueMois mois={moisCourant} parJour={parJour} annuaire={annuaire} me={me}
            onJour={(d) => { setLundi(lundiDe(d)); setVue('semaine'); }} />}
    </section>
  );
}

const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Fleche({ sens, onClick, libelle }: { sens: -1 | 1; onClick: (() => void) | null; libelle: string }) {
  return (
    <button type="button" disabled={!onClick} onClick={onClick ?? undefined} aria-label={libelle}
      className="inline-flex size-11 flex-none items-center justify-center rounded-xl bg-surface disabled:opacity-35">
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d={sens < 0 ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6'} />
      </svg>
    </button>
  );
}

/** Initiales sur la couleur de l'agent ; les vôtres sont cerclées. */
function Initiales({ id, annuaire, me }: { id: string | null; annuaire: Annuaire; me: string }) {
  if (!id) {
    return <span className="rounded-md bg-action-fond px-1.5 py-0.5 text-xs font-bold whitespace-nowrap text-action-texte">À pourvoir</span>;
  }
  const a = annuaire.get(id);
  return (
    <span className={`initiales inline-block rounded-md px-1.5 py-0.5 text-base text-white ${id === me ? 'ring-2 ring-encre ring-offset-1' : ''}`}
      style={{ background: a?.couleur ?? '#58626C' }}>
      {a?.initiales ?? '?'}{id === me && <span className="sr-only"> (vous)</span>}
    </span>
  );
}

function VueSemaine({ lundi, parJour, annuaire, me }: {
  lundi: string; parJour: Map<string, Creneau[]>; annuaire: Annuaire; me: string;
}) {
  const jours = Array.from({ length: 7 }, (_, i) => ajouterJours(lundi, i));
  const jourJ = aujourdhui();
  const legende = (c: Creneau) => (c.role === 'renfort' ? 'renfort Valence' : c.couverture === 'toutes' ? '3 villes' : c.couverture);
  return (
    <>
      <div className="grid max-h-[34rem] min-h-0 flex-1 lg:max-h-[46rem] grid-cols-[2.75rem_minmax(0,1fr)_4.25rem] grid-rows-[auto_repeat(7,minmax(2.375rem,1fr))] gap-x-1.5 gap-y-1">
        <div />
        <div className="text-xs font-semibold text-attenue">Jour · 8h – 18h</div>
        <div className="text-center text-xs font-semibold text-attenue">Nuit</div>
        {jours.map((d) => {
          const cs = parJour.get(d) ?? [];
          const jour = cs.filter((c) => c.moment === 'jour');
          const nuit = cs.find((c) => c.moment === 'nuit');
          const fond = jourSemaine(d) >= 6 ? 'bg-[#e2e6f4]' : 'bg-surface';
          return [
            <div key={`d-${d}`} className={`flex flex-col items-center justify-center rounded-xl leading-none ${fond}`}>
              <span className="text-xs text-attenue">{ABR[jourSemaine(d) - 1]}</span>
              <span className={`initiales text-xl ${d === jourJ ? 'text-nuit underline decoration-2 underline-offset-2' : ''}`}>{num(d)}</span>
              {estFerie(d) && <span className="text-xs font-semibold text-nuit">férié</span>}
            </div>,
            <div key={`j-${d}`} className={`flex min-w-0 flex-wrap content-center items-center gap-x-2 gap-y-0.5 rounded-xl px-2 ${fond}`}>
              {jour.length === 0 && <span className="text-xs text-attenue">Non publié</span>}
              {jour.map((c) => (
                <span key={c.role} className="flex min-w-0 items-center gap-1">
                  <Initiales id={c.agentId} annuaire={annuaire} me={me} />
                  <span className={`truncate text-xs ${c.role === 'renfort' ? 'font-semibold text-ok' : 'text-attenue'}`}>{legende(c)}</span>
                </span>
              ))}
            </div>,
            <div key={`n-${d}`} className="flex items-center justify-center rounded-xl bg-nuit">
              {nuit ? <Initiales id={nuit.agentId} annuaire={annuaire} me={me} /> : <span className="text-xs text-nuit-texte">—</span>}
            </div>,
          ];
        })}
      </div>
      <p className="flex-none text-xs leading-snug text-attenue">
        Semaine et vendredi : ville du titulaire (+ renfort Valence). Week-end en bleu : 3 villes. Vous : cerclé.
      </p>
    </>
  );
}

function VueMois({ mois: m, parJour, annuaire, me, onJour }: {
  mois: string; parJour: Map<string, Creneau[]>; annuaire: Annuaire; me: string; onJour: (d: string) => void;
}) {
  const jours: string[] = [];
  for (let d = lundiDe(`${m}-01`); d.slice(0, 7) <= m || jourSemaine(d) !== 1; d = ajouterJours(d, 1)) jours.push(d);
  const jourJ = aujourdhui();
  return (
    <>
      <div className="grid max-h-[36rem] min-h-0 flex-1 grid-cols-7 gap-1 [--ligne:2.75rem] lg:max-h-none lg:[--ligne:4.5rem]"
        style={{ gridTemplateRows: `auto repeat(${jours.length / 7}, minmax(var(--ligne), 1fr))` }}>
        {ABR.map((a) => <div key={a} className="text-center text-xs font-semibold text-attenue">{a}</div>)}
        {jours.map((d) => {
          if (d.slice(0, 7) !== m) return <div key={d} />;
          const cs = parJour.get(d) ?? [];
          const nuit = cs.find((c) => c.moment === 'nuit');
          const agentNuit = nuit?.agentId ? annuaire.get(nuit.agentId) : undefined;
          const moiCeJour = cs.some((c) => c.agentId === me);
          const jour = cs.filter((c) => c.moment === 'jour');
          const description = `${estFerie(d) ? 'férié, ' : ''}${!nuit ? 'non publié' : agentNuit ? `nuit : ${agentNuit.initiales}` : 'nuit à pourvoir'}`;
          return (
            <button key={d} type="button" onClick={() => onJour(d)}
              aria-label={`${dateLongue(d)}, ${description}${moiCeJour ? ', vous êtes d’astreinte' : ''}. Voir la semaine.`}
              className={`flex min-w-0 flex-col items-center justify-between rounded-lg p-1
                ${!nuit ? 'bg-[repeating-linear-gradient(45deg,#f4f6f5_0,#f4f6f5_4px,#e3e7e6_4px,#e3e7e6_8px)]' : jourSemaine(d) >= 6 ? 'bg-[#e2e6f4]' : 'bg-surface'}
                ${moiCeJour ? 'outline-2 -outline-offset-2 outline-encre' : ''}`}>
              <span className={`text-xs leading-none font-semibold ${estFerie(d) ? 'text-nuit' : ''}
                ${d === jourJ ? 'rounded-full bg-nuit px-1.5 py-0.5 text-white' : ''}`}>{num(d)}{estFerie(d) && <span aria-hidden="true"> F</span>}</span>
              {/* Téléphone et tablette : la nuit seule. */}
              {nuit && agentNuit && (
                <span className="initiales rounded px-1 py-px text-[13px] text-white lg:hidden" style={{ background: agentNuit.couleur }}>
                  {agentNuit.initiales}
                </span>
              )}
              {nuit && !agentNuit && <span aria-hidden="true" className="size-2.5 rounded-full bg-action lg:hidden" />}
              {/* PC : le jour (titulaire, renfort) puis la nuit. */}
              {nuit && (
                <span className="hidden w-full flex-1 flex-col justify-end gap-1 pt-1 lg:flex">
                  <span className="flex flex-wrap items-center justify-center gap-1">
                    {jour.map((c) => (
                      <span key={c.role} className="flex items-center gap-0.5 text-xs text-attenue">
                        {c.role === 'renfort' && 'R'}
                        <Initiales id={c.agentId} annuaire={annuaire} me={me} />
                      </span>
                    ))}
                  </span>
                  <span className="flex items-center justify-center gap-1 rounded bg-nuit px-1 py-0.5 text-xs text-nuit-texte">
                    nuit <Initiales id={nuit.agentId} annuaire={annuaire} me={me} />
                  </span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className="flex-none text-xs leading-snug text-attenue">
        <span className="lg:hidden">Initiales : nuit départementale. </span>
        <span className="hidden lg:inline">En haut le jour (R : renfort Valence), en bas la nuit. </span>
        Encadré : vous êtes d’astreinte. F : férié. Hachuré : pas encore publié. Choisissez un jour pour voir sa semaine.
      </p>
    </>
  );
}
