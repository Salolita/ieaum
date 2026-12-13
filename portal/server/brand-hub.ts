import { brandHubPermissions, brandHubSections, brandManagePermission, dynamicBrandPermission, currentBrandGrant, isBrandPath } from '../admin-permissions.js';
import { grantsForSite } from './admin-grants.js';
import { managementOwner } from './presence.js';
import { cookieValue, currentProfile, digest, equalSecret, field, limit, PortalError, query, readBody, reply,
  setting, studentNumber, token, tokenPattern, verifyPassword, write, type Profile } from './portal-store.js';
import { notifyServiceAccess } from './service-access-notices.js';

import { brandCatalog, brandPermissionTree, brandCmsAction, brandCmsEnabled } from './brand-content.js';

const table = 'portal_brand_hub_handoffs';
const sessionFields = 'portal_session_hash';
const profileFields = 'id,first_name,last_name,username,active,role,telegram_id';
const brandSessionPrefix = 'brand:';
const lifetime = 7200;
const challengePattern = /^[a-f0-9]{64}$/;
const secretPattern = /^[A-Za-z0-9_-]{43}$/;
const activeUntil = () => 'gt.'+new Date().toISOString();
const expires = (seconds: number) => new Date(Date.now()+seconds*1000).toISOString();
type BoundSession = {portal_session_hash:string};

function origin() {
  if (process.env.BRAND_HUB_ENABLED !== 'true' || !secretPattern.test(process.env.BRAND_HUB_SHARED_SECRET ?? '')) return;
  const configured = process.env.BRAND_HUB_ORIGIN;
  if (!configured) return;
  try {
    const url = new URL(configured);
    if (url.protocol==='https:' && url.origin===configured) return configured;
  } catch { /* Leave existing IEAUM routes available when the optional connection is misconfigured. */ }
}

async function access(profile:Profile, owner:boolean, grants:readonly string[]) {
  const available = brandCmsEnabled();
  const manage = available && (owner || profile.role === 'student' && grants.includes(brandManagePermission));
  const allowed = brandHubSections(owner || manage ? Object.keys(brandHubPermissions) : profile.role==='student' ? grants : []);
  if (available && (owner || manage)) {
    const catalog = await brandCatalog([]).catch(() => ({}));
    for (const id of Object.keys(catalog)) {
      if (dynamicBrandPermission(id) && (id.startsWith('brand.custom-') || id.startsWith('brand.link-'))) allowed.push(id.slice(6));
    }
  } else if (available && profile.role==='student' && grants.some(id=>dynamicBrandPermission(id)||isBrandPath(id))) {
    // Recheck the published hierarchy on every session. Pass only the granted
    // endpoint to contentFor: a raw ancestor would expose its entire subtree.
    const tree = await brandPermissionTree().catch(()=>null);
    if (tree) for (const id of grants) {
      if (!dynamicBrandPermission(id) && !isBrandPath(id)) continue;
      const path = currentBrandGrant(id,tree);
      if (path) allowed.push(path.slice(path.lastIndexOf('>')+1+'brand.'.length));
    }
  }
  return { allowed, manage, available };
}

export async function brandHubStart(profile:Profile, owner:boolean, grants:readonly string[]) {
  const hub = origin();
  if (!hub || !profile.active) return;
  const {allowed} = await access(profile,owner,grants);
  return allowed.length ? hub+'/sso/start' : undefined;
}

async function hubIdentity(profile:Profile | null) {
  if (!profile?.active) return null;
  const owner = profile.telegram_id === managementOwner().telegram;
  const {allowed,manage,available} = await access(profile,owner,owner ? [] : await grantsForSite(profile));
  return allowed.length ? {name:profile.first_name+' '+profile.last_name,role:owner?'owner':'admin',sections:allowed,
    ...(available ? {cmsAvailable:true,cmsManage:manage} : {})} : null;
}

async function boundProfile(bound:BoundSession | undefined) {
  if (!bound) return null;
  const [session] = await query<{profile_id:string}[]>('portal_sessions',{
    token_hash:'eq.'+bound.portal_session_hash,expires_at:activeUntil(),select:'profile_id',limit:'1',
  });
  if (!session) return null;
  const [profile] = await query<Profile[]>('portal_profiles',{
    id:'eq.'+session.profile_id,active:'eq.true',select:profileFields,limit:'1',
  });
  return profile??null;
}

