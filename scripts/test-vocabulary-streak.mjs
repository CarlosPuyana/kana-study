import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const {PGlite}=await import(process.argv[2]?pathToFileURL(process.argv[2]).href:'@electric-sql/pglite');
const pg=new PGlite();
const a='00000000-0000-0000-0000-000000000001', b='00000000-0000-0000-0000-000000000002';
try {
  await pg.exec(`create role authenticated; create role anon; create schema auth;
    create table auth.users(id uuid primary key,raw_user_meta_data jsonb not null default '{}');
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to authenticated,anon;`);
  // Freeze Madrid time so the same test covers the launch and later streaks on any date.
  await pg.exec("create function public.fixture_time() returns timestamptz language sql stable as $$ select current_setting('fixture.clock')::timestamptz $$; set fixture.clock='2027-01-05 12:00:00+00';");
  for (const migration of ['202609300001_local_first_accounts','202610040002_profile_leaderboard','202612310001_vocabulary_streak']){
    const sql=await readFile(new URL('../supabase/migrations/'+migration+'.sql',import.meta.url),'utf8');
    await pg.exec(migration.endsWith('vocabulary_streak')?sql.replaceAll('now()', 'public.fixture_time()'):sql);
  }
  await pg.exec(`insert into auth.users(id,raw_user_meta_data) values('${a}','{"username":"fixture_a"}'),('${b}','{"username":"fixture_b"}');
    insert into public.completed_sessions(id,user_id,module,completed_at,spain_day,payload,device_id)
    select n::text,owner::uuid,kind,public.fixture_time()-offset_days*interval '1 day',(public.fixture_time() at time zone 'Europe/Madrid')::date-offset_days,
    jsonb_build_object('exercisesCompleted',exercises),'test'
    from (values (1,'${a}',1,'vocabulary',10),(2,'${a}',1,'vocabulary',10),(3,'${a}',2,'vocabulary',10),
      (4,'${a}',4,'vocabulary',10),(5,'${a}',0,'kanji',10),(6,'${a}',0,'vocabulary',0),
      (7,'${b}',2,'vocabulary',10),(8,'${b}',-1,'vocabulary',10)) as x(n,owner,offset_days,kind,exercises);
    set role anon;`);
  await assert.rejects(pg.query('select * from public.get_leaderboard_v2()'),/permission denied/);
  await pg.exec(`reset role; set role authenticated; set request.jwt.claim.sub='${a}';`);
  const ranking=async()=> (await pg.query('select * from public.get_leaderboard_v2()')).rows;
  const rows=await ranking();
  assert.deepEqual(rows.map(r=>Number(r.vocabulary_streak)),[2,0]);
  assert.deepEqual(rows.map(({vocabulary_streak,...rest})=>rest),(await pg.query('select * from public.get_leaderboard_v1()')).rows);
  await pg.exec("reset role; update public.completed_sessions set payload='{\"exercisesCompleted\":10}' where id='6'; set role authenticated;");
  assert.deepEqual((await ranking()).map(r=>Number(r.vocabulary_streak)),[3,0]);
  await pg.exec(`reset role; set fixture.clock='2026-12-31 20:00:00+00';
    insert into public.completed_sessions(id,user_id,module,completed_at,spain_day,payload,device_id)
    values('old','${b}','vocabulary','2026-12-31T19:16:28Z','2026-12-31','{"exercisesCompleted":10}','test');
    set role authenticated;`);
  assert.deepEqual((await ranking()).map(r=>Number(r.vocabulary_streak)),[0,0]);
  await pg.exec("reset role; update public.completed_sessions set completed_at='2026-12-31T19:16:29Z' where id='old'; set role authenticated;");
  assert.deepEqual((await ranking()).map(r=>Number(r.vocabulary_streak)),[0,1]);
  console.log('Streaks, gaps, duplicate days, permissions and ranking OK');
} finally { await pg.close(); }
