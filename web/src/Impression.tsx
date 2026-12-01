import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ajouterJours, estFerie, jourSemaine, type Creneau } from '@permdps/shared';
import type { AgentVue } from './api';
import { dateFr } from './format';
import { Logo } from './ui';

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

/**
 * Aperçu avant export : tout l'écran, avec une barre « Enregistrer en PDF » qui ouvre
 * l'impression du navigateur (destination « Enregistrer au format PDF »). À l'impression,
 * seule cette zone sort, en A4 paysage.
 */
export function ZoneImpression({ titre, onFermer, outils, children }: {
  titre: string; onFermer: () => void; children: ReactNode;
  /** Réglages affichés dans la barre (jamais imprimés). */
  outils?: ReactNode;
}) {
  const bouton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const avant = document.title;
    document.title = titre; // nom proposé pour le fichier PDF
    const echap = (e: KeyboardEvent) => { if (e.key === 'Escape') onFermer(); };
    document.addEventListener('keydown', echap);
    document.body.classList.add('impression-ouverte');
    return () => {
      document.title = avant;
      document.removeEventListener('keydown', echap);
      document.body.classList.remove('impression-ouverte');
    };
  }, [titre, onFermer]);
  // Fenêtre modale : le reste de la page n'est plus atteignable au clavier ni au lecteur d'écran.
  useEffect(() => {
    const precedent = document.activeElement as HTMLElement | null;
    const racine = document.getElementById('root');
    racine?.setAttribute('inert', '');
    bouton.current?.focus();
    return () => {
      racine?.removeAttribute('inert');
      precedent?.focus();
    };
  }, []);

  return createPortal(
    <div className="zone-impression fixed inset-0 z-50 overflow-y-auto bg-[#d9dedc]" role="dialog" aria-modal="true" aria-label={`Export PDF : ${titre}`}>
      <div className="sans-impression sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-trait bg-surface px-4 py-3">
        <p className="font-semibold">Aperçu : {titre}</p>
        <div className="mr-auto flex flex-wrap items-center gap-2">{outils}</div>
        <p className="hidden text-sm text-attenue md:block">Dans la fenêtre d’impression, choisissez « Enregistrer au format PDF ».</p>
        <button ref={bouton} type="button" onClick={() => window.print()}
          className="min-h-11 rounded-lg bg-nuit px-4 text-sm font-semibold text-white">Enregistrer en PDF</button>
        <button type="button" onClick={onFermer} className="min-h-11 rounded-lg border border-trait px-4 text-sm font-semibold">Fermer</button>
      </div>
      <div className="mx-auto flex max-w-[297mm] flex-col gap-6 p-6 print:max-w-none print:gap-0 print:p-0">{children}</div>
    </div>,
    document.body,
  );
}

/** Une page A4 paysage (à l'écran : une feuille blanche). */
export function Feuille({ children }: { children: ReactNode }) {
  return (
    <section className="feuille flex flex-col gap-3 bg-white p-[15mm] text-encre shadow-md print:px-[15mm] print:py-[12mm] print:shadow-none">
      {children}
    </section>
  );
}

function Initiales({ id, annuaire, petit = false }: { id: string | null; annuaire: Map<string, AgentVue>; petit?: boolean }) {
  if (!id) return <span className={`rounded border border-dashed border-action px-1 font-semibold text-action-texte ${petit ? 'text-[8pt]' : 'text-[9pt]'}`}>à pourvoir</span>;
  const a = annuaire.get(id);
  return (
    <span className={`initiales rounded px-1 py-px text-white ${petit ? 'text-[9pt]' : 'text-[11pt]'}`} style={{ background: a?.couleur ?? '#58626C' }}>
      {a?.initiales ?? '?'}
    </span>
  );
}

