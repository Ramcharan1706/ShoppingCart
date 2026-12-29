// All production state uses the same Neon PostgreSQL database as commerce.
import { neon } from "@neondatabase/serverless";
export type QueryResult = { rows: Record<string, unknown>[]; rowCount: number };
type Statement = { sql: string; params: unknown[]; bind(...params: unknown[]): Statement; run(): Promise<{meta:{changes:number}}>; first<T = Record<string,unknown>>(): Promise<T | null>; all<T = Record<string,unknown>>(): Promise<{results:T[]}> };
type Execute = (sql: string, params: unknown[]) => Promise<QueryResult>;
type Batch = (statements: {sql:string;params:unknown[]}[]) => Promise<QueryResult[]>;
export type ShopDatabase = { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<{meta:{changes:number}}[]> };
export function createDatabase(execute: Execute, executeBatch: Batch): ShopDatabase {
  const statement = (sql: string, params: unknown[] = []): Statement => ({
    sql, params,
    bind(...args) { return statement(sql, args); },
    async run() { const result = await execute(sql, params); return { meta: { changes: result.rowCount } }; },
    async first<T>() { const result = await execute(sql, params); return (result.rows[0] as T | undefined) ?? null; },
    async all<T>() { const result = await execute(sql, params); return { results: result.rows as T[] }; },
  });
  return {
    prepare: statement,
    async batch(statements) { return (await executeBatch(statements)).map(r => ({ meta: { changes:r.rowCount } })); },
  };
}
export function neonDatabase(url: string): ShopDatabase {
  const sql = neon(url, { fullResults: true });
  return createDatabase(
    async (query, params) => await sql.query(query, params),
    async statements => await sql.transaction(statements.map(s => sql.query(s.sql,s.params))),
  );
}
