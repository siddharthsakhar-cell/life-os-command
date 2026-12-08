import fs from 'node:fs';
import path from 'node:path';
import { dbPath } from '../config';

export type SQLiteParam = string | number | bigint | Uint8Array | null;

export interface RunResult {
  changes: number | bigint;
  lastInsertRowid: number | bigint;
}

export interface StatementWrapper {
  run(...params: unknown[]): RunResult;
  get<T = Record<string, unknown>>(...params: unknown[]): T | undefined;
  all<T = Record<string, unknown>>(...params: unknown[]): T[];
}

interface NativeStatement {
  run(...params: SQLiteParam[]): RunResult;
  get(...params: SQLiteParam[]): unknown;
  all(...params: SQLiteParam[]): unknown[];
}

interface NativeDatabaseSync {
  exec(sql: string): void;
  prepare(sql: string): NativeStatement;
  close(): void;
}

interface NodeSqliteModule {
  DatabaseSync: new (path: string) => NativeDatabaseSync;
}

function normalizeParam(val: unknown): SQLiteParam {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (
    typeof val === 'string' ||
    typeof val === 'number' ||
    typeof val === 'bigint' ||
    val instanceof Uint8Array
  ) {
    return val;
  }
  return JSON.stringify(val);
}

function normalizeParams(params: unknown[]): SQLiteParam[] {
  return params.map(normalizeParam);
}

export class SqliteAdapter {
  private readonly nativeDb: NativeDatabaseSync;

  constructor(filePath: string) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const nodeSqlite = require('node:sqlite') as NodeSqliteModule;
    this.nativeDb = new nodeSqlite.DatabaseSync(filePath);
    this.pragma('journal_mode = WAL');
    this.pragma('foreign_keys = ON');
  }

  exec(sql: string): void {
    this.nativeDb.exec(sql);
  }

  pragma(statement: string): void {
    this.nativeDb.exec(`PRAGMA ${statement};`);
  }

  prepare(sql: string): StatementWrapper {
    const stmt = this.nativeDb.prepare(sql);
    return {
      run: (...params: unknown[]) => stmt.run(...normalizeParams(params)),
      get: <T = Record<string, unknown>>(...params: unknown[]) =>
        stmt.get(...normalizeParams(params)) as T | undefined,
      all: <T = Record<string, unknown>>(...params: unknown[]) =>
        stmt.all(...normalizeParams(params)) as T[],
    };
  }

  transaction<T>(fn: () => T): T {
    this.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        this.exec('ROLLBACK;');
      } catch {
        // Ignore rollback error if transaction wasn't active
      }
      throw err;
    }
  }

  close(): void {
    this.nativeDb.close();
  }
}

export const db = new SqliteAdapter(dbPath);
