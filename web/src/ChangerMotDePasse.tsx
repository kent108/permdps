import { useState, type FormEvent } from 'react';
import { LONGUEUR_MIN_MOT_DE_PASSE, problemesMotDePasse } from '@permdps/shared';
import { api, ErreurApi, type Moi } from './api';
import { BoutonPrincipal, ChampMotDePasse, MessageErreur, PageAcces } from './ui';

export function ChangerMotDePasse({ moi, onChange, onDeconnexion, onAnnuler }: {
  moi: Moi; onChange: () => void; onDeconnexion: () => void;
  /** Absent quand le changement est imposé (mot de passe provisoire). */
  onAnnuler?: () => void;
}) {
  const [ancien, setAncien] = useState('');
  const [nouveau, setNouveau] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [erreur, setErreur] = useState<{ message: string; problemes: string[] } | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const criteres = [
    { label: `Au moins ${LONGUEUR_MIN_MOT_DE_PASSE} caractères`, ok: nouveau.length >= LONGUEUR_MIN_MOT_DE_PASSE },
    { label: 'Une minuscule', ok: /[a-z]/.test(nouveau) },
    { label: 'Une majuscule', ok: /[A-Z]/.test(nouveau) },
    { label: 'Un chiffre', ok: /[0-9]/.test(nouveau) },
    { label: 'Un caractère spécial (# ! @ % …)', ok: /[^A-Za-z0-9]/.test(nouveau) },
  ];
  const conforme = problemesMotDePasse(nouveau, moi.identifiant).length === 0;
  const identiques = nouveau === confirmation;

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setEnvoi(true);
    try {
      await api.changerMotDePasse(ancien, nouveau);
      onChange();
    } catch (err) {
      setErreur(err instanceof ErreurApi
        ? { message: err.message, problemes: err.problemes }
        : { message: 'Enregistrement impossible. Vérifiez votre réseau.', problemes: [] });
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <PageAcces titre="Choisissez votre mot de passe">
      <p className="-mt-2 text-sm text-attenue">
        {moi.doitChangerMotDePasse
          ? 'Vous utilisez un mot de passe provisoire. Remplacez-le par un mot de passe que vous seul connaissez.'
          : 'Remplacez votre mot de passe actuel.'}
      </p>
      <form onSubmit={envoyer} className="flex flex-col gap-5" noValidate>
        {erreur && (
          <MessageErreur>
            {erreur.message}
            {erreur.problemes.length > 0 && (
              <ul className="mt-1 list-disc pl-5 font-normal">{erreur.problemes.map((p) => <li key={p}>{p}</li>)}</ul>
            )}
          </MessageErreur>
        )}
        <ChampMotDePasse label={moi.doitChangerMotDePasse ? 'Mot de passe provisoire' : 'Mot de passe actuel'}
          autoComplete="current-password" value={ancien} onChange={(e) => setAncien(e.target.value)} />
        <ChampMotDePasse label="Nouveau mot de passe" autoComplete="new-password"
          value={nouveau} onChange={(e) => setNouveau(e.target.value)} aria-describedby="regles-mdp"
          aide={(
            <ul id="regles-mdp" className="mt-1 flex flex-col gap-1 text-sm">
              {criteres.map((c) => (
                <li key={c.label} className={`flex items-center gap-2 ${c.ok ? 'text-ok' : 'text-attenue'}`}>
                  <span aria-hidden="true" className={`inline-flex size-4 items-center justify-center rounded-full text-[10px] font-bold ${c.ok ? 'bg-ok text-white' : 'border border-[#7d878e]'}`}>
                    {c.ok ? '✓' : ''}
                  </span>
                  {c.label}<span className="sr-only">{c.ok ? ' : respecté' : ' : manquant'}</span>
                </li>
              ))}
            </ul>
          )} />
        <ChampMotDePasse label="Confirmez le nouveau mot de passe" autoComplete="new-password"
          value={confirmation} onChange={(e) => setConfirmation(e.target.value)}
          aide={confirmation && !identiques
            ? <p className="text-sm font-semibold text-action-texte">Les deux mots de passe sont différents.</p>
            : undefined} />
        <BoutonPrincipal type="submit" disabled={envoi || !ancien || !conforme || !identiques}>
          {envoi ? 'Enregistrement…' : 'Enregistrer le mot de passe'}
        </BoutonPrincipal>
      </form>
      {onAnnuler ? (
        <button type="button" onClick={onAnnuler} className="self-start text-sm font-semibold text-nuit underline">
          Annuler, garder mon mot de passe
        </button>
      ) : (
        <button type="button" onClick={onDeconnexion} className="self-start text-sm font-semibold text-nuit underline">
          Se déconnecter
        </button>
      )}
    </PageAcces>
  );
}
