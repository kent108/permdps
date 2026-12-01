import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { problemesIdentifiant, VILLES } from '@permdps/shared';
import { numeroSemaine } from '@permdps/shared';
import { api, ErreurApi, type AgentVue, type AlternanceVue, type AptitudeVue, type IndispoVue, type NouvelAgent, type Periode } from './api';
import { aujourdhui, libelleAlternance, periodeFr, PALETTE } from './format';
import { Bouton, CHAMP, MessageErreur } from './ui';

const LIBELLE_NIVEAU = { jour: 'Jour uniquement, pas de nuit', aucune: 'Aucune astreinte' } as const;
const LIBELLE_TYPE = { conges: 'Congés', indispo: 'Indisponible' } as const;

function message(err: unknown): string {
  if (err instanceof ErreurApi) return [err.message, ...err.problemes].join(' ');
  return 'Action impossible. Vérifiez votre réseau.';
}

/** « Prend des astreintes » : placé par la génération, part dans l'équité, proposé aux échanges. */
function CaseRotation({ coche, onChange }: { coche: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-start gap-2.5 text-sm">
      <input type="checkbox" className="mt-0.5 size-5 flex-none accent-nuit" checked={coche} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="font-semibold">Prend des astreintes (dans la rotation)</span>
        <span className="block text-xs text-attenue">
          Placé par la génération, part attendue dans l’équité, proposé pour les échanges. Un administrateur peut l’être aussi.
        </span>
      </span>
    </label>
  );
}

export function Pastille({ initiales, couleur, grande = false }: { initiales: string; couleur: string; grande?: boolean }) {
  return (
    <span className={`initiales inline-block rounded-md px-2 py-1 text-white ${grande ? 'text-2xl' : 'text-lg'}`} style={{ background: couleur }}>
      {initiales}
    </span>
  );
}

function ChoixCouleur({ valeur, onChange, prises }: { valeur: string; onChange: (c: string) => void; prises: Map<string, string> }) {
  const deja = prises.get(valeur);
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold">Couleur dans le planning</legend>
      <div className="flex flex-wrap gap-1.5">
        {PALETTE.map((c, i) => (
          <button key={c} type="button" onClick={() => onChange(c)} aria-pressed={valeur === c}
            aria-label={`Couleur ${i + 1}${prises.has(c) ? `, déjà utilisée par ${prises.get(c)}` : ''}`}
            className="size-9 rounded-lg" style={{ background: c, boxShadow: valeur === c ? '0 0 0 2px #fff, 0 0 0 4px #17202b' : undefined }} />
        ))}
      </div>
      {deja && <p className="mt-1.5 text-sm text-action-texte">Couleur déjà utilisée par {deja}.</p>}
    </fieldset>
  );
}


function Etiquette({ texte, children }: { texte: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-semibold">
      {texte}
      {children}
    </label>
  );
}

/** Mot de passe provisoire : affiché une seule fois. */
function Provisoire({ initiales, motDePasse, onFermer }: { initiales: string; motDePasse: string; onFermer: () => void }) {
  const [copie, setCopie] = useState(false);
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-2xl border-2 border-action bg-surface p-5">
      <h2 className="text-lg font-bold">Mot de passe provisoire de {initiales}</h2>
      <p className="initiales select-all break-all rounded-lg bg-fond px-3 py-3 text-2xl tracking-wide">{motDePasse}</p>
      <p className="text-sm text-attenue">
        Il ne sera plus affiché. Remettez-le en main propre : l’agent devra le changer à sa première connexion.
      </p>
      <div className="flex flex-wrap gap-2">
        <Bouton onClick={() => navigator.clipboard?.writeText(motDePasse).then(() => setCopie(true))}>
          {copie ? 'Copié' : 'Copier'}
        </Bouton>
        <Bouton variante="principal" onClick={onFermer}>C’est noté</Bouton>
      </div>
    </div>
  );
}

