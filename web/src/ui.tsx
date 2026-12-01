import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { BandeTricolore, LogoOrganisation, useLogoOrganisation } from './organisation';

/** Crêtes de l'empreinte (docs/logo) : trois en grand, deux, plus épaisses, sous 32 px. */
const CRETES_GRAND = [
  'M32.5 190V112A95.5 95.5 0 0 1 223.5 112V176A7.5 7.5 0 0 1 208.5 176V112A80.5 80.5 0 0 0 47.5 112V190A7.5 7.5 0 0 1 32.5 190Z',
  'M57.5 213V112A70.5 70.5 0 0 1 198.5 112V202A7.5 7.5 0 0 1 183.5 202V112A55.5 55.5 0 0 0 72.5 112V213A7.5 7.5 0 0 1 57.5 213Z',
  'M82.5 230V112A45.5 45.5 0 0 1 173.5 112V220A7.5 7.5 0 0 1 158.5 220V112A30.5 30.5 0 0 0 97.5 112V230A7.5 7.5 0 0 1 82.5 230Z',
];
const CRETES_PETIT = [
  'M32 192V112A96 96 0 0 1 224 112V176A12 12 0 0 1 200 176V112A72 72 0 0 0 56 112V192A12 12 0 0 1 32 192Z',
  'M74 228V112A54 54 0 0 1 182 112V216A12 12 0 0 1 158 216V112A30 30 0 0 0 98 112V228A12 12 0 0 1 74 228Z',
];
const LUNE = 'M125.25 99.01A21 21 0 1 0 145.94 126.6A17.5 17.5 0 1 1 125.25 99.01Z';

/** Le symbole permDPS : une empreinte dont le cœur est un croissant de lune. */
export function Logo({ taille = 30 }: { taille?: number }) {
  return (
    <svg aria-hidden="true" height={taille} width={Math.round(taille * 208 / 232)} viewBox="24 10 208 232" fill="#232C6B">
      {(taille <= 32 ? CRETES_PETIT : CRETES_GRAND).map((d) => <path key={d} d={d} />)}
      <path d={LUNE} />
    </svg>
  );
}

/** Page centrée des écrans d'accès (connexion, changement de mot de passe). */
export function PageAcces({ titre, children }: { titre: string; children: ReactNode }) {
  const logoOrganisation = useLogoOrganisation();
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-sm flex-col gap-7">
        <div className="flex items-center gap-3">
          <Logo taille={44} />
          <span className="initiales text-4xl">permDPS</span>
          <span className="ml-auto"><LogoOrganisation hauteur={48} /></span>
        </div>
        <section className="relative flex flex-col gap-5 overflow-hidden rounded-2xl border border-trait bg-surface p-7">
          {logoOrganisation && <BandeTricolore hauteur={4} className="absolute inset-x-0 top-0" />}
          <h1 className="text-2xl font-bold [font-stretch:85%]">{titre}</h1>
          {children}
        </section>
      </div>
    </main>
  );
}

export function Champ({ label, aide, ...props }: { label: string; aide?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">{label}</label>
      <input id={id} {...props}
        className="min-h-11 rounded-lg border border-[#7d878e] bg-surface px-3 text-base focus-visible:border-nuit" />
      {aide}
    </div>
  );
}

/** Champ mot de passe avec un bouton pour afficher ce qu'on tape. */
export function ChampMotDePasse(props: { label: string; aide?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  const { label, aide, ...reste } = props;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">{label}</label>
      {/* Le contour de focus est porté par le cadre, qui contient le champ et le bouton. */}
      <div className="flex rounded-lg border border-[#7d878e] bg-surface focus-within:border-nuit has-[input:focus-visible]:outline-3 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-action">
        <input id={id} type={visible ? 'text' : 'password'} {...reste}
          className="min-h-11 min-w-0 flex-1 rounded-l-lg bg-transparent px-3 text-base outline-none" />
        <button type="button" onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} aria-pressed={visible}
          className="min-w-20 rounded-r-lg px-3 text-sm font-semibold text-nuit">
          {visible ? 'Masquer' : 'Afficher'}
        </button>
      </div>
      {aide}
    </div>
  );
}

export function BoutonPrincipal({ children, ...props }: { children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...props}
      className="min-h-12 rounded-lg bg-nuit px-5 text-base font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
      {children}
    </button>
  );
}

export function MessageErreur({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="rounded-lg bg-action-fond px-3 py-2.5 text-sm font-semibold text-action-texte">
      {children}
    </div>
  );
}

/** Style commun des listes déroulantes et champs de date. */
export const CHAMP = 'min-h-11 rounded-lg border border-[#7d878e] bg-surface px-3 focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-action';

export function Bouton({ variante = 'secondaire', ...props }: { variante?: 'principal' | 'secondaire' | 'discret' | 'danger' } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const styles = {
    principal: 'bg-nuit text-white',
    secondaire: 'border border-[#7d878e] bg-surface',
    discret: 'text-nuit underline',
    /** Action destructrice : discrète, en rouge, jamais à côté du bouton principal. */
    danger: 'text-[#b42318] hover:bg-[#fdecea]',
  }[variante];
  return <button type="button" {...props} className={`min-h-10 rounded-lg px-4 text-sm font-semibold disabled:opacity-50 ${styles} ${props.className ?? ''}`} />;
}

/**
 * Bouton qui ouvre une petite liste de choix. Échap ou un clic à côté la ferment ;
 * le focus va sur le premier choix.
 */
export function Menu({ libelle, choix, className = '' }: {
  libelle: string; choix: { libelle: string; onClick: () => void }[]; className?: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const zone = useRef<HTMLDivElement>(null);
  const declencheur = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!ouvert) return;
    zone.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus();
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') setOuvert(false); };
    const clic = (e: PointerEvent) => { if (!zone.current?.contains(e.target as Node)) setOuvert(false); };
    document.addEventListener('keydown', touche);
    document.addEventListener('pointerdown', clic);
    return () => {
      document.removeEventListener('keydown', touche);
      document.removeEventListener('pointerdown', clic);
    };
  }, [ouvert]);
  return (
    <div ref={zone} className="relative">
      <button ref={declencheur} type="button" aria-haspopup="menu" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}
        className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#7d878e] bg-surface px-4 text-sm font-semibold ${className}`}>
        {libelle}
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
      </button>
      {ouvert && (
        <div role="menu" aria-label={libelle}
          className="absolute top-full right-0 z-20 mt-1 flex w-72 flex-col rounded-xl border border-trait bg-surface p-1.5 shadow-lg">
          {choix.map((c) => (
            <button key={c.libelle} type="button" role="menuitem" onClick={() => { setOuvert(false); declencheur.current?.focus(); c.onClick(); }}
              className="min-h-11 rounded-lg px-3 text-left text-sm font-semibold hover:bg-fond">
              {c.libelle}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
