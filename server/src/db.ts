import { sql, type Generated, type Kysely } from 'kysely';
import { Migrator, type Migration } from 'kysely/migration';
import { idAuto } from './connexion';

export { ouvrirBase } from './connexion';

export interface TableAgents {
  id: Generated<number>;
  /** Identifiant de connexion, en minuscules, distinct des initiales. */
  identifiant: string;
  initiales: string;
  ville: string;
  couleur: string;
  role: string;
  mot_de_passe: string;
  doit_changer_mot_de_passe: number;
  echecs_connexion: number;
  /** Date ISO jusqu'à laquelle la connexion est bloquée. */
  bloque_jusqua: string | null;
  actif: number;
  cree_le: string;
  /** Prend des astreintes (ajoutée ensuite : 1 pour les agents, 0 pour les admins). */
  rotation: Generated<number>;
}

export interface TableSessions {
  /** Empreinte SHA-256 du jeton : le jeton lui-même n'est jamais stocké. */
  empreinte: string;
  agent_id: number;
  /** Fin si aucune activité : repoussée à chaque requête, sans dépasser la durée maximale. */
  expire_le: string;
  /** Ouverture de la session (connexion) : elle prend fin au plus tard 12 heures après. */
  ouverte_le: string;
}

export interface TableAptitudes {
  id: Generated<number>;
  agent_id: number;
  niveau: string;
  debut: string;
  fin: string | null;
}

export interface TableIndisponibilites {
  id: Generated<number>;
  agent_id: number;
  debut: string;
  fin: string | null;
  /** 'indispo' ou 'conges' (ajoutée ensuite : 'indispo' par défaut). */
  type: Generated<string>;
  /**
   * 'acceptee' : compte pour les règles ; 'demandee' : congés au-delà du quota de la ville,
   * en attente de l'admin ; 'refusee'. Ajoutée ensuite : 'acceptee' par défaut.
   */
  statut: Generated<string>;
  /** Date de saisie (vide pour les absences saisies avant cette colonne). */
  cree_le: Generated<string>;
}

/** Nombre maximum d'agents d'une ville en congés le même jour (pas de ligne : sans limite). */
export interface TableQuotas {
  ville: string;
  conges: number;
}

/** Pas d'astreinte (génération seulement) sur les blocs des semaines paires ou impaires. */
export interface TableAlternances {
  id: Generated<number>;
  agent_id: number;
  parite: string;
  blocs: string;
  debut: string;
  fin: string | null;
}

/** Compteurs de départ repris du tableur, arrêtés à la date `au`. */
export interface TableReprises {
  agent_id: number;
  nuits: number;
  nuits_weekend: number;
  /** Ajoutée ensuite : 0 pour une reprise saisie avant. */
  jours: Generated<number>;
  renforts: number;
  au: string;
}

export interface TablePeriodes {
  id: Generated<number>;
  /** Un lundi. */
  debut: string;
  /** Un dimanche, inclus. */
  fin: string;
  /** « brouillon » : visible de l'admin seul ; « publiee » : visible de tous. */
  statut: string;
  cree_le: string;
  publie_le: string | null;
}

export interface TableBlocs {
  id: Generated<number>;
  periode_id: number;
  type: string;
  debut: string;
  /** null : à pourvoir. */
  titulaire_id: number | null;
  renfort_id: number | null;
  nuit_id: number | null;
  /** Renfort à Valence jour par jour : identifiants séparés par des virgules (vide : à pourvoir). null : `renfort_id` pour tous les jours. */
  renforts_jours: string | null;
  /** 1 : la nuit de chaque jour ouvré est assurée par le renfort du jour (titulaire apte de jour seulement). */
  nuits_renfort: Generated<number>;
}

export interface TableAffectations {
  id: Generated<number>;
  bloc_id: number;
  /** Clé du créneau (voir cleCreneau) : une seule affectation par créneau. */
  cle: string;
  date: string;
  moment: string;
  role: string;
  /** null : à pourvoir. */
  agent_id: number | null;
}

export interface TableEchanges {
  id: Generated<number>;
  /** « jour », « nuit » ou « bloc ». */
  type: string;
  bloc_id: number;
  date: string | null;
  de_id: number;
  vers_id: number;
  /** attente_agent → attente_admin → valide ; ou refuse_agent, refuse_admin, annule. */
  statut: string;
  /** Clés des créneaux cédés, en JSON : exactement ce qui a été proposé. */
  cles: string;
  cree_le: string;
  maj_le: string;
}

/** Journal des actions (voir journal.ts). */
export interface TableJournal {
  id: Generated<number>;
  /** Date ISO de l'action. */
  date: string;
  /** Auteur ; null si inconnu (ex. identifiant inconnu à la connexion). */
  agent_id: number | null;
  action: string;
  /** Code de réponse : moins de 400 = réussi. */
  statut: number;
  /** Objet visé, ex. « agent:12 ». */
  cible: string | null;
  detail: string | null;
  ip: string;
}

