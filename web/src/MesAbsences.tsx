import { useCallback, useEffect, useState } from 'react';
import { jourSemaine } from '@permdps/shared';
import { api, ErreurApi, type MonAbsence } from './api';
import { aujourdhui } from './format';
import { MessageErreur } from './ui';

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const date = (iso: string) => `${JOURS[jourSemaine(iso) - 1]} ${Number(iso.slice(8))} ${MOIS[Number(iso.slice(5, 7)) - 1]}`;
const periode = (a: { debut: string; fin: string | null }) =>
  !a.fin || a.fin === a.debut ? `le ${date(a.debut)}` : `du ${date(a.debut)} au ${date(a.fin)}`;

const CHAMP = 'min-h-12 w-full rounded-xl border border-[#7d878e] bg-surface px-3 text-base focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-action';

/**
 * L'agent déclare ses congés et ses indisponibilités (jamais de motif). Pas sur une
 * astreinte déjà publiée (il faut un échange) ; des congés au-delà du quota de la ville
 * attendent la décision de l'administrateur.
 */
export function MesAbsences() {
  const [liste, setListe] = useState<MonAbsence[] | null>(null);
  const [saisie, setSaisie] = useState({ type: 'conges' as MonAbsence['type'], debut: '', fin: '' });
  const [erreur, setErreur] = useState('');
  const [message, setMessage] = useState<{ texte: string; attente: boolean } | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const charger = useCallback(async () => {
    try {
      setListe(await api.mesAbsences());
    } catch (e) {
      setErreur(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    }
  }, []);
  useEffect(() => { charger(); }, [charger]);

  async function ajouter() {
    setErreur('');
    setMessage(null);
    setEnvoi(true);
    try {
      const r = await api.ajouterMonAbsence({ ...saisie, fin: saisie.fin || saisie.debut });
      setMessage(r.statut === 'demandee'
        ? { attente: true, texte: `Le nombre de congés autorisé dans votre ville est atteint ${r.quotaAtteint.length > 1 ? 'certains jours' : 'ce jour-là'} : votre demande est transmise à l’administrateur.` }
        : { attente: false, texte: r.type === 'conges' ? 'Congés enregistrés.' : 'Indisponibilité enregistrée.' });
      setSaisie({ ...saisie, debut: '', fin: '' });
      await charger();
    } catch (e) {
      setErreur(e instanceof ErreurApi ? e.message : 'Enregistrement impossible.');
    } finally {
      setEnvoi(false);
    }
  }

  async function retirer(a: MonAbsence) {
    setErreur('');
    setMessage(null);
    try {
      await api.retirerMonAbsence(a.id);
      await charger();
    } catch (e) {
      setErreur(e instanceof ErreurApi ? e.message : 'Action impossible.');
    }
  }

  const jour = aujourdhui();
  const valide = !!saisie.debut && saisie.debut >= jour && (!saisie.fin || saisie.fin >= saisie.debut);

  return (
    <div className="flex flex-col gap-4 pt-1 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:items-start lg:gap-8">
      <section aria-labelledby="ajout-h" className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
        <div>
          <h1 id="ajout-h" className="text-[26px] leading-tight font-bold [font-stretch:85%]">Mes absences</h1>
          <p className="text-sm text-attenue">
            Donnez vos congés et vos indisponibilités : le planning d’astreintes en tient compte. Aucun motif n’est demandé.
          </p>
        </div>
        <fieldset className="grid grid-cols-2 gap-2">
          <legend className="sr-only">Type d’absence</legend>
          {(['conges', 'indispo'] as const).map((t) => (
            <label key={t} className={`flex min-h-12 cursor-pointer items-center justify-center rounded-xl border text-sm font-semibold
              ${saisie.type === t ? 'border-nuit bg-[#e2e6f4] text-nuit' : 'border-[#7d878e] bg-surface'}`}>
              <input type="radio" name="type-absence" className="sr-only" checked={saisie.type === t}
                aria-label={t === 'conges' ? 'Congés' : 'Indisponibilité'}
                onChange={() => setSaisie({ ...saisie, type: t })} />
              {t === 'conges' ? 'Congés' : 'Indisponibilité'}
            </label>
          ))}
        </fieldset>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Du
            <input type="date" min={jour} className={CHAMP} value={saisie.debut}
              onChange={(e) => setSaisie({ ...saisie, debut: e.target.value, fin: saisie.fin && saisie.fin < e.target.value ? e.target.value : saisie.fin })} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Au
            <input type="date" min={saisie.debut || jour} className={CHAMP} value={saisie.fin}
              onChange={(e) => setSaisie({ ...saisie, fin: e.target.value })} />
          </label>
        </div>
        <p className="-mt-1 text-xs text-attenue">
          {saisie.type === 'conges'
            ? 'Au-delà du nombre de congés autorisé dans votre ville, la demande va à l’administrateur.'
            : 'Une indisponibilité (invitation, événement…) n’apparaît pas sur le planning imprimé.'}
          {' '}Pas possible sur une de vos astreintes : proposez d’abord un échange.
        </p>
        {erreur && <MessageErreur>{erreur}</MessageErreur>}
        {message && (
          <p role="status" className={`rounded-xl px-3 py-2 text-sm font-semibold ${message.attente ? 'bg-[#e2e6f4] text-nuit' : 'bg-ok-fond text-ok'}`}>
            {message.texte}
          </p>
        )}
        <button type="button" disabled={!valide || envoi} onClick={ajouter}
          className="min-h-12 rounded-xl bg-nuit font-semibold text-white disabled:opacity-50">
          {envoi ? 'Envoi…' : saisie.type === 'conges' ? 'Ajouter mes congés' : 'Ajouter mon indisponibilité'}
        </button>
      </section>

      <section aria-labelledby="liste-h" className="flex flex-col gap-2">
        <h2 id="liste-h" className="text-base font-bold">À venir</h2>
        {!liste && <p role="status" className="text-attenue">Chargement…</p>}
        {liste && liste.length === 0 && <p className="rounded-2xl bg-surface p-4 text-attenue">Aucune absence à venir.</p>}
        {liste && liste.length > 0 && (
          <ul className="overflow-hidden rounded-2xl bg-surface">
            {liste.map((a) => {
              const commencee = a.statut === 'acceptee' && a.debut <= jour;
              return (
                <li key={a.id} className="flex items-center gap-3 border-b border-[#e8ecee] px-3 py-2.5 last:border-b-0">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{a.type === 'conges' ? 'Congés' : 'Indisponible'}</div>
                    <div className="text-[13px] text-attenue">{periode(a)}</div>
                    {a.statut === 'demandee' && <div className="text-[13px] font-semibold text-nuit">En attente de l’administrateur</div>}
                    {a.statut === 'refusee' && <div className="text-[13px] font-semibold">Refusé par l’administrateur</div>}
                  </div>
                  {!commencee && (
                    <button type="button" onClick={() => retirer(a)} aria-label={`Retirer : ${a.type === 'conges' ? 'congés' : 'indisponibilité'} ${periode(a)}`}
                      className="min-h-11 flex-none rounded-xl border border-[#7d878e] bg-surface px-3.5 text-sm font-semibold">
                      Retirer
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-attenue">Une absence déjà commencée se modifie avec l’administrateur.</p>
      </section>
    </div>
  );
}
