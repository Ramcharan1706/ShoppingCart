// Development/test only: never imported by the deployed Worker.
import { PGlite } from "@electric-sql/pglite";
import { createDatabase } from "./db";
import { stateMigration, demoMigration } from "./state-schema.mjs";
import { migration } from "./schema.mjs";
export function localDatabase(path?:string) {
  const pg=new PGlite(path);
  const ready=(async()=>{for(const q of [...stateMigration,...demoMigration,...migration])await pg.exec(q);})();
  const db=createDatabase(
    async (sql,params)=>{await ready;const result=await pg.query<Record<string,unknown>>(sql,params);return {rows:result.rows,rowCount:result.affectedRows??result.rows.length};},
    async statements=>{await ready;return pg.transaction(async tx=>{const all=[];for(const {sql,params} of statements){const result=await tx.query<Record<string,unknown>>(sql,params);all.push({rows:result.rows,rowCount:result.affectedRows??result.rows.length});}return all;});}
  );
  return {db,pg,ready};
}
