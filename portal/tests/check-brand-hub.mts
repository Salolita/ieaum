import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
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
  BRAND_HUB_ORIGIN:'https://brand.ieaum.test',BRAND_HUB_CMS_ENABLED:'false',VERCEL_ENV:'preview',CONTROL_CENTER_PREVIEW_OWNER:'100:fixtureowner',
  CONTROL_CENTER_PREVIEW_DATABASE:'https://test.example',SUPABASE_URL:'https://test.example',SUPABASE_SECRET_KEY:'fixture',
  SUPABASE_PUBLIC_KEY:'fixture-public',TELEGRAM_BOT_TOKEN:'fixture-token'});
let noticesEnabled=true;
const messages:unknown[]=[];

try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create table public.portal_sessions (token_hash text primary key, profile_id uuid not null, expires_at timestamptz not null);
    create table public.portal_profiles (id uuid primary key, role text, first_name text, last_name text, telegram_id text, active boolean,username text,student_number text);
    create table public.portal_admin_grants (channel text, subject text, permissions text[], revision uuid default gen_random_uuid(), profile_id uuid, unique(channel,subject));`);
  await db.exec(await readFile(new URL('../supabase/migrations/202612120003_brand_hub_handoff.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202612120004_brand_hub_content.sql',import.meta.url),'utf8'));
  await query("insert into public.portal_profiles values($1,'student','مدیر','آزمایشی','100',true,'fixtureowner','404000001'),($2,'student','ادمین','آزمایشی','101',true,'fixtureadmin','404000002'),($3,'student','کاربر','عادی',null,true,'fixtureuser','404000003')",[ownerId,adminId,publicId]);
  await query("insert into public.portal_sessions values($1,$2,now()+interval '1 day'),($3,$4,now()+interval '1 day'),($5,$6,now()+interval '1 day')",[
    digest(ownerCookie),ownerId,digest(adminCookie),adminId,digest(publicCookie),publicId]);
  await query("insert into public.portal_admin_grants(channel,subject,permissions) values('site',$1,array['brand.gallery'])", [adminId]);

  globalThis.fetch = async (input,init) => {
    const url = new URL(String(input));
    const condition = (name:string)=>url.searchParams.get(name)?.slice(3);
    const body = JSON.parse(String(init?.body??'null'));
    const method = init?.method??'GET';
    const endpoint = url.pathname.split('/').at(-1);
    if (url.origin==='https://api.telegram.org') {
      messages.push(body);
      return Response.json({ok:true});
    }
    assert.equal(url.origin,'https://test.example');
    if (endpoint==='portal_service_access_preferences') return Response.json([{enabled:noticesEnabled}]);
    if (endpoint==='portal_auth_email') return Response.json('fixture@example.test');
    if (url.pathname==='/auth/v1/token') return body.password==='fixture-pass' ? Response.json({user:{id:adminId},access_token:'fixture'})
      : Response.json({}, {status:401});
    if (url.pathname==='/auth/v1/logout') return new Response(null,{status:204});
    if (endpoint==='portal_rate_limit') return Response.json(true);
    if (endpoint==='portal_profiles') return Response.json(condition('student_number')
      ? await query('select * from public.portal_profiles where student_number=$1 and active',[condition('student_number')])
      : await query('select * from public.portal_profiles where id=$1',[condition('id')]));
    if (endpoint==='portal_admin_grants') {
      if (method==='POST') return Response.json(await query('insert into public.portal_admin_grants(channel,subject,permissions,revision,profile_id) values($1,$2,$3,$4,$5) returning *',
        [body.channel,body.subject,body.permissions,body.revision,body.profile_id]));
      return Response.json(await query('select * from public.portal_admin_grants where channel=$1 and subject=$2',[condition('channel'),condition('subject')]));
    }
    if (endpoint==='portal_brand_hub_content') {
      if (method==='PATCH') return Response.json(await query('update public.portal_brand_hub_content set revision=$1,content=$2,catalog=$3,retired=$4 where revision=$5 returning revision',
        [body.revision,body.content,body.catalog,body.retired,condition('revision')]));
      return Response.json(await query('select * from public.portal_brand_hub_content where $1::uuid is null or revision=$1',[condition('revision')??null]));
    }
    if (endpoint==='portal_brand_hub_assets') {
      if (method==='POST') return Response.json(await query('insert into public.portal_brand_hub_assets(filename,type,bytes) values ($1,$2,$3) returning id,type',
        [body.filename,body.type,body.bytes]));
      return Response.json(await query('select * from public.portal_brand_hub_assets where id=$1',[condition('id')]));
    }
    if (endpoint==='portal_sessions') {
      if (method==='POST') return Response.json(await query('insert into public.portal_sessions values($1,$2,$3) returning token_hash',[body.token_hash,body.profile_id,body.expires_at]));
      if(method==='DELETE') return Response.json(condition('token_hash')==='e.brand:*'
        ? await query("delete from public.portal_sessions where token_hash like 'brand:%' and expires_at<=now()")
        : await query('delete from public.portal_sessions where token_hash=$1',[condition('token_hash')]));
      return Response.json(await query('select profile_id from public.portal_sessions where token_hash=$1 and expires_at>now()',[condition('token_hash')]));
    }
    assert.equal(endpoint,'portal_brand_hub_handoffs');
    if (method==='POST') return Response.json(await query('insert into public.portal_brand_hub_handoffs(code_hash,challenge,portal_session_hash,expires_at,session_hash) values($1,$2,$3,$4,$5) returning code_hash',[
      body.code_hash,body.challenge,body.portal_session_hash,body.expires_at,body.session_hash??null]));
    if (method==='PATCH') return Response.json(await query('update public.portal_brand_hub_handoffs set session_hash=$1,expires_at=$2 where code_hash=$3 and challenge=$4 and session_hash is null and expires_at>now() returning portal_session_hash',[
      body.session_hash,body.expires_at,condition('code_hash'),condition('challenge')]));
    if (method==='GET') return Response.json(await query('select portal_session_hash from public.portal_brand_hub_handoffs where session_hash=$1 and expires_at>now()',[condition('session_hash')]));
    assert.equal(method,'DELETE');
    if (url.searchParams.has('session_hash')) return Response.json(await query('delete from public.portal_brand_hub_handoffs where session_hash=$1 returning portal_session_hash',[condition('session_hash')]));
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
  const credentials=(studentNumber:string,password:string)=>bridge('password','',{studentNumber,password,address:'127.0.0.1'});
  assert.equal((await credentials('404000003','fixture-pass')).status,401);
  assert.equal((await credentials('۴۰۴۰۰۰۰۰۲','wrong-pass')).status,401);
  const direct=await credentials('۴۰۴۰۰۰۰۰۲','fixture-pass');
  assert.equal(direct.status,200);
  const directSession=(await direct.json()).session;
  assert.deepEqual(await (await bridge('session',directSession)).json(),{name:'ادمین آزمایشی',role:'admin',sections:['gallery']});
  assert.equal((await query("select token_hash from public.portal_sessions where profile_id=$1 and token_hash like 'brand:%'",[adminId])).length,1);
  assert.equal((await issue(directSession)).status,401);
  await bridge('notice',directSession);
  assert.deepEqual(messages,[{chat_id:'101',text:'وارد «برندهاب» شدید.'}]);
  noticesEnabled=false;
  await bridge('notice',directSession);
  assert.equal(messages.length,1);
  assert.equal((await bridge('logout',directSession)).status,200);
  assert.equal((await bridge('session',directSession)).status,401);
  assert.equal((await bridge('session',session)).status,200);
  await query("update public.portal_admin_grants set permissions=array['brand.palette'] where subject=$1",[adminId]);
  assert.deepEqual((await (await bridge('session',session)).json()).sections,['palette']);
  await query("delete from public.portal_admin_grants where subject=$1",[adminId]);
  assert.equal((await bridge('session',session)).status,401);
  const issuedOwner=await issue(ownerCookie);
  const owner=await (await bridge('redeem',(await issuedOwner.json()).code,{verifier})).json();
  assert.equal((await (await bridge('session',owner.session)).json()).sections.length,8);
  process.env.BRAND_HUB_CMS_ENABLED = 'true';
  const cms = (action:string,key:string,details={}) => send('server&cms=1',{action:'cms:'+action,token:key,...details},{authorization:'Bearer '+secret});
  const adminAction = (cookie:string,body:object) => eraeSession.fetch(new Request(site+'/api/account?controlCenter=1',{
    method:'POST',headers:{...browser(cookie),'Content-Type':'application/json'},body:JSON.stringify(body),
  }));
  const customId = 'custom-'+randomUUID();
  const customRight = 'brand.'+customId;
  const leaf = 'custom-'+randomUUID();
  const part = 'custom-'+randomUUID();
  const doc = 'custom-'+randomUUID();
  const snapshot = {groups:[{id:customId,title:'رسانهٔ آزمایشی'}],
    articles:[{id:leaf,group:customId,title:'مقاله',sections:[{accessId:part,title:'بند'}]}],
    sources:[{id:doc,title:'راهنما'},{id:'master',title:'سند مادر'}]};
  const initial = await (await cms('read',owner.session)).json();
  assert.equal(initial.content,null);
  assert.equal((await cms('read',randomBytes(24).toString('base64url'))).status,401);
  assert.equal((await cms('upload',owner.session,{filename:'wrong.jpg',bytes:'YQ=='})).status,422);
  const bytes = Buffer.from('%PDF-1.0\\nCMS attachment').toString('base64');
  const {id} = await (await cms('upload',owner.session,{filename:'نمونه.pdf',bytes})).json();
  assert.equal((await (await cms('asset',owner.session,{id})).json()).bytes,bytes);
  const updated = await cms('save',owner.session,{revision:initial.revision,content:snapshot});
  assert.equal(updated.status,200);
  assert.equal((await cms('save',owner.session,{revision:initial.revision,content:snapshot})).status,409);
  assert.equal((await adminAction(adminCookie,{action:'admins:brand-catalog',channel:'site'})).status,403);
  const catalog = await adminAction(ownerCookie,{action:'admins:brand-catalog',channel:'site'});
  assert.deepEqual(await catalog.json(),{enabled:true,sections:{[customRight]:'رسانهٔ آزمایشی',
    ['brand.article-'+leaf]:'مقاله',['brand.part-'+part]:'بند',['brand.source-'+doc]:'راهنما','brand.source-base-master':'سند مادر'},
    parents:{['brand.article-'+leaf]:customRight,['brand.part-'+part]:'brand.article-'+leaf,['brand.source-'+doc]:'brand.documents','brand.source-base-master':'brand.documents'}});
  assert.equal((await adminAction(ownerCookie,{action:'admins:save',channel:'site',subject:adminId,revision:null,
    permissions:['brand.article-custom-'+randomUUID()]})).status,422);
  assert.equal((await adminAction(ownerCookie,{action:'admins:save',channel:'site',subject:adminId,revision:null,
    permissions:['brand.source-base-missing']})).status,422);
  const articleKey = 'brand.article-'+leaf;
  const partKey = 'brand.part-'+part;
  const scopedPart = [customRight,articleKey,partKey].join('>');
  const scopedDoc = 'brand.documents>brand.source-base-master';
  for (const invalid of ['brand.source-base-master',articleKey,partKey,articleKey+'>'+partKey,
    customRight+'>'+partKey,'brand.gallery>brand.source-base-master','brand.essence>'+scopedPart]) {
    assert.equal((await adminAction(ownerCookie,{action:'admins:save',channel:'site',subject:adminId,revision:null,
      permissions:[invalid]})).status,422);
  }
  const scoped = await adminAction(ownerCookie,{action:'admins:save',channel:'site',subject:adminId,revision:null,
    permissions:[scopedPart,scopedDoc]});
  assert.equal(scoped.status,200);
  assert.deepEqual((await (await bridge('session',session)).json()).sections,['part-'+part,'source-base-master']);
  // A stale or incomplete path cannot activate the item or its siblings.
  await query("update public.portal_admin_grants set permissions=array[$1::text] where subject=$2",
    ['brand.essence>'+articleKey+'>'+partKey,adminId]);
  assert.equal((await bridge('session',session)).status,401);
  await query("delete from public.portal_admin_grants where subject=$1",[adminId]);
  const saved = await adminAction(ownerCookie,{action:'admins:save',channel:'site',subject:adminId,revision:null,permissions:[customRight]});
  assert.equal(saved.status,200);
  assert.equal((await (await bridge('session',session)).json()).cmsManage,false);
  assert.deepEqual((await (await bridge('session',session)).json()).sections,[customId]);
  await query("update public.portal_admin_grants set permissions=array['brand.source-base-master'] where subject=$1",[adminId]);
  assert.deepEqual((await (await bridge('session',session)).json()).sections,['source-base-master']);
  await query("update public.portal_admin_grants set permissions=array[$1::text] where subject=$2",['brand.part-'+part,adminId]);
  assert.deepEqual((await (await bridge('session',session)).json()).sections,['part-'+part]);
  assert.equal((await cms('save',session,{revision:(await updated.json()).revision,content:snapshot})).status,403);
  assert.equal((await cms('upload',session,{filename:'نمونه.pdf',bytes})).status,403);
  await query("update public.portal_admin_grants set permissions=array['brand.content'] where subject=$1",[adminId]);
  assert.equal((await (await bridge('session',session)).json()).cmsManage,true);
  const revision = (await (await cms('read',session)).json()).revision;
  // Simulate older published content without permission keys, then reorder in the CMS.
  const legacy={...snapshot,colors:[{name:'بنفش'}],articles:[{...snapshot.articles[0],sections:[{title:'اول'},{title:'دوم'}]}]};
  assert.equal((await cms('save',session,{revision,content:legacy})).status,200);
  const old = await (await cms('read',session)).json();
  const firstKey = 'brand.part-'+old.content.articles[0].sections[0].accessId;
  const oldTree = await (await adminAction(ownerCookie,{action:'admins:brand-catalog',channel:'site'})).json();
  assert.equal(oldTree.sections[firstKey],'اول');
  assert.equal(oldTree.parents[firstKey],'brand.article-'+leaf);
  assert.equal(oldTree.parents['brand.color-'+old.content.colors[0].accessId],'brand.palette');
  old.content.articles[0].sections.reverse();
  const edited = await cms('save',session,old);
  assert.equal(edited.status,200);
  const reordered = await (await adminAction(ownerCookie,{action:'admins:brand-catalog',channel:'site'})).json();
  assert.equal(reordered.sections[firstKey],'اول');
  const removed = await cms('save',session,{revision:(await edited.json()).revision,content:{groups:[]}});
  assert.equal(removed.status,200);
  assert.equal((await cms('save',owner.session,{revision:(await removed.json()).revision,content:snapshot})).status,422);
  await query("update public.portal_admin_grants set permissions=array[$1::text] where subject=$2",[customRight,adminId]);
  assert.equal((await bridge('session',session)).status,401);
  for (const role of ['anon','authenticated']) for (const table of ['portal_brand_hub_content','portal_brand_hub_assets']) {
    assert.equal((await query("select has_table_privilege($1,$2,'select, insert, update, delete') as exposed",[role,'public.'+table]))[0].exposed,false);
  }
  await db.exec('set role service_role');
  assert.equal((await query('select count(*)::int as rows from public.portal_brand_hub_content'))[0].rows,1);
  await db.exec('reset role');
  await query('delete from public.portal_sessions where token_hash=$1',[digest(ownerCookie)]);
  assert.equal((await bridge('session',owner.session)).status,401);
  assert.equal((await query("select has_table_privilege('authenticated','public.portal_brand_hub_handoffs','select') as exposed"))[0].exposed,false);
  console.log('Verified Brand Hub owner and delegated rights, same-origin issuance, bound single use, CMS persistence, permissions, concurrent updates, and portal logout.');
} finally { await db.close(); }
