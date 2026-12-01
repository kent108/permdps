import { useCallback, useEffect, useRef, useState } from 'react';
import { Agents } from './Agents';
import { ATraiter } from './ATraiter';
import { api, type Moi } from './api';
import { ChangerMotDePasse } from './ChangerMotDePasse';
import { Connexion } from './Connexion';
import { EspaceAgent } from './EspaceAgent';
import { Equite } from './Equite';
import { Journal } from './Journal';
import { Planning } from './Planning';
import { LogoOrganisation } from './organisation';
import { Logo } from './ui';

type Etat = { phase: 'chargement' } | { phase: 'deconnecte' } | { phase: 'connecte'; moi: Moi };

export function App() {
  const [etat, setEtat] = useState<Etat>({ phase: 'chargement' });
  const [changerMdp, setChangerMdp] = useState(false);
  const [page, setPage] = useState<'atraiter' | 'planning' | 'equite' | 'agents' | 'journal' | 'astreintes' | 'absences'>('planning');
  const [aRepondre, setARepondre] = useState(0);
  // Hauteur réelle de l'en-tête admin (il passe sur deux lignes en écran étroit), pour les écrans pleine hauteur.
  const entete = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = entete.current;
    if (!el) return;
    const mesurer = () => document.documentElement.style.setProperty('--hauteur-entete', `${el.offsetHeight}px`);
    mesurer();
    const obs = new ResizeObserver(mesurer);
    obs.observe(el);
    return () => obs.disconnect();
  });
  const compterReponses = useCallback((n: number) => setARepondre(n), []);
  const [aValider, setAValider] = useState(0);
  const [expiree, setExpiree] = useState(false);

  // Déconnexion automatique après 3 heures sans activité ou 12 heures de session (décidée par le serveur).
  useEffect(() => {
    const surExpiration = () => {
      setChangerMdp(false);
      setExpiree(true);
      setEtat({ phase: 'deconnecte' });
    };
    window.addEventListener('session-expiree', surExpiration);
    return () => window.removeEventListener('session-expiree', surExpiration);
  }, []);
  const compter = useCallback((n: number) => setAValider(n), []);

  const recharger = () => api.moi()
    .then((moi) => setEtat({ phase: 'connecte', moi }))
    .catch(() => setEtat({ phase: 'deconnecte' }));

  useEffect(() => { recharger(); }, []);

  // Compteur « À traiter » de l'admin, rafraîchi quand il revient sur l'application.
  const estAdmin = etat.phase === 'connecte' && etat.moi.role === 'admin' && !etat.moi.doitChangerMotDePasse;
  useEffect(() => {
    if (!estAdmin) return;
    const majCompteur = () => {
      api.aTraiter().then((d) => setAValider(d.echanges.length + d.congesDemandes.length)).catch(() => undefined);
      if (etat.phase === 'connecte' && etat.moi.rotation) {
        const moiId = String(etat.moi.id);
        api.echanges().then((e) => setARepondre(e.filter((x) => x.versId === moiId && x.statut === 'attente_agent').length)).catch(() => undefined);
      }
    };
    majCompteur();
    const auRetour = () => { if (document.visibilityState === 'visible') majCompteur(); };
    document.addEventListener('visibilitychange', auRetour);
    return () => document.removeEventListener('visibilitychange', auRetour);
  }, [estAdmin, page]);

  async function deconnecter() {
    await api.deconnexion().catch(() => undefined);
    setChangerMdp(false);
    setEtat({ phase: 'deconnecte' });
  }

  if (etat.phase === 'chargement') {
    return <p className="p-8 text-attenue" role="status">Chargement…</p>;
  }
  if (etat.phase === 'deconnecte') {
    return <Connexion expiree={expiree} onConnecte={(moi) => { setExpiree(false); setEtat({ phase: 'connecte', moi }); }} />;
  }

  const { moi } = etat;
  if (moi.doitChangerMotDePasse || changerMdp) {
    return (
      <ChangerMotDePasse moi={moi} onDeconnexion={deconnecter}
        onChange={() => { setChangerMdp(false); recharger(); }}
        onAnnuler={moi.doitChangerMotDePasse ? undefined : () => setChangerMdp(false)} />
    );
  }

  if (moi.role !== 'admin') {
    return <EspaceAgent moi={moi} onMotDePasse={() => setChangerMdp(true)} onDeconnexion={deconnecter} />;
  }

  return (
    <div className="min-h-screen">
      <header ref={entete} className="border-b border-trait bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <Logo />
          <span className="initiales text-xl">permDPS</span>
          <LogoOrganisation hauteur={32} />
          <nav aria-label="Navigation principale" className="flex gap-1 sm:ml-4">
            {([['atraiter', 'À traiter'], ['planning', 'Planning'], ['equite', 'Équité'], ['agents', 'Agents'], ['journal', 'Journal'],
              // Admin qui prend aussi des astreintes : ses pages d'agent.
              ...(moi.rotation ? [['astreintes', 'Mes astreintes'], ['absences', 'Mes absences']] as const : [])] as const).map(([id, libelle]) => (
              <button key={id} type="button" onClick={() => setPage(id)} aria-current={page === id ? 'page' : undefined}
                className={`flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm ${page === id ? 'bg-[#e2e6f4] font-bold text-nuit' : 'font-medium'}`}>
                {libelle}
                {id === 'atraiter' && aValider > 0 && (
                  <span className="rounded-full bg-[#b4470f] px-1.5 text-xs font-bold text-white" aria-label={`${aValider} à valider`}>{aValider}</span>
                )}
                {id === 'astreintes' && aRepondre > 0 && (
                  <span className="rounded-full bg-[#b4470f] px-1.5 text-xs font-bold text-white"
                    aria-label={`${aRepondre} réponse${aRepondre > 1 ? 's' : ''} attendue${aRepondre > 1 ? 's' : ''}`}>{aRepondre}</span>
                )}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <span className="initiales rounded-full px-2.5 py-2 text-sm text-white" style={{ background: moi.couleur }}>
              {moi.initiales}
            </span>
            <span className="hidden text-sm text-attenue sm:inline">
              {moi.rotation ? 'Administrateur, d’astreinte aussi' : 'Administrateur'}
            </span>
            <button type="button" onClick={() => setChangerMdp(true)}
              className="min-h-10 rounded-lg px-3 text-sm font-semibold text-nuit">
              Mot de passe
            </button>
            <button type="button" onClick={deconnecter}
              className="min-h-10 rounded-lg border border-trait px-3 text-sm font-semibold">
              Se déconnecter
            </button>
          </div>
        </div>
      </header>
      {page === 'astreintes' || page === 'absences'
        ? <EspaceAgent key={page} moi={moi} integre={page} onCompte={compterReponses} />
        : page === 'agents' ? <Agents />
        : page === 'equite' ? <Equite />
        : page === 'journal' ? <Journal />
        : page === 'atraiter' ? <ATraiter moiId={moi.id} onCompte={compter} onVoirPlanning={() => setPage('planning')} />
        : <Planning />}
    </div>
  );
}