function NouvelAgentForm({ prises, onCree, onAnnuler }: {
  prises: Map<string, string>; onCree: (a: AgentVue, mdp: string) => void; onAnnuler: () => void;
}) {
  const [a, setA] = useState<NouvelAgent>({ identifiant: '', initiales: '', ville: 'Valence', couleur: PALETTE[0]!, role: 'agent' });
  const [erreur, setErreur] = useState('');
  const problemes = a.identifiant ? problemesIdentifiant(a.identifiant, a.initiales) : [];
  const valide = a.identifiant && !problemes.length && /^[A-Z]{2,4}$/.test(a.initiales);

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setErreur('');
    try {
      const r = await api.creerAgent(a);
      onCree(r.agent, r.motDePasseProvisoire);
    } catch (err) { setErreur(message(err)); }
  }

  return (
    <form onSubmit={envoyer} className="flex flex-col gap-4">
      <h2 className="text-xl font-bold [font-stretch:85%]">Nouveau compte</h2>
      {erreur && <MessageErreur>{erreur}</MessageErreur>}
      <Etiquette texte="Initiales (affichées dans le planning)">
        <input className={`${CHAMP} uppercase`} maxLength={4} value={a.initiales}
          onChange={(e) => setA({ ...a, initiales: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })} />
      </Etiquette>
      <Etiquette texte="Identifiant de connexion">
        <input className={CHAMP} autoCapitalize="none" spellCheck={false} value={a.identifiant}
          onChange={(e) => setA({ ...a, identifiant: e.target.value.trim() })} />
        <span className={`text-xs font-normal ${problemes.length ? 'text-action-texte' : 'text-attenue'}`}>
          {problemes.length ? problemes.join(' ') : 'Au moins 6 caractères, différent des initiales. Ex. : ab.valence7'}
        </span>
      </Etiquette>
      <div className="grid grid-cols-2 gap-3">
        <Etiquette texte="Ville">
          <select className={CHAMP} value={a.ville} onChange={(e) => setA({ ...a, ville: e.target.value })}>
            {VILLES.map((v) => <option key={v}>{v}</option>)}
          </select>
        </Etiquette>
        <Etiquette texte="Rôle">
          <select className={CHAMP} value={a.role} onChange={(e) => {
            const role = e.target.value as NouvelAgent['role'];
            setA({ ...a, role, rotation: role === 'agent' });
          }}>
            <option value="agent">Agent</option>
            <option value="admin">Administrateur</option>
          </select>
        </Etiquette>
      </div>
      <CaseRotation coche={a.rotation ?? a.role === 'agent'} onChange={(rotation) => setA({ ...a, rotation })} />
      <ChoixCouleur valeur={a.couleur} onChange={(couleur) => setA({ ...a, couleur })} prises={prises} />
      <div className="flex flex-wrap gap-2">
        <Bouton variante="principal" type="submit" disabled={!valide}>Créer le compte</Bouton>
        <Bouton onClick={onAnnuler}>Annuler</Bouton>
      </div>
    </form>
  );
}

function ListePeriodes<T extends Periode>({ titre, vide, elements, libelle, onRetirer, children }: {
  titre: string; vide: string; elements: T[]; libelle: (p: T) => string;
  onRetirer: (p: T) => void; children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 border-t border-trait pt-4">
      <h3 className="font-bold">{titre}</h3>
      {elements.length === 0 && <p className="text-sm text-attenue">{vide}</p>}
      <ul className="flex flex-col gap-1.5">
        {elements.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#eef1f0] py-1.5 pl-3 pr-1.5 text-sm font-semibold">
            {libelle(p)}
            <button type="button" onClick={() => onRetirer(p)} aria-label={`Retirer : ${libelle(p)}`}
              className="min-h-9 rounded-md border border-[#c98a63] bg-surface px-3">Retirer</button>
          </li>
        ))}
      </ul>
      {children}
    </section>
  );
}

