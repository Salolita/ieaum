import { brandHubPermissions, brandHubSections } from '../admin-permissions.js';
import { grantsForSite } from './admin-grants.js';
import { managementOwner } from './presence.js';
import { cookieValue, currentProfile, digest, equalSecret, field, limit, PortalError, query, readBody, reply,
  setting, token, tokenPattern, write, type Profile } from './portal-store.js';

const table = 'portal_brand_hub_handoffs';
const sessionFields = 'portal_session_hash';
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

function sections(profile:Profile, owner:boolean, grants:readonly string[]) {
  if (!profile.active) return [];
  if (owner) return brandHubSections(Object.keys(brandHubPermissions));
  return profile.role==='student' ? brandHubSections(grants) : [];
}

export function brandHubStart(profile:Profile, owner:boolean, grants:readonly string[]) {
  const hub = origin();
  return hub && sections(profile,owner,grants).length ? hub+'/sso/start' : undefined;
}

async function hubIdentity(profile:Profile | null) {
  if (!profile?.active) return null;
  const owner = profile.telegram_id === managementOwner().telegram;
  const allowed = sections(profile,owner,owner ? [] : await grantsForSite(profile));
  return allowed.length ? {name:profile.first_name+' '+profile.last_name,role:owner?'owner':'admin',sections:allowed} : null;
}

async function sessionIdentity(bound:BoundSession | undefined) {
  if (!bound) return null;
  const [session] = await query<{profile_id:string}[]>('portal_sessions',{
    token_hash:'eq.'+bound.portal_session_hash,expires_at:activeUntil(),select:'profile_id',limit:'1',
  });
  if (!session) return null;
  const [profile] = await query<Profile[]>('portal_profiles',{
    id:'eq.'+session.profile_id,active:'eq.true',select:'id,first_name,last_name,active,role,telegram_id',limit:'1',
  });
  return hubIdentity(profile??null);
}

export async function brandHubRequest(request:Request, mode:string, siteOrigin:()=>string) {
  try {
    if (request.method!=='POST') throw new PortalError(405,'روش درخواست معتبر نیست.');
    if (!origin() || setting('PORTAL_ENABLED')!=='true') throw new PortalError(503,'اتصال برند هاب فعال نیست.');
    if (mode==='issue') {
      if (request.headers.get('origin')!==siteOrigin()) throw new PortalError(403,'مبدأ درخواست معتبر نیست.');
      const browserSession = cookieValue(request);
      const profile = await currentProfile(request);
      if (!profile || !browserSession) throw new PortalError(401,'ابتدا وارد حساب IEAUM شوید.');
      if (!await hubIdentity(profile)) throw new PortalError(403,'برای برند هاب مجوز ندارید.');
      const challenge = field(await readBody(request,1024),'challenge');
      if (!challengePattern.test(challenge)) throw new PortalError(400,'درخواست ورود معتبر نیست.');
      await limit('brand-hub:' + profile.id,12);
      const code = token();
      await write(table,'DELETE',undefined,{expires_at:'lte.'+new Date().toISOString()});
      await write(table,'POST',{code_hash:digest(code),challenge,portal_session_hash:digest(browserSession),expires_at:expires(90)});
      return reply({code});
    }

    const provided = request.headers.get('authorization') ?? '';
    if (mode!=='server' || !provided.startsWith('Bearer ') ||
        !equalSecret(provided.slice(7),setting('BRAND_HUB_SHARED_SECRET'))) {
      throw new PortalError(403,'دسترسی سرور معتبر نیست.');
    }
    const body = await readBody(request,1024);
    const action = field(body,'action');
    const key = field(body,'token');
    if (!tokenPattern.test(key)) throw new PortalError(400,'نشست برند هاب معتبر نیست.');
    if (action==='redeem') {
      const verifier = field(body,'verifier');
      if (!secretPattern.test(verifier)) throw new PortalError(401,'درخواست ورود معتبر نیست.');
      const newSession = token();
      const [bound] = await write<BoundSession[]>(table,'PATCH',{session_hash:digest(newSession),expires_at:expires(7200)},{
        code_hash:'eq.'+digest(key),challenge:'eq.'+digest(verifier),session_hash:'is.null',expires_at:activeUntil(),select:sessionFields,
      });
      const identity = await sessionIdentity(bound);
      if (!identity) throw new PortalError(401,'درخواست ورود منقضی یا لغو شده است.');
      return reply({session:newSession});
    }
    if (action==='logout') {
      await write(table,'DELETE',undefined,{session_hash:'eq.'+digest(key)});
      return reply({ok:true});
    }
    if (action!=='session') throw new PortalError(400,'درخواست برند هاب معتبر نیست.');
    const [bound] = await query<BoundSession[]>(table,{session_hash:'eq.'+digest(key),expires_at:activeUntil(),select:sessionFields,limit:'1'});
    const identity = await sessionIdentity(bound);
    if (!identity) throw new PortalError(401,'دسترسی برند هاب پایان یافته است.');
    return reply(identity);
  } catch (error) {
    return error instanceof PortalError ? reply({error:error.message},error.status)
      : reply({error:'ارتباط با برند هاب برقرار نشد.'},503);
  }
}