async function passwordSession(body:Record<string,unknown>) {
  const number=studentNumber(field(body,'studentNumber'));
  const password=field(body,'password');
  const address=field(body,'address');
  const denied=()=>new PortalError(401,'شمارهٔ دانشجویی، رمز عبور یا دسترسی برند‌هاب معتبر نیست.');
  if (!/^\d{6,20}$/.test(number) || !password || new TextEncoder().encode(password).length>72) throw denied();
  const ip=/^[a-f0-9:.]{1,64}$/i.test(address)?address:'unknown';
  await limit('brand-hub-login:ip:'+ip,18);
  await limit('brand-hub-login:student:'+number,8);
  const [profile]=await query<Profile[]>('portal_profiles',{
    student_number:'eq.'+number,role:'eq.student',active:'eq.true',review_status:'eq.approved',select:profileFields,limit:'1',
  });
  if (!profile || !await hubIdentity(profile)) throw denied();
  if (await verifyPassword(profile.username,password)!==profile.id) throw denied();

  // This prefixed anchor is revoked by the usual account cleanup and can never be a portal cookie digest.
  const portalHash=brandSessionPrefix+digest(token());
  const brandSession=token();
  const expiry=expires(lifetime);
  await write('portal_sessions','DELETE',undefined,{token_hash:'like.brand:*',expires_at:'lte.'+new Date().toISOString()});
  await write('portal_sessions','POST',{token_hash:portalHash,profile_id:profile.id,expires_at:expiry});
  try {
    await write(table,'POST',{code_hash:digest(token()),challenge:digest(token()),portal_session_hash:portalHash,
      session_hash:digest(brandSession),expires_at:expiry});
  } catch (failure) {
    await write('portal_sessions','DELETE',undefined,{token_hash:'eq.'+portalHash}).catch(()=>{});
    throw failure;
  }
  return reply({session:brandSession});
}

export async function brandHubRequest(request:Request, mode:string, siteOrigin:()=>string) {
  try {
    if (request.method!=='POST') throw new PortalError(405,'روش درخواست معتبر نیست.');
    const hub=origin();
    if (!hub || setting('PORTAL_ENABLED')!=='true') throw new PortalError(503,'اتصال برند‌هاب فعال نیست.');
    if (mode==='issue') {
      if (request.headers.get('origin')!==siteOrigin()) throw new PortalError(403,'مبدأ درخواست معتبر نیست.');
      const browserSession = cookieValue(request);
      const profile = await currentProfile(request);
      if (!profile || !browserSession) throw new PortalError(401,'ابتدا وارد حساب IEAUM شوید.');
      if (!await hubIdentity(profile)) throw new PortalError(403,'برای برند‌هاب مجوز ندارید.');
      const challenge = field(await readBody(request,1024),'challenge');
      if (!challengePattern.test(challenge)) throw new PortalError(400,'درخواست ورود معتبر نیست.');
      await limit('brand-hub:' + profile.id,12);
      const code = token();
      await write(table,'DELETE',undefined,{expires_at:'lte.'+new Date().toISOString()});
      await write(table,'POST',{code_hash:digest(code),challenge,portal_session_hash:digest(browserSession),expires_at:expires(90)});
      return reply({code,destination:hub+'/#brand-code='+code});
    }

    const provided = request.headers.get('authorization') ?? '';
    if (mode!=='server' || !provided.startsWith('Bearer ') ||
        !equalSecret(provided.slice(7),setting('BRAND_HUB_SHARED_SECRET'))) {
      throw new PortalError(403,'دسترسی سرور معتبر نیست.');
    }
    const cmsRequest = new URL(request.url).searchParams.get('cms') === '1' && brandCmsEnabled();
    const body = await readBody(request,cmsRequest ? 2_810_000 : 1024);
    const action = field(body,'action');
    if (action==='password') return await passwordSession(body);
    const key = field(body,'token');
    if (!tokenPattern.test(key)) throw new PortalError(400,'نشست برند‌هاب معتبر نیست.');
    if (action==='redeem') {
      const verifier = field(body,'verifier');
      if (!secretPattern.test(verifier)) throw new PortalError(401,'درخواست ورود معتبر نیست.');
      const newSession = token();
      const [bound] = await write<BoundSession[]>(table,'PATCH',{session_hash:digest(newSession),expires_at:expires(lifetime)},{
        code_hash:'eq.'+digest(key),challenge:'eq.'+digest(verifier),session_hash:'is.null',expires_at:activeUntil(),select:sessionFields,
      });
      const identity = await hubIdentity(await boundProfile(bound));
      if (!identity) throw new PortalError(401,'درخواست ورود منقضی یا لغو شده است.');
      return reply({session:newSession});
    }
    if (action==='logout') {
      const [ended]=await write<BoundSession[]>(table,'DELETE',undefined,{session_hash:'eq.'+digest(key),select:sessionFields});
      if (ended?.portal_session_hash.startsWith(brandSessionPrefix)) {
        await write('portal_sessions','DELETE',undefined,{token_hash:'eq.'+ended.portal_session_hash});
      }
      return reply({ok:true});
    }
    const contentAction = cmsRequest && action.startsWith('cms:');
    if (!contentAction && action!=='session' && action!=='notice') throw new PortalError(400,'درخواست برند‌هاب معتبر نیست.');
    const [bound] = await query<BoundSession[]>(table,{session_hash:'eq.'+digest(key),expires_at:activeUntil(),select:sessionFields,limit:'1'});
    const profile=await boundProfile(bound);
    const identity = await hubIdentity(profile);
    if (!profile || !identity) throw new PortalError(401,'دسترسی برند‌هاب پایان یافته است.');
    if (contentAction) return reply(await brandCmsAction(action,body,profile,identity.cmsManage===true));
    if (action==='notice') {
      await notifyServiceAccess(profile.id,profile.telegram_id,'brandhub');
      return reply({ok:true});
    }
    return reply(identity);
  } catch (error) {
    return error instanceof PortalError ? reply({error:error.message},error.status)
      : reply({error:'ارتباط با برند‌هاب برقرار نشد.'},503);
  }
}
