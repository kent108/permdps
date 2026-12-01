import { useEffect, useState } from 'react';

/**
 * Habillage de l'organisation : si le service a déposé son logo sur le serveur, il s'affiche à
 * côté de « permDPS », avec un filet tricolore en haut des pages et un liseré sur la carte de
 * connexion. Sans logo, l'interface reste neutre. Le tricolore est décoratif : jamais de rouge
 * sur un bouton, un texte ou une alerte (l'orange y est réservé à l'action).
 */

/** Teintes officielles (système de design de l'État). */
const BLEU = '#000091';
const ROUGE = '#E1000F';

let demande: Promise<string | null> | null = null;
function adresseLogo(): Promise<string | null> {
  demande ??= fetch('/api/organisation', { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : { logo: null }))
    .then((d: { logo: string | null }) => d.logo)
    .catch(() => null);
  return demande;
}

/** Adresse du logo de l'organisation, ou null (aucun logo : pas d'habillage). */
export function useLogoOrganisation(): string | null {
  const [logo, setLogo] = useState<string | null>(null);
  useEffect(() => {
    let actif = true;
    adresseLogo().then((l) => { if (actif) setLogo(l); });
    return () => { actif = false; };
  }, []);
  return logo;
}

/** Bande bleu-blanc-rouge, purement décorative. */
export function BandeTricolore({ hauteur = 5, className = '' }: { hauteur?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={`flex ${className}`} style={{ height: hauteur }}>
      <span className="flex-1" style={{ background: BLEU }} />
      <span className="flex-1 bg-white" />
      <span className="flex-1" style={{ background: ROUGE }} />
    </div>
  );
}

/** Filet tricolore fixé en haut de toutes les pages, si un logo est déposé. */
export function FiletOrganisation() {
  const logo = useLogoOrganisation();
  return logo ? <BandeTricolore className="fixed inset-x-0 top-0 z-50 print:hidden" /> : null;
}

/** Le logo de l'organisation à côté du nom de l'application, si présent. */
export function LogoOrganisation({ hauteur }: { hauteur: number }) {
  const logo = useLogoOrganisation();
  if (!logo) return null;
  return (
    <span className="flex items-center border-l border-trait pl-3">
      <img src={logo} alt="Logo de l’organisation" style={{ height: hauteur, maxWidth: hauteur * 3 }} className="object-contain" />
    </span>
  );
}
