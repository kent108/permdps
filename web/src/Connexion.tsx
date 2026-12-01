import { useState, type FormEvent } from 'react';
import { api, ErreurApi, type Moi } from './api';
import { BoutonPrincipal, Champ, ChampMotDePasse, MessageErreur, PageAcces } from './ui';

export function Connexion({ onConnecte, expiree = false }: { onConnecte: (moi: Moi) => void; expiree?: boolean }) {
  const [identifiant, setIdentifiant] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setErreur('');
    setEnvoi(true);
    try {
      onConnecte(await api.connexion(identifiant.trim(), motDePasse));
    } catch (err) {
      setErreur(err instanceof ErreurApi ? err.message : 'Connexion impossible. Vérifiez votre réseau.');
      setMotDePasse('');
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <PageAcces titre="Connexion">
      <form onSubmit={envoyer} className="flex flex-col gap-5" noValidate>
        {erreur && <MessageErreur>{erreur}</MessageErreur>}
        {!erreur && expiree && (
          <p role="status" className="rounded-lg bg-[#e2e6f4] px-3 py-2.5 text-sm font-semibold text-nuit">
            Votre session a pris fin (3 heures sans activité, ou 12 heures après la connexion). Reconnectez-vous.
          </p>
        )}
        <Champ label="Identifiant" autoComplete="username" autoCapitalize="none" spellCheck={false}
          value={identifiant} onChange={(e) => setIdentifiant(e.target.value)} required />
        <ChampMotDePasse label="Mot de passe" autoComplete="current-password"
          value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} required />
        <BoutonPrincipal type="submit" disabled={envoi || !identifiant || !motDePasse}>
          {envoi ? 'Connexion…' : 'Se connecter'}
        </BoutonPrincipal>
      </form>
      <p className="text-sm text-attenue">
        Mot de passe oublié ? L’administrateur du service le réinitialise et vous remet un mot de passe provisoire.
      </p>
    </PageAcces>
  );
}
