import { mkdirSync } from 'node:fs';
import pg from 'pg';
import {
  Kysely, PGliteDialect, PostgresDialect,
  type ColumnDefinitionBuilder, type InsertQueryBuilder, type InsertResult,
} from 'kysely';
import type { Schema } from './db';

/**
 * Tout ce qui dépend du moteur de base de données est ici : PostgreSQL.
 * - Production : `DATABASE_URL` en postgres:// (ou postgresql://).
 * - Développement, sans `DATABASE_URL` : PostgreSQL embarqué (PGlite) dans data/pglite.
 * - Tests : PGlite en mémoire (`:memory:`).
 * PGlite est une dépendance de développement : il n'est pas installé en production.
 */
export const BASE_PAR_DEFAUT = 'data/pglite';

/** Base de production (serveur PostgreSQL plutôt que base embarquée). */
export function baseServeur(url = process.env.DATABASE_URL ?? ''): boolean {
  return /^postgres(ql)?:\/\//.test(url);
}

export async function ouvrirBase(url = process.env.DATABASE_URL || BASE_PAR_DEFAUT): Promise<Kysely<Schema>> {
  if (baseServeur(url)) {
    return new Kysely<Schema>({ dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: url, max: 5 }) }) });
  }
  let PGlite;
  try {
    ({ PGlite } = await import('@electric-sql/pglite'));
  } catch {
    throw new Error('DATABASE_URL doit désigner une base PostgreSQL (postgres://utilisateur:motdepasse@hote:5432/base).');
  }
  if (url !== ':memory:') mkdirSync(url, { recursive: true });
  const pglite = new PGlite(url === ':memory:' ? undefined : url);
  return new Kysely<Schema>({ dialect: new PGliteDialect({ pglite }) });
}

/** Colonne `id` entière numérotée automatiquement (migrations). */
export const idAuto = (c: ColumnDefinitionBuilder) => c.primaryKey().generatedByDefaultAsIdentity();

/** Insère une ligne et renvoie son `id`. */
export async function insererId<T extends keyof Schema>(requete: InsertQueryBuilder<Schema, T, InsertResult>): Promise<number> {
  // Toutes les tables insérées ainsi ont une colonne `id`.
  const res: unknown = await requete.returning('id' as never).executeTakeFirstOrThrow();
  return Number((res as { id: number }).id);
}
