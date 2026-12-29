// Executed in one transaction. Database constraints are the final guard against
// overselling, stale checkout totals, duplicate callbacks and double restocks.
export const migration = [
  `CREATE TABLE IF NOT EXISTS amara_products (
 id text PRIMARY KEY, data jsonb NOT NULL, revision integer NOT NULL DEFAULT 1,
 created timestamptz NOT NULL DEFAULT now()
)`,
  `CREATE TABLE IF NOT EXISTS amara_orders (
 id uuid PRIMARY KEY, created timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'Pending', items jsonb NOT NULL, customer jsonb NOT NULL,
 total integer NOT NULL CHECK(total>0), gateway text UNIQUE, payment text UNIQUE,
 tracking text, client text NOT NULL
)`,
  `CREATE INDEX IF NOT EXISTS amara_pending ON amara_orders(created) WHERE status='Pending'`,
  `CREATE INDEX IF NOT EXISTS amara_clients ON amara_orders(client,created)`,
  `CREATE OR REPLACE FUNCTION amara_reserve(ref uuid, lines jsonb, address jsonb, amount integer, visitor text)
 RETURNS void LANGUAGE plpgsql AS $$
 DECLARE line jsonb; n int;
 BEGIN
 PERFORM pg_advisory_xact_lock(hashtext(visitor));
 IF (SELECT count(*) FROM amara_orders WHERE client=visitor AND created>now()-interval '10 minutes')>=6
 THEN RAISE EXCEPTION 'checkout limit'; END IF;
 FOR line IN SELECT value FROM jsonb_array_elements(lines) ORDER BY value->>'id' LOOP
 n := (line->>'qty')::integer;
 UPDATE amara_products SET data=jsonb_set(data,ARRAY['stock',line->>'size'],
 to_jsonb((data->'stock'->>(line->>'size'))::int-n)),revision=revision+1
 WHERE id=line->>'id' AND (data->>'active')::boolean AND data->>'price'=line->>'price'
 AND (data->'stock'->>(line->>'size'))::int>=n AND n BETWEEN 1 AND 10;
 IF NOT FOUND THEN RAISE EXCEPTION 'stock changed'; END IF;
 END LOOP;
 INSERT INTO amara_orders(id,items,customer,total,client) VALUES(ref,lines,address,amount,visitor);
 END $$`,
  `CREATE OR REPLACE FUNCTION amara_release(target uuid DEFAULT NULL)
 RETURNS void LANGUAGE plpgsql AS $$
 DECLARE line jsonb;
 BEGIN
 FOR line IN WITH expired AS (
 UPDATE amara_orders SET status='Expired' WHERE status='Pending' AND
 ((target IS NULL AND created<now()-interval '30 minutes') OR id=target)
 RETURNING items)
 SELECT value FROM expired CROSS JOIN LATERAL jsonb_array_elements(items) ORDER BY value->>'id'
 LOOP
 UPDATE amara_products SET data=jsonb_set(data,ARRAY['stock',line->>'size'],
 to_jsonb(coalesce((data->'stock'->>(line->>'size'))::int,0)+(line->>'qty')::int)),revision=revision+1
 WHERE id=line->>'id';
 END LOOP;
 END $$`,
  `CREATE OR REPLACE FUNCTION amara_capture(gid text, pid text, paise bigint)
 RETURNS text LANGUAGE plpgsql AS $$
 DECLARE result text;
 BEGIN
 UPDATE amara_orders SET payment=pid,
 status=CASE WHEN status='Expired' THEN 'Review' ELSE 'Paid' END
 WHERE gateway=gid AND total::bigint*100=paise AND status IN ('Pending','Expired')
 RETURNING status INTO result;
 IF NOT FOUND THEN
 SELECT status INTO result FROM amara_orders WHERE gateway=gid AND payment=pid AND total::bigint*100=paise;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment mismatch'; END IF;
 END IF;
 RETURN result;
 END $$`,
];
migration.push(
  `ALTER TABLE amara_orders ADD COLUMN IF NOT EXISTS owner_id text, ADD COLUMN IF NOT EXISTS discount integer DEFAULT 0, ADD COLUMN IF NOT EXISTS code text, ADD COLUMN IF NOT EXISTS request text, ADD COLUMN IF NOT EXISTS refunded integer DEFAULT 0, ADD COLUMN IF NOT EXISTS reconciled boolean DEFAULT false`,
  `CREATE INDEX IF NOT EXISTS swathi_buyer ON amara_orders(owner_id,created)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS swathi_one_pending ON amara_orders(owner_id) WHERE status='Pending'`,
  `CREATE TABLE IF NOT EXISTS swathi_refunds (id text PRIMARY KEY,payment text NOT NULL,paise integer NOT NULL CHECK(paise>0))`,
  `CREATE OR REPLACE FUNCTION swathi_refund(rid text,pid text,amt integer)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE refunded_paise integer;
BEGIN
PERFORM 1 FROM amara_orders WHERE payment=pid FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'payment missing'; END IF;
INSERT INTO swathi_refunds VALUES(rid,pid,amt) ON CONFLICT DO NOTHING;
SELECT sum(paise) INTO refunded_paise FROM swathi_refunds WHERE payment=pid;
UPDATE amara_orders SET refunded=refunded_paise,status=CASE WHEN refunded_paise>=total*100 THEN 'Refunded' ELSE 'Partially refunded' END,request=NULL WHERE payment=pid;
END $$`,
);
