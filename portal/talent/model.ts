import type {TopicKind} from './catalog.js';

export const skillLevels = [
  {id:'beginner',label:'مقدماتی'}, {id:'intermediate',label:'متوسط'}, {id:'advanced',label:'پیشرفته'},
] as const;
export const interestLevels = [{id:'new', label:'از صفر شروع می‌کنم'}, ...skillLevels] as const;
export const learningFocus = [
  {id:'basics',label:'یادگیری مفاهیم پایه'}, {id:'review',label:'مرور و رفع اشکال'},
  {id:'practice',label:'حل تمرین و یادگیری عملی'}, {id:'exam',label:'آمادگی آزمون'},
  {id:'project',label:'راهنمایی در انجام پروژه'},
] as const;
export type TalentDetails = {level:string; duration:number; unit:'month'|'year'; experience:string; portfolio:string; resume:string};
export type InterestDetails = {level:string; focus:string; goal:string; need:string; preference:string};
export type Talent = {topic_id:string; title:string; details:TalentDetails};
export type InterestStatus = 'waiting'|'unlisted'|'telegram'|'notified'|'matched'|'cancelled';
export type Interest = {id:string; title:string; kind:TopicKind; status:InterestStatus; details:InterestDetails};
export type TalentDashboard = {
  talents:Talent[]; interests:Interest[]; connections:{id:string; title:string}[]; telegramConnected:boolean;
};