function PanneauAgent({ agent, aptitudes, indisponibilites, alternances, prises, onChange, onProvisoire, onFermer }: {
  agent: AgentVue; aptitudes: AptitudeVue[]; indisponibilites: IndispoVue[]; alternances: AlternanceVue[]; prises: Map<string, string>;
  onChange: () => void; onProvisoire: (mdp: string) => void; onFermer: () => void;
}) {
  const [compte, setCompte] = useState({ initiales: agent.initiales, ville: agent.ville, couleur: agent.couleur });
  const [erreur, setErreur] = useState('');
  const [confirmerReinit, setConfirmerReinit] = useState(false);
  const [apt, setApt] = useState({ niveau: 'jour', debut: aujourdhui(), fin: '' });
  const [indispo, setIndispo] = useState<{ debut: string; fin: string; type: IndispoVue['type'] }>({ debut: aujourdhui(), fin: '', type: 'conges' });
  const [alt, setAlt] = useState<{ parite: AlternanceVue['parite']; blocs: AlternanceVue['blocs']; debut: string; fin: string }>(
    { parite: 'paire', blocs: 'weekend', debut: aujourdhui(), fin: '' });
  const semaineCourante = numeroSemaine(aujourdhui());

  useEffect(() => {
    setCompte({ initiales: agent.initiales, ville: agent.ville, couleur: agent.couleur });
    setConfirmerReinit(false);
    setErreur('');
  }, [agent]);

  const agir = (action: () => Promise<unknown>) => async () => {
    setErreur('');
    try { await action(); onChange(); } catch (err) { setErreur(message(err)); }
  };

  const modifie = compte.initiales !== agent.initiales || compte.ville !== agent.ville || compte.couleur !== agent.couleur;
  const autresCouleurs = new Map([...prises].filter(([, ini]) => ini !== agent.initiales));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3">
          <Pastille initiales={agent.initiales} couleur={compte.couleur} grande />
          <div>
            <h2 className="text-xl font-bold [font-stretch:85%]">{agent.identifiant}</h2>
            <p className="text-sm text-attenue">{agent.role === 'admin' ? 'Administrateur' : 'Agent'}{agent.actif ? '' : ', compte désactivé'}</p>
          </div>
        </div>
        <Bouton variante="discret" onClick={onFermer}>Fermer</Bouton>
      </div>
      {erreur && <MessageErreur>{erreur}</MessageErreur>}

      <section className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Etiquette texte="Initiales">
            <input className={`${CHAMP} uppercase`} maxLength={4} value={compte.initiales}
              onChange={(e) => setCompte({ ...compte, initiales: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })} />
          </Etiquette>
          <Etiquette texte="Ville">
            <select className={CHAMP} value={compte.ville} onChange={(e) => setCompte({ ...compte, ville: e.target.value })}>
              {VILLES.map((v) => <option key={v}>{v}</option>)}
            </select>
          </Etiquette>
        </div>
        <ChoixCouleur valeur={compte.couleur} onChange={(couleur) => setCompte({ ...compte, couleur })} prises={autresCouleurs} />
        <div><Bouton variante="principal" disabled={!modifie} onClick={agir(() => api.modifierAgent(agent.id, compte))}>Enregistrer</Bouton></div>
      </section>

      <ListePeriodes titre="Restrictions" vide="Aucune restriction : apte jour et nuit." elements={aptitudes}
        libelle={(a) => `${LIBELLE_NIVEAU[a.niveau]}, ${periodeFr(a.debut, a.fin)}`}
        onRetirer={(a) => agir(() => api.supprimerAptitude(a.id))()}>
        <div className="flex flex-col gap-2 rounded-lg bg-fond p-3">
          <fieldset className="flex flex-col gap-1 text-sm">
            <legend className="mb-1 font-semibold">Ajouter une restriction</legend>
            {(['jour', 'aucune'] as const).map((n) => (
              <label key={n} className="flex min-h-9 items-center gap-2">
                <input type="radio" name={`niveau-${agent.id}`} checked={apt.niveau === n} onChange={() => setApt({ ...apt, niveau: n })} className="size-4 accent-nuit" />
                {LIBELLE_NIVEAU[n]}
              </label>
            ))}
          </fieldset>
          <div className="grid grid-cols-2 gap-2">
            <Etiquette texte="À partir du"><input type="date" className={CHAMP} value={apt.debut} onChange={(e) => setApt({ ...apt, debut: e.target.value })} /></Etiquette>
            <Etiquette texte="Jusqu’au (facultatif)"><input type="date" className={CHAMP} value={apt.fin} onChange={(e) => setApt({ ...apt, fin: e.target.value })} /></Etiquette>
          </div>
          <div><Bouton disabled={!apt.debut} onClick={agir(() => api.ajouterAptitude(agent.id, { ...apt, fin: apt.fin || null }))}>Ajouter la restriction</Bouton></div>
        </div>
      </ListePeriodes>

      <ListePeriodes titre="Congés et indisponibilités" vide="Aucune absence." elements={indisponibilites}
        libelle={(p) => `${LIBELLE_TYPE[p.type]} ${periodeFr(p.debut, p.fin)}${p.statut === 'demandee' ? ' (demande en attente, voir À traiter)' : p.statut === 'refusee' ? ' (refusé)' : ''}`}
        onRetirer={(p) => agir(() => api.supprimerIndisponibilite(p.id))()}>
        <p className="-mt-1 text-xs text-attenue">
          Les deux écartent l’agent du planning. Seuls les congés apparaissent (« abs. ») sur le PDF mensuel.
        </p>
        <div className="flex flex-col gap-2 rounded-lg bg-fond p-3">
          <fieldset className="flex flex-wrap gap-x-4 text-sm">
            <legend className="mb-1 font-semibold">Ajouter</legend>
            {(['conges', 'indispo'] as const).map((t) => (
              <label key={t} className="flex min-h-9 items-center gap-2">
                <input type="radio" name={`type-${agent.id}`} checked={indispo.type === t} onChange={() => setIndispo({ ...indispo, type: t })} className="size-4 accent-nuit" />
                {t === 'conges' ? 'Congés' : 'Indisponibilité'}
              </label>
            ))}
          </fieldset>
          <div className="grid grid-cols-2 gap-2">
            <Etiquette texte="Du"><input type="date" className={CHAMP} value={indispo.debut} onChange={(e) => setIndispo({ ...indispo, debut: e.target.value })} /></Etiquette>
            <Etiquette texte="Au (facultatif)"><input type="date" className={CHAMP} value={indispo.fin} onChange={(e) => setIndispo({ ...indispo, fin: e.target.value })} /></Etiquette>
          </div>
          <div>
            <Bouton disabled={!indispo.debut} onClick={agir(() => api.ajouterIndisponibilite(agent.id, { debut: indispo.debut, fin: indispo.fin || null, type: indispo.type }))}>
              {indispo.type === 'conges' ? 'Ajouter les congés' : 'Ajouter l’indisponibilité'}
            </Bouton>
          </div>
        </div>
      </ListePeriodes>
      <ListePeriodes titre="Alternance (génération)" vide="Aucune alternance." elements={alternances}
        libelle={(a) => `${libelleAlternance(a)}, ${periodeFr(a.debut, a.fin)}`}
        onRetirer={(a) => agir(() => api.supprimerAlternance(a.id))()}>
        <p className="-mt-1 text-xs text-attenue">
          La génération ne place pas {agent.initiales} sur ces blocs. Les échanges et vos modifications restent libres.
          Numéro de semaine du calendrier : nous sommes en semaine {semaineCourante} ({semaineCourante % 2 === 0 ? 'paire' : 'impaire'}).
        </p>
        <div className="flex flex-col gap-2 rounded-lg bg-fond p-3">
          <div className="grid grid-cols-2 gap-2">
            <Etiquette texte="Pas d’astreinte sur">
              <select className={CHAMP} value={alt.blocs} onChange={(e) => setAlt({ ...alt, blocs: e.target.value as AlternanceVue['blocs'] })}>
                <option value="weekend">les week-ends</option>
                <option value="semaine">les blocs semaine</option>
                <option value="tous">semaine et week-end</option>
              </select>
            </Etiquette>
            <Etiquette texte="Des semaines">
              <select className={CHAMP} value={alt.parite} onChange={(e) => setAlt({ ...alt, parite: e.target.value as AlternanceVue['parite'] })}>
                <option value="paire">paires</option>
                <option value="impaire">impaires</option>
              </select>
            </Etiquette>
            <Etiquette texte="À partir du"><input type="date" className={CHAMP} value={alt.debut} onChange={(e) => setAlt({ ...alt, debut: e.target.value })} /></Etiquette>
            <Etiquette texte="Jusqu’au (facultatif)"><input type="date" className={CHAMP} value={alt.fin} onChange={(e) => setAlt({ ...alt, fin: e.target.value })} /></Etiquette>
          </div>
          <div><Bouton disabled={!alt.debut} onClick={agir(() => api.ajouterAlternance(agent.id, { ...alt, fin: alt.fin || null }))}>Ajouter l’alternance</Bouton></div>
        </div>
      </ListePeriodes>
      <p className="text-xs text-attenue">Aucun motif n’est demandé ni enregistré.</p>

      <section className="flex flex-col gap-2 border-t border-trait pt-4">
        <h3 className="font-bold">Astreintes</h3>
        <CaseRotation coche={agent.rotation} onChange={(rotation) => agir(() => api.modifierAgent(agent.id, { rotation }))()} />
      </section>

      <section className="flex flex-col gap-2 border-t border-trait pt-4">
        <h3 className="font-bold">Accès</h3>
        {!confirmerReinit ? (
          <div className="flex flex-wrap gap-2">
            <Bouton onClick={() => setConfirmerReinit(true)}>Réinitialiser le mot de passe</Bouton>
            <Bouton onClick={agir(() => api.modifierAgent(agent.id, { actif: !agent.actif }))}>
              {agent.actif ? 'Désactiver le compte' : 'Réactiver le compte'}
            </Bouton>
          </div>
        ) : (
          <div className="flex flex-col gap-2 rounded-lg bg-action-fond p-3 text-sm text-action-texte">
            <p className="font-semibold">{agent.initiales} sera déconnecté et devra utiliser un nouveau mot de passe provisoire.</p>
            <div className="flex gap-2">
              <Bouton variante="principal" onClick={agir(async () => {
                const r = await api.reinitialiser(agent.id);
                setConfirmerReinit(false);
                onProvisoire(r.motDePasseProvisoire);
              })}>Confirmer</Bouton>
              <Bouton onClick={() => setConfirmerReinit(false)}>Annuler</Bouton>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

/** Nombre maximum d'agents d'une même ville en congés le même jour (vide : sans limite). */
function Quotas() {
  const [valeurs, setValeurs] = useState<Record<string, string>>({});
  const [enregistre, setEnregistre] = useState<Record<string, string>>({});
  const [erreur, setErreur] = useState('');
  const [ok, setOk] = useState(false);

  useEffect(() => {
    api.quotas().then((q) => {
      const v = Object.fromEntries(VILLES.map((ville) => [ville, q[ville] ? String(q[ville]) : '']));
      setValeurs(v);
      setEnregistre(v);
    }).catch(() => undefined);
  }, []);

  async function enregistrer() {
    setErreur('');
    try {
      const q = await api.enregistrerQuotas(Object.fromEntries(VILLES.map((v) => [v, valeurs[v] ? Number(valeurs[v]) : null])));
      const v = Object.fromEntries(VILLES.map((ville) => [ville, q[ville] ? String(q[ville]) : '']));
      setValeurs(v);
      setEnregistre(v);
      setOk(true);
    } catch (e) {
      setErreur(message(e));
    }
  }

  const modifie = VILLES.some((v) => (valeurs[v] ?? '') !== (enregistre[v] ?? ''));
  return (
    <section aria-labelledby="quotas-h" className="mb-5 flex flex-wrap items-end gap-x-5 gap-y-3 rounded-2xl border border-trait bg-surface p-4">
      <div className="min-w-56 flex-1">
        <h2 id="quotas-h" className="font-bold">Quotas de congés</h2>
        <p className="text-sm text-attenue">
          Nombre maximum d’agents d’une même ville en congés le même jour. Au-delà, la demande d’un agent vous est soumise.
          Vide : sans limite.
        </p>
      </div>
      {VILLES.map((v) => (
        <label key={v} className="flex flex-col gap-1 text-sm font-semibold">
          {v}
          <input inputMode="numeric" className={`${CHAMP} w-24`} value={valeurs[v] ?? ''} aria-label={`Quota de congés : ${v}`}
            onChange={(e) => { setOk(false); setValeurs({ ...valeurs, [v]: e.target.value.replace(/\D/g, '') }); }} />
        </label>
      ))}
      <Bouton disabled={!modifie} onClick={enregistrer}>Enregistrer</Bouton>
      {ok && !modifie && <span role="status" className="text-sm font-semibold text-ok">Enregistré.</span>}
      {erreur && <div className="w-full"><MessageErreur>{erreur}</MessageErreur></div>}
    </section>
  );
}

export function Agents() {
  const [agents, setAgents] = useState<AgentVue[]>([]);
  const [aptitudes, setAptitudes] = useState<AptitudeVue[]>([]);
  const [indispos, setIndispos] = useState<IndispoVue[]>([]);
  const [alternances, setAlternances] = useState<AlternanceVue[]>([]);
  const [selection, setSelection] = useState<number | 'nouveau' | null>(null);
  const [provisoire, setProvisoire] = useState<{ initiales: string; motDePasse: string } | null>(null);
  const [erreur, setErreur] = useState('');

  const charger = useCallback(async () => {
    try {
      const [a, d] = await Promise.all([api.agents(), api.disponibilites()]);
      setAgents(a);
      setAptitudes(d.aptitudes);
      setIndispos(d.indisponibilites);
      setAlternances(d.alternances);
    } catch (err) { setErreur(message(err)); }
  }, []);
  useEffect(() => { charger(); }, [charger]);

  const jour = aujourdhui();
  const enCours = (p: Periode) => p.debut <= jour && (!p.fin || p.fin >= jour);
  const aVenir = (p: Periode) => !p.fin || p.fin >= jour;
  const prises = new Map(agents.map((a) => [a.couleur, a.initiales]));
  const choisi = typeof selection === 'number' ? agents.find((a) => a.id === selection) : undefined;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl font-bold [font-stretch:85%]">Agents</h1>
          <p className="max-w-[70ch] text-attenue">Comptes, couleurs, restrictions et indisponibilités. Seules les initiales sont affichées.</p>
        </div>
        <Bouton variante="principal" onClick={() => { setSelection('nouveau'); setProvisoire(null); }}>Ajouter un agent</Bouton>
      </div>
      {erreur && <div className="mb-4"><MessageErreur>{erreur}</MessageErreur></div>}

      <Quotas />

      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[999_1_560px] overflow-x-auto rounded-2xl border border-trait bg-surface">
          <table className="w-full min-w-[520px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-trait text-left text-xs text-attenue">
                <th scope="col" className="p-3">Agent</th>
                <th scope="col" className="p-3">Ville</th>
                <th scope="col" className="p-3">Aptitude aujourd’hui</th>
                <th scope="col" className="p-3">Indisponibilités</th>
                <th scope="col" className="p-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {agents.length === 0 && (
                <tr><td colSpan={5} className="p-6 text-center text-attenue">Aucun agent pour l’instant. Commencez par « Ajouter un agent ».</td></tr>
              )}
              {agents.map((a) => {
                const apt = aptitudes.find((p) => p.agentId === a.id && enCours(p));
                const ind = indispos.filter((p) => p.agentId === a.id && aVenir(p) && p.statut !== 'refusee');
                return (
                  <tr key={a.id} className={`border-b border-trait last:border-0 ${selection === a.id ? 'bg-[#e2e6f4]' : ''} ${a.actif ? '' : 'opacity-60'}`}>
                    <th scope="row" className="p-3 text-left font-normal">
                      <span className="flex items-center gap-2">
                        <Pastille initiales={a.initiales} couleur={a.couleur} />
                        <span className="text-attenue">
                          {a.identifiant}{a.role === 'admin' ? ', admin' : ''}{a.rotation ? '' : ', hors rotation'}{a.actif ? '' : ', désactivé'}
                        </span>
                      </span>
                    </th>
                    <td className="p-3">{a.ville}</td>
                    <td className={`p-3 ${apt ? 'font-semibold text-nuit' : ''}`}>
                      {apt ? LIBELLE_NIVEAU[apt.niveau] : 'Jour et nuit'}
                      {alternances.filter((p) => p.agentId === a.id && aVenir(p)).map((p) => (
                        <span key={p.id} className="block text-xs font-normal text-attenue">{libelleAlternance(p)}</span>
                      ))}
                    </td>
                    <td className={`p-3 ${ind.length ? '' : 'text-attenue'}`}>
                      {ind.length ? ind.map((p) => `${p.type === 'conges' ? 'congés' : 'indispo.'} ${periodeFr(p.debut, p.fin)}`).join(', ') : 'Aucune'}
                    </td>
                    <td className="p-3 text-right">
                      <Bouton onClick={() => { setSelection(a.id); setProvisoire(null); }} aria-label={`Gérer ${a.initiales}`}>Gérer</Bouton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {(selection !== null || provisoire) && (
          <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-4">
            {provisoire && <Provisoire {...provisoire} onFermer={() => setProvisoire(null)} />}
            <div className="rounded-2xl border border-trait bg-surface p-5">
              {selection === 'nouveau' && (
                <NouvelAgentForm prises={prises} onAnnuler={() => setSelection(null)}
                  onCree={(a, mdp) => { setProvisoire({ initiales: a.initiales, motDePasse: mdp }); setSelection(a.id); charger(); }} />
              )}
              {choisi && (
                <PanneauAgent agent={choisi} prises={prises} onChange={charger} onFermer={() => setSelection(null)}
                  aptitudes={aptitudes.filter((p) => p.agentId === choisi.id)}
                  indisponibilites={indispos.filter((p) => p.agentId === choisi.id)}
                  alternances={alternances.filter((p) => p.agentId === choisi.id)}
                  onProvisoire={(mdp) => setProvisoire({ initiales: choisi.initiales, motDePasse: mdp })} />
              )}
            </div>
          </aside>
        )}
      </div>
    </main>
  );
}