/** Le planning d'une période, un mois par page : jour (et renfort) en haut, nuit en bas. */
export function PlanningImprimable({ debut, fin, statut, creneaux, annuaire }: {
  debut: string; fin: string; statut: 'brouillon' | 'publiee'; creneaux: Creneau[]; annuaire: Map<string, AgentVue>;
}) {
  const mois: string[] = [];
  for (let m = debut.slice(0, 7); m <= fin.slice(0, 7);) {
    mois.push(m);
    const [a, n] = m.split('-').map(Number) as [number, number];
    m = n === 12 ? `${a + 1}-01` : `${a}-${String(n + 1).padStart(2, '0')}`;
  }
  const presents = [...new Set(creneaux.map((c) => c.agentId).filter((x): x is string => !!x))]
    .map((id) => annuaire.get(id)).filter((a): a is AgentVue => !!a)
    .sort((x, y) => x.ville.localeCompare(y.ville) || x.initiales.localeCompare(y.initiales));
  const edite = `Édité le ${dateFr(new Date().toISOString().slice(0, 10))}`;

  return (
    <>
      {mois.map((m) => {
        const premier = `${m}-01`;
        const tous: string[] = [];
        for (let d = ajouterJours(premier, -(jourSemaine(premier) - 1)); d.slice(0, 7) <= m || tous.length % 7; d = ajouterJours(d, 1)) tous.push(d);
        // Seules les semaines qui touchent la période : un mois tient sur une page.
        const jours = tous.filter((_, i) => tous.slice(i - (i % 7), i - (i % 7) + 7).some((d) => d.slice(0, 7) === m && d >= debut && d <= fin));
        return (
          <Feuille key={m}>
            <header className="flex items-center justify-between gap-4">
              <h2 className="flex items-center gap-2 text-[18pt] font-bold capitalize [font-stretch:85%]">
                <Logo taille={26} />Astreintes : {MOIS[Number(m.slice(5)) - 1]} {m.slice(0, 4)}
              </h2>
              <p className="text-[9pt] text-attenue">
                {statut === 'brouillon' ? <strong className="text-action-texte">BROUILLON, non publié. </strong> : null}
                Période du {dateFr(debut)} au {dateFr(fin)}. {edite}.
              </p>
            </header>
            <div className="grid grid-cols-7 border-l border-t border-[#aeb7bd] text-[9pt]">
              {JOURS.map((j) => (
                <div key={j} className="border-b border-r border-[#aeb7bd] bg-[#eef1f0] px-1.5 py-1 font-semibold capitalize">{j}</div>
              ))}
              {jours.map((d) => {
                const dans = d.slice(0, 7) === m && d >= debut && d <= fin;
                const jour = creneaux.filter((c) => c.date === d && c.moment === 'jour');
                const nuit = creneaux.find((c) => c.date === d && c.moment === 'nuit');
                return (
                  <div key={d} className={`flex min-h-[20mm] flex-col gap-1 border-b border-r border-[#aeb7bd] p-1 ${dans ? '' : 'bg-[#f4f6f5]'}`}>
                    {d.slice(0, 7) === m && (
                      <span className="font-semibold">
                        {Number(d.slice(8))}{estFerie(d) && <span className="ml-1 font-normal text-nuit">férié</span>}
                      </span>
                    )}
                    {dans && (
                      <>
                        <span className="flex flex-wrap items-center gap-1">
                          {jour.map((c) => (
                            <span key={c.role} className="flex items-center gap-0.5">
                              {c.role === 'renfort' && <span className="text-[7pt] text-attenue">R</span>}
                              <Initiales id={c.agentId} annuaire={annuaire} petit={jour.length > 1} />
                            </span>
                          ))}
                        </span>
                        {nuit && (
                          <span className="mt-auto flex items-center gap-1 rounded bg-nuit px-1 py-0.5 text-[7pt] text-nuit-texte">
                            nuit <Initiales id={nuit.agentId} annuaire={annuaire} petit />
                          </span>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
            <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[8pt] text-attenue">
              <span>Jour 8h – 18h sur la ville du titulaire ; R : renfort de jour à Valence. Nuit 18h – 8h, les 3 villes.
                Du vendredi 18h au lundi 8h : le titulaire du week-end pour les 3 villes.</span>
              <span className="flex flex-wrap gap-2">
                {presents.map((a) => (
                  <span key={a.id} className="flex items-center gap-1">
                    <Initiales id={String(a.id)} annuaire={annuaire} petit /> {a.ville}
                  </span>
                ))}
              </span>
            </footer>
          </Feuille>
        );
      })}
    </>
  );
}

const LETTRES = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const VILLES_ORDRE = ['Valence', 'Montélimar', 'Romans'];

/** Ce qu'un agent fait un jour donné : JN, J, N ou R. */
function codeDuJour(creneaux: Creneau[], agentId: string, date: string): { code: string; renfort: boolean } | null {
  const siens = creneaux.filter((c) => c.date === date && c.agentId === agentId);
  const jour = siens.some((c) => c.moment === 'jour' && c.role !== 'renfort');
  const nuit = siens.some((c) => c.moment === 'nuit');
  const renfort = siens.some((c) => c.role === 'renfort');
  if (!jour && !nuit && !renfort) return null;
  return { code: `${jour ? 'J' : ''}${renfort ? 'R' : ''}${nuit ? 'N' : ''}`, renfort: renfort && !jour && !nuit };
}

/**
 * Le mois sur une page, comme l'ancien tableur : les agents de haut en bas, les jours de
 * gauche à droite, chaque case d'astreinte à la couleur de l'agent. Week-ends et fériés grisés.
 */
export function TableauMensuel({ mois, creneaux, agents, brouillon, couvert, indisponible }: {
  /** AAAA-MM */
  mois: string; creneaux: Creneau[]; agents: AgentVue[];
  /** Le mois contient des jours d'un planning non publié. */
  brouillon: boolean;
  /** Jours du mois couverts par un planning (les autres restent vides, hachurés). */
  couvert: (date: string) => boolean;
  /** Si fourni : les jours de congés de chacun sont marqués « abs. » (jamais de motif). */
  indisponible?: (agentId: string, date: string) => boolean;
}) {
  const [a, m] = mois.split('-').map(Number) as [number, number];
  const nbJours = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const jours = Array.from({ length: nbJours }, (_, i) => `${mois}-${String(i + 1).padStart(2, '0')}`);
  const dumois = creneaux.filter((c) => c.date.startsWith(mois));
  const presents = new Set(dumois.map((c) => c.agentId));
  // Tous les agents actifs de la rotation, plus quiconque a un créneau ce mois-là (l'admin par exemple).
  const lignes = agents
    .filter((x) => (x.actif && x.rotation) || presents.has(String(x.id)))
    .sort((x, y) => (VILLES_ORDRE.indexOf(x.ville) - VILLES_ORDRE.indexOf(y.ville)) || x.initiales.localeCompare(y.initiales));
  const aPourvoir = jours.filter((d) => dumois.some((c) => c.date === d && !c.agentId));
  const grise = (d: string) => jourSemaine(d) >= 6 || estFerie(d);
  const colonnes = { gridTemplateColumns: `22mm repeat(${nbJours}, minmax(0, 1fr))` };
  const cellule = 'flex items-center justify-center border-b border-r border-[#aeb7bd]';
  // Les lignes remplissent la page (A4 paysage) : plus hautes s'il y a peu d'agents.
  const nbLignes = lignes.length + (aPourvoir.length ? 1 : 0);
  const hauteur = { height: `${Math.min(12, Math.max(6, 140 / Math.max(nbLignes, 1)))}mm` };

  return (
    <Feuille>
      <header className="flex items-center justify-between gap-4">
        <h2 className="flex items-center gap-2 text-[18pt] font-bold capitalize [font-stretch:85%]"><Logo taille={26} />Astreintes : {MOIS[m - 1]} {a}</h2>
        <p className="text-[9pt] text-attenue">
          {brouillon && <strong className="text-action-texte">Contient un BROUILLON non publié. </strong>}
          Édité le {dateFr(new Date().toISOString().slice(0, 10))}.
        </p>
      </header>
      <div className="grid border-l border-t border-[#aeb7bd] text-[8pt]" style={colonnes}>
        <div className={`${cellule} row-span-2 bg-[#eef1f0] font-semibold`}>Agent</div>
        {jours.map((d) => (
          <div key={d} className={`${cellule} h-[6mm] font-semibold ${grise(d) ? 'bg-[#d3d9dc]' : 'bg-[#eef1f0]'}`}>{Number(d.slice(8))}</div>
        ))}
        {jours.map((d) => (
          <div key={d} className={`${cellule} h-[6mm] ${grise(d) ? 'bg-[#d3d9dc]' : 'bg-[#eef1f0]'}`}>
            {LETTRES[jourSemaine(d) - 1]}
          </div>
        ))}
        {lignes.map((agent, i) => {
          const id = String(agent.id);
          const nouvelleVille = i > 0 && lignes[i - 1]!.ville !== agent.ville;
          return [
            <div key={id} style={hauteur} className={`${cellule} justify-between gap-1 px-1 ${nouvelleVille ? 'border-t-2 border-t-[#58626c]' : ''}`}>
              <span className="initiales rounded px-1 py-px text-[10pt] text-white" style={{ background: agent.couleur }}>{agent.initiales}</span>
              <span className="truncate text-[6pt] text-attenue">{agent.rotation ? agent.ville.slice(0, 3) : 'hors rot.'}</span>
            </div>,
            ...jours.map((d) => {
              const x = couvert(d) ? codeDuJour(dumois, id, d) : null;
              const absent = !!indisponible?.(id, d);
              const fond = absent ? 'bg-[#aab3b9]'
                : !couvert(d) ? 'bg-[repeating-linear-gradient(45deg,#f4f6f5_0,#f4f6f5_2px,#e2e6e4_2px,#e2e6e4_4px)]'
                : grise(d) ? 'bg-[#eef1f0]' : '';
              return (
                <div key={`${id}-${d}`} style={hauteur} className={`${cellule} ${fond} ${nouvelleVille ? 'border-t-2 border-t-[#58626c]' : ''}`}>
                  {x && (
                    <span className="initiales flex h-full w-full items-center justify-center text-[8pt]"
                      style={x.renfort
                        ? { background: `${agent.couleur}55`, color: '#17202b', boxShadow: `inset 0 0 0 1.5px ${agent.couleur}` }
                        : { background: agent.couleur, color: 'white' }}>
                      {x.code}
                    </span>
                  )}
                  {!x && absent && <span className="text-[6pt] font-semibold text-[#2b333b]">abs.</span>}
                </div>
              );
            }),
          ];
        })}
        {aPourvoir.length > 0 && [
          <div key="ap" style={hauteur} className={`${cellule} border-t-2 border-t-[#58626c] px-1 text-[7pt] font-semibold text-action-texte`}>À pourvoir</div>,
          ...jours.map((d) => (
            <div key={`ap-${d}`} style={hauteur} className={`${cellule} border-t-2 border-t-[#58626c]`}>
              {aPourvoir.includes(d) && <span className="h-[5mm] w-[5mm] rounded-sm border-2 border-dashed border-action" />}
            </div>
          )),
        ]}
      </div>
      <footer className="flex flex-wrap gap-x-5 gap-y-1 text-[8pt] text-attenue">
        <span><strong className="text-encre">JN</strong> jour et nuit (titulaire)</span>
        <span><strong className="text-encre">J</strong> jour seul</span>
        <span><strong className="text-encre">N</strong> nuit seule</span>
        <span><strong className="text-encre">R</strong> (case claire) renfort de jour à Valence</span>
        <span>Jour 8h – 18h, nuit 18h – 8h. Du vendredi 18h au lundi 8h : le titulaire du week-end pour les 3 villes.</span>
        <span>Week-ends et jours fériés grisés.</span>
        {indisponible && <span><span className="rounded-sm bg-[#aab3b9] px-1 font-semibold text-[#2b333b]">abs.</span> en congés</span>}
      </footer>
    </Feuille>
  );
}
