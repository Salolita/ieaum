import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import eraeSession from '../api/erae-session.ts';
import { canOpenDashboard } from '../admin-permissions.ts';
import { digest } from '../server/portal-store.ts';

const secret = randomBytes(32).toString('base64url');
const verifier = randomBytes(32).toString('base64url');
const challenge = digest(verifier);
const ownerId = '00000000-0000-4000-8000-000000000001';
const adminId = '00000000-0000-4000-8000-000000000002';
const publicId = '00000000-0000-4000-8000-000000000003';
const ownerCookie = randomBytes(24).toString('base64url');
const adminCookie = randomBytes(24).toString('base64url');
const publicCookie = randomBytes(24).toString('base64url');
const site = 'https://ieaum.test';
const db = new PGlite();
const query = async (sql:string,params:unknown[]=[]) => (await db.query(sql,params)).rows;
Object.assign(process.env,{PORTAL_ENABLED:'true',CONTROL_CENTER_ORIGIN:site,BRAND_HUB_ENABLED:'true',BRAND_HUB_SHARED_SECRET:secret,
  BRAND_HUB_ORIGIN:'https://brand.ieaum.test',VERCEL_ENV:'preview',CONTROL_CENTER_PREVIEW_OWNER:'100:fixtureowner',
  CONTROL_CENTER_PREVIEW_DATABASE:'https://test.example',SUPABASE_URL:'https://test.example',SUPABASE_SECRET_KEY:'fixture'});

try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table public.portal_sessions (token_hash text primary key, profile_id uuid not null, expires_at timestamptz not null);
    create table public.portal_profiles (id uuid primary key, role text, first_name text, last_name text, telegram_id text, active boolean);
    create table public.portal_admin_grants (channel text, subject text, permissions text[]);`);
  await db.exec(await readFile(new URL('../supabase/migrations/202612120003_brand_hub_handoff.sql',import.meta.url),'utf8'));
  await query("insert into public.portal_profiles values($1,'student','مدیر','آزمایشی','100',true),($2,'student','ادمین','آزمایشی',null,true),($3,'student','کاربر','عادی',null,true)",[ownerId,adminId,publicId]);
  await query("insert into public.portal_sessions values($1,$2,now()+interval '1 day'),($3,$4,now()+interval '1 day'),($5,$6,now()+interval '1 day')",[
    digest(ownerCookie),ownerId,digest(adminCookie),adminId,digest(publicCookie),publicId]);
  await query("insert into public.portal_admin_grants values('site',$1,array['brand.gallery'])", [adminId]);

  globalThis.fetch = async (input,init) => {
    const url = new URL(String(input));
    assert.equal(url.origin,'https://test.example');
    const condition = (name:string)=>url.searchParams.get(name)?.slice(3);
    const body = JSON.parse(String(init?.body??'null'));
    const method = init?.method??'GET';
    const endpoint = url.pathname.split('/').at(-1);
    if (endpoint==='portal_rate_limit') return Response.json(true);
    if (endpoint==='portal_profiles') return Response.json(await query('select * from public.portal_profiles where id=$1',[condition('id')]));
    if (endpoint==='portal_admin_grants') return Response.json(await query('select * from public.portal_admin_grants where channel=$1 and subject=$2',[condition('channel'),condition('subject')]));
    if (endpoint==='portal_sessions') return Response.json(await query('select profile_id from public.portal_sessions where token_hash=$1 and expires_at>now()',[condition('token_hash')]));
    assert.equal(endpoint,'portal_brand_hub_handoffs');
    if (method==='POST') return Response.json(await query('insert into public.portal_brand_hub_handoffs(code_hash,challenge,portal_session_hash,expires_at) values($1,$2,$3,$4) returning code_hash',[
      body.code_hash,body.challenge,body.portal_session_hash,body.expires_at]));
    if (method==='PATCH') return Response.json(await query('update public.portal_brand_hub_handoffs set session_hash=$1,expires_at=$2 where code_hash=$3 and challenge=$4 and session_hash is null and expires_at>now() returning portal_session_hash',[
      body.session_hash,body.expires_at,condition('code_hash'),condition('challenge')]));
    if (method==='GET') return Response.json(await query('select portal_session_hash from public.portal_brand_hub_handoffs where session_hash=$1 and expires_at>now()',[condition('session_hash')]));
    assert.equal(method,'DELETE');
    if (url.searchParams.has('session_hash')) return Response.json(await query('delete from public.portal_brand_hub_handoffs where session_hash=$1',[condition('session_hash')]));
    return Response.json(await query('delete from public.portal_brand_hub_handoffs where expires_at<=now()'));
  };
  const send = (mode:string,body:object,headers:Record<string,string>) =>
    eraeSession.fetch(new Request(site+'/api/account?brandHub='+mode,{method:'POST',
      headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)}));
  const browser = (cookie?:string,origin=site) => ({origin,...(cookie?{cookie:'__Host-ieaum='+cookie}:{})});
  const issue = (cookie?:string) => send('issue',{challenge},browser(cookie));
  const bridge = (action:string,token:string,extra={},authorization='Bearer '+secret) => send('server',{action,token,...extra},{authorization});
  assert.equal((await issue()).status,401);
  assert.equal((await issue(publicCookie)).status,403);
  assert.equal((await send('issue',{challenge},browser(adminCookie,'https://wrong.test'))).status,403);
  assert.equal(canOpenDashboard(['brand.gallery']),false);
  const access = await eraeSession.fetch(new Request(site+'/api/account?controlCenter=1',{headers:browser(adminCookie)}));
  assert.deepEqual(await access.json(),{authorized:true,owner:false,permissions:['brand.gallery'],brandHub:'https://brand.ieaum.test/sso/start'});
  const {code} = await (await issue(adminCookie)).json();
  assert.equal((await bridge('redeem',code,{verifier},'Bearer foreign')).status,403);
  assert.equal((await bridge('redeem',code,{verifier:randomBytes(32).toString('base64url')})).status,401);
  const redeemed=await Promise.all([bridge('redeem',code,{verifier}),bridge('redeem',code,{verifier})]);
  assert.deepEqual(redeemed.map(response=>response.status).sort(),[200,401]);
  const {session}=await redeemed.find(response=>response.ok)!.json();
  assert.deepEqual(await (await bridge('session',session)).json(),{name:'ادمین آزمایشی',role:'admin',sections:['gallery']});
  await query("update public.portal_admin_grants set permissions=array['brand.palette'] where subject=$1",[adminId]);
  assert.deepEqual((await (await bridge('session',session)).json()).sections,['palette']);
  await query("delete from public.portal_admin_grants where subject=$1",[adminId]);
  assert.equal((await bridge('session',session)).status,401);
  const issuedOwner=await issue(ownerCookie);
  const owner=await (await bridge('redeem',(await issuedOwner.json()).code,{verifier})).json();
  assert.equal((await (await bridge('session',owner.session)).json()).sections.length,8);
  await query('delete from public.portal_sessions where token_hash=$1',[digest(ownerCookie)]);
  assert.equal((await bridge('session',owner.session)).status,401);
  assert.equal((await query("select has_table_privilege('authenticated','public.portal_brand_hub_handoffs','select') as exposed"))[0].exposed,false);
  console.log('Verified Brand Hub owner and delegated rights, same-origin issuance, bound single use, revocation, and portal logout.');
} finally { await db.close(); }