export interface Schema {
  journal: TableJournal;
  quotas: TableQuotas;
  reprises: TableReprises;
  alternances: TableAlternances;
  affectations: TableAffectations;
  echanges: TableEchanges;
  periodes: TablePeriodes;
  blocs: TableBlocs;
  agents: TableAgents;
  sessions: TableSessions;
  aptitudes: TableAptitudes;
  indisponibilites: TableIndisponibilites;
}

const migrations: Record<string, Migration> = {
  '2026-11-05-comptes': {
    async up(db) {
      await db.schema.createTable('agents')
        .addColumn('id', 'integer', idAuto)
        .addColumn('identifiant', 'varchar(64)', (c) => c.notNull().unique())
        .addColumn('initiales', 'varchar(8)', (c) => c.notNull())
        .addColumn('ville', 'varchar(32)', (c) => c.notNull())
        .addColumn('couleur', 'varchar(9)', (c) => c.notNull())
        .addColumn('role', 'varchar(16)', (c) => c.notNull())
        .addColumn('mot_de_passe', 'varchar(255)', (c) => c.notNull())
        .addColumn('doit_changer_mot_de_passe', 'integer', (c) => c.notNull().defaultTo(1))
        .addColumn('echecs_connexion', 'integer', (c) => c.notNull().defaultTo(0))
        .addColumn('bloque_jusqua', 'varchar(32)')
        .addColumn('actif', 'integer', (c) => c.notNull().defaultTo(1))
        .addColumn('cree_le', 'varchar(32)', (c) => c.notNull())
        .execute();
      await db.schema.createTable('sessions')
        .addColumn('empreinte', 'varchar(64)', (c) => c.primaryKey())
        .addColumn('agent_id', 'integer', (c) => c.notNull().references('agents.id').onDelete('cascade'))
        .addColumn('expire_le', 'varchar(32)', (c) => c.notNull())
        .execute();
      await db.schema.createTable('aptitudes')
        .addColumn('id', 'integer', idAuto)
        .addColumn('agent_id', 'integer', (c) => c.notNull().references('agents.id').onDelete('cascade'))
        .addColumn('niveau', 'varchar(16)', (c) => c.notNull())
        .addColumn('debut', 'varchar(10)', (c) => c.notNull())
        .addColumn('fin', 'varchar(10)')
        .execute();
      await db.schema.createTable('indisponibilites')
        .addColumn('id', 'integer', idAuto)
        .addColumn('agent_id', 'integer', (c) => c.notNull().references('agents.id').onDelete('cascade'))
        .addColumn('debut', 'varchar(10)', (c) => c.notNull())
        .addColumn('fin', 'varchar(10)')
        .execute();
    },
  },
  '2026-11-06-planning': {
    async up(db) {
      await db.schema.createTable('periodes')
        .addColumn('id', 'integer', idAuto)
        .addColumn('debut', 'varchar(10)', (c) => c.notNull())
        .addColumn('fin', 'varchar(10)', (c) => c.notNull())
        .addColumn('statut', 'varchar(16)', (c) => c.notNull())
        .addColumn('cree_le', 'varchar(32)', (c) => c.notNull())
        .addColumn('publie_le', 'varchar(32)')
        .execute();
      await db.schema.createTable('blocs')
        .addColumn('id', 'integer', idAuto)
        .addColumn('periode_id', 'integer', (c) => c.notNull().references('periodes.id').onDelete('cascade'))
        .addColumn('type', 'varchar(8)', (c) => c.notNull())
        .addColumn('debut', 'varchar(10)', (c) => c.notNull())
        .addColumn('titulaire_id', 'integer', (c) => c.references('agents.id'))
        .addColumn('renfort_id', 'integer', (c) => c.references('agents.id'))
        .addColumn('nuit_id', 'integer', (c) => c.references('agents.id'))
        .execute();
      await db.schema.createIndex('blocs_debut').on('blocs').columns(['debut', 'type']).unique().execute();
    },
  },
  '2026-11-08-echanges': {
    async up(db) {
      await db.schema.createTable('affectations')
        .addColumn('id', 'integer', idAuto)
        .addColumn('bloc_id', 'integer', (c) => c.notNull().references('blocs.id').onDelete('cascade'))
        .addColumn('cle', 'varchar(64)', (c) => c.notNull().unique())
        .addColumn('date', 'varchar(10)', (c) => c.notNull())
        .addColumn('moment', 'varchar(8)', (c) => c.notNull())
        .addColumn('role', 'varchar(16)', (c) => c.notNull())
        .addColumn('agent_id', 'integer', (c) => c.references('agents.id'))
        .execute();
      await db.schema.createTable('echanges')
        .addColumn('id', 'integer', idAuto)
        .addColumn('type', 'varchar(8)', (c) => c.notNull())
        .addColumn('bloc_id', 'integer', (c) => c.notNull().references('blocs.id').onDelete('cascade'))
        .addColumn('date', 'varchar(10)')
        .addColumn('de_id', 'integer', (c) => c.notNull().references('agents.id'))
        .addColumn('vers_id', 'integer', (c) => c.notNull().references('agents.id'))
        .addColumn('statut', 'varchar(16)', (c) => c.notNull())
        .addColumn('cles', 'varchar(2000)', (c) => c.notNull())
        .addColumn('cree_le', 'varchar(32)', (c) => c.notNull())
        .addColumn('maj_le', 'varchar(32)', (c) => c.notNull())
        .execute();
      await db.schema.createIndex('echanges_statut').on('echanges').column('statut').execute();
    },
  },
  '2026-11-09-alternances': {
    async up(db) {
      await db.schema.createTable('alternances')
        .addColumn('id', 'integer', idAuto)
        .addColumn('agent_id', 'integer', (c) => c.notNull().references('agents.id').onDelete('cascade'))
        .addColumn('parite', 'varchar(8)', (c) => c.notNull())
        .addColumn('blocs', 'varchar(8)', (c) => c.notNull())
        .addColumn('debut', 'varchar(10)', (c) => c.notNull())
        .addColumn('fin', 'varchar(10)')
        .execute();
    },
  },
  '2026-11-10-reprises': {
    async up(db) {
      await db.schema.createTable('reprises')
        .addColumn('agent_id', 'integer', (c) => c.primaryKey().references('agents.id').onDelete('cascade'))
        .addColumn('nuits', 'integer', (c) => c.notNull())
        .addColumn('nuits_weekend', 'integer', (c) => c.notNull())
        .addColumn('renforts', 'integer', (c) => c.notNull())
        .addColumn('au', 'varchar(10)', (c) => c.notNull())
        .execute();
    },
  },
  '2026-11-11-reprises-jours': {
    async up(db) {
      await db.schema.alterTable('reprises').addColumn('jours', 'integer', (c) => c.notNull().defaultTo(0)).execute();
    },
  },
  '2026-11-12-conges': {
    async up(db) {
      await db.schema.alterTable('indisponibilites').addColumn('type', 'varchar(8)', (c) => c.notNull().defaultTo('indispo')).execute();
    },
  },
  '2026-11-14-rotation': {
    async up(db) {
      await db.schema.alterTable('agents').addColumn('rotation', 'integer', (c) => c.notNull().defaultTo(1)).execute();
      await db.updateTable('agents' as never).set({ rotation: 0 } as never).where('role' as never, '=', 'admin' as never).execute();
    },
  },
  '2026-11-15-renforts-jours': {
    async up(db) {
      await db.schema.alterTable('blocs').addColumn('renforts_jours', 'varchar(64)').execute();
    },
  },
  '2026-11-16-nuits-renfort': {
    async up(db) {
      await db.schema.alterTable('blocs').addColumn('nuits_renfort', 'integer', (c) => c.notNull().defaultTo(0)).execute();
    },
  },
  '2026-11-13-absences-agents': {
    async up(db) {
      await db.schema.alterTable('indisponibilites').addColumn('statut', 'varchar(12)', (c) => c.notNull().defaultTo('acceptee')).execute();
      await db.schema.alterTable('indisponibilites').addColumn('cree_le', 'varchar(32)', (c) => c.notNull().defaultTo('')).execute();
      await db.schema.createTable('quotas')
        .addColumn('ville', 'varchar(32)', (c) => c.primaryKey())
        .addColumn('conges', 'integer', (c) => c.notNull())
        .execute();
    },
  },
  '2026-11-30-sessions-ouverture': {
    async up(db) {
      await db.schema.alterTable('sessions').addColumn('ouverte_le', 'varchar(32)', (c) => c.notNull().defaultTo('')).execute();
      // Sessions déjà ouvertes : leur durée maximale part de maintenant.
      await db.updateTable('sessions' as never).set({ ouverte_le: new Date().toISOString() } as never).execute();
    },
  },
  '2026-11-24-journal': {
    async up(db) {
      await db.schema.createTable('journal')
        .addColumn('id', 'integer', idAuto)
        .addColumn('date', 'varchar(32)', (c) => c.notNull())
        .addColumn('agent_id', 'integer')
        .addColumn('action', 'varchar(80)', (c) => c.notNull())
        .addColumn('statut', 'integer', (c) => c.notNull())
        .addColumn('cible', 'varchar(64)')
        .addColumn('detail', 'varchar(255)')
        .addColumn('ip', 'varchar(64)', (c) => c.notNull())
        .execute();
      await db.schema.createIndex('journal_date').on('journal').column('date').execute();
    },
  },
};

export async function migrer(db: Kysely<Schema>): Promise<void> {
  const migrator = new Migrator({ db, provider: { getMigrations: async () => migrations } });
  const { error } = await migrator.migrateToLatest();
  if (error) throw error;
}

export { sql };
