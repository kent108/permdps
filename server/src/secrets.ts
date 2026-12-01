import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt) as (pwd: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;
const PARAMS = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

/** Empreinte scrypt salée, au format scrypt$sel$empreinte (base64). */
export async function hacherMotDePasse(motDePasse: string): Promise<string> {
  const sel = randomBytes(16);
  const h = await scryptAsync(motDePasse, sel, 64, PARAMS);
  return `scrypt$${sel.toString('base64')}$${h.toString('base64')}`;
}

export async function verifierMotDePasse(motDePasse: string, stocke: string): Promise<boolean> {
  const [algo, sel, empreinte] = stocke.split('$');
  if (algo !== 'scrypt' || !sel || !empreinte) return false;
  const attendu = Buffer.from(empreinte, 'base64');
  const h = await scryptAsync(motDePasse, Buffer.from(sel, 'base64'), attendu.length, PARAMS);
  return timingSafeEqual(h, attendu);
}

/** Mot de passe provisoire de 14 caractères respectant les règles (sans caractères ambigus). */
export function motDePasseProvisoire(): string {
  const groupes = ['abcdefghijkmnpqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '#%+=?!@'];
  const tous = groupes.join('');
  const car = [...groupes.map((g) => g[randomInt(g.length)]!), ...Array.from({ length: 10 }, () => tous[randomInt(tous.length)]!)];
  for (let i = car.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [car[i], car[j]] = [car[j]!, car[i]!];
  }
  return car.join('');
}

export function nouveauJeton(): string {
  return randomBytes(32).toString('base64url');
}

export function empreinteJeton(jeton: string): string {
  return createHash('sha256').update(jeton).digest('hex');
}
