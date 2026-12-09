import { useState } from 'react';
import { homeFields, homeFieldKeys, homeFieldLimit, homeSectionPlaces, homeServiceFields, homeServiceLimits, homeServices, longHomeField,
  maxHomeSections, maxHomeServices, type HomeContent, type HomeService, type HomeSection } from '../../portal/home-fields';
import { contactLimits, type ContactContent } from '../../portal/contact-content';
import { api, errorMessage } from './api';
import { LoadState, Notice, useData } from './widgets';

function useSave<T>(action:string) {
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [failure,setFailure] = useState(false);
  return { busy,message,failure,save:async(content:T)=>{
    setBusy(true);setMessage('');setFailure(false);
    try {const saved = await api<{content:T}>({action,content});setMessage('تغییرات ذخیره شد.');return saved.content;}
    catch(error){setMessage(errorMessage(error));setFailure(true);}
    finally {setBusy(false);}
  } };
}

function HomeEditor({initial}: {initial:HomeContent}) {
  const [draft,setDraft] = useState(initial);
  const [preview,setPreview] = useState(false);
  const save = useSave<HomeContent>('home:save');
  const cards = draft.services ?? homeServices(draft);
  const sections = draft.sections ?? [];
  function setCard(index:number,card:HomeService) {
    setDraft({...draft,services:cards.map((entry,i)=>i===index?card:entry)});
  }
  function moveCard(index:number,step:number) {
    const target=index+step;
    if(target<0||target>=cards.length)return;
    const next=[...cards];
    [next[index],next[target]]=[next[target],next[index]];
    setDraft({...draft,services:next});
  }
  function setSection(index:number,section:HomeSection) {
    setDraft({...draft,sections:sections.map((entry,i)=>i===index?section:entry)});
  }
  return <form className="cc-stack" onSubmit={async event=>{
    event.preventDefault(); const saved=await save.save(draft);if(saved)setDraft(saved);
  }}>
    <div className="cc-card cc-stack">
      <div className="cc-actions"><button type="submit" className="cc-button cc-primary" disabled={save.busy}>ذخیرهٔ محتوای خانه</button>
        <button type="button" className="cc-button" aria-pressed={preview} onClick={()=>setPreview(!preview)}>پیش‌نمایش متن و کارت‌ها</button></div>
      {save.message&&<p role={save.failure?'alert':'status'}>{save.message}</p>}
      {preview&&<div className="cc-card cc-stack"><h2>{draft.heroTitle}</h2><p>{draft.heroIntro}</p>
        <div className="cc-grid">{homeServices(draft).map((card,i)=><div className="cc-card" key={i}><strong>{card.title}</strong><p>{card.text}</p></div>)}</div></div>}
      <div className="cc-form-grid">
        {homeFieldKeys.map(key=><label key={key}>{homeFields[key]}{longHomeField(key)?
          <textarea maxLength={homeFieldLimit(key)} required value={draft[key]??''} onChange={event=>setDraft({...draft,[key]:event.target.value})}/>:
          <input required maxLength={homeFieldLimit(key)} value={draft[key]??''} onChange={event=>setDraft({...draft,[key]:event.target.value})}/>}</label>)}
      </div>
    </div>
    <div className="cc-card cc-stack">
      <h2>کارت‌های خدمات</h2>
      {cards.map((card,index)=><details key={index}><summary>{card.title||'کارت تازه'}</summary>
        <div className="cc-form-grid">{(Object.keys(homeServiceFields) as (keyof HomeService)[]).map(key=><label key={key}>
          {homeServiceFields[key]}<input maxLength={homeServiceLimits[key]} dir={key==='href'?'ltr':undefined} value={card[key]}
            onChange={event=>setCard(index,{...card,[key]:event.target.value})}/></label>)}</div>
        <div className="cc-actions">
          <button type="button" className="cc-button" onClick={()=>moveCard(index,-1)} disabled={index===0}>بالا</button>
          <button type="button" className="cc-button" onClick={()=>moveCard(index,1)} disabled={index===cards.length-1}>پایین</button>
          <button type="button" className="cc-button" onClick={()=>setDraft({...draft,services:cards.filter((_,i)=>i!==index)})}>حذف از پیش‌نویس</button>
        </div></details>)}
      <button type="button" className="cc-button" disabled={cards.length>=maxHomeServices} onClick={()=>setDraft({...draft,services:[...cards,
        {icon:'',kind:'',title:'',detail:'',text:'',action:'',href:''}]})}>افزودن کارت</button>
      <Notice>نمایش کارت‌های پیش‌فرض تابع همان قواعد صفحهٔ اصلی است.</Notice>
    </div>
    <div className="cc-card cc-stack">
      <h2>بخش‌های افزوده</h2>
      {sections.map((section,index)=><div key={index} className="cc-form-grid">
        <label>جایگاه<select value={section.place} onChange={event=>setSection(index,{...section,place:event.target.value as HomeSection['place']})}>
          {Object.entries(homeSectionPlaces).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label>عنوان<input value={section.title} required maxLength={120} onChange={event=>setSection(index,{...section,title:event.target.value})}/></label>
        <label>متن<textarea value={section.text} required maxLength={600} onChange={event=>setSection(index,{...section,text:event.target.value})}/></label>
        <button type="button" className="cc-button" onClick={()=>setDraft({...draft,sections:sections.filter((_,i)=>i!==index)})}>حذف از پیش‌نویس</button>
      </div>)}
      <button type="button" className="cc-button" disabled={sections.length>=maxHomeSections}
        onClick={()=>setDraft({...draft,sections:[...sections,{place:'about',title:'',text:''}]})}>افزودن بخش</button>
    </div>
  </form>;
}

function ContactEditor({initial}: {initial:ContactContent}) {
  const [draft,setDraft] = useState(initial);
  const save = useSave<ContactContent>('contacts:save');
  const updateGroup = (index:number,group:ContactContent['groups'][number]) =>
    setDraft({...draft,groups:draft.groups.map((item,i)=>i===index?group:item)});
  return <form className="cc-card cc-stack" onSubmit={async event=>{
    event.preventDefault();const saved=await save.save(draft);if(saved)setDraft(saved);
  }}>
    <label>عنوان صفحه<input required maxLength={contactLimits.title} value={draft.title} onChange={event=>setDraft({...draft,title:event.target.value})}/></label>
    {draft.groups.map((group,index)=><fieldset key={index} className="cc-stack">
      <legend>{group.title||'گروه تازه'}</legend>
      <label>عنوان گروه<input required maxLength={contactLimits.title} value={group.title} onChange={event=>updateGroup(index,{...group,title:event.target.value})}/></label>
      {group.links.map((link,n)=>{
        const edit=(key:'label'|'url',text:string)=>updateGroup(index,{...group,links:group.links.map((item,i)=>i===n?{...item,[key]:text}:item)});
        return <div key={n} className="cc-form-grid">
          <label>برچسب<input value={link.label} required maxLength={contactLimits.label} onChange={event=>edit('label',event.target.value)}/></label>
          <label>نشانی<input dir="ltr" value={link.url} required maxLength={contactLimits.url} onChange={event=>edit('url',event.target.value)}/></label>
          <button type="button" className="cc-button" disabled={group.links.length===1}
            onClick={()=>updateGroup(index,{...group,links:group.links.filter((_,i)=>i!==n)})}>حذف لینک</button>
        </div>;
      })}
      <div className="cc-actions">
        <button type="button" className="cc-button" disabled={group.links.length>=contactLimits.links}
          onClick={()=>updateGroup(index,{...group,links:[...group.links,{label:'',url:''}]})}>افزودن لینک</button>
        <button type="button" className="cc-button" disabled={draft.groups.length===1}
          onClick={()=>setDraft({...draft,groups:draft.groups.filter((_,i)=>i!==index)})}>حذف گروه</button>
      </div>
    </fieldset>)}
    <div className="cc-actions"><button type="button" className="cc-button" disabled={draft.groups.length>=contactLimits.groups}
      onClick={()=>setDraft({...draft,groups:[...draft.groups,{title:'',links:[{label:'',url:''}]}]})}>افزودن گروه</button>
      <button type="submit" className="cc-button cc-primary" disabled={save.busy}>ذخیرهٔ ارتباط با ما</button></div>
    {save.message&&<p role={save.failure?'alert':'status'}>{save.message}</p>}
  </form>;
}

function Home() {
  const home = useData<{content:HomeContent}>({action:'home:read'});
  return home.value?<HomeEditor initial={home.value.content}/>:<LoadState error={home.error} retry={home.retry}/>;
}
function Contacts() {
  const contact = useData<{content:ContactContent}>({action:'contacts:read'});
  return contact.value?<ContactEditor initial={contact.value.content}/>:<LoadState error={contact.error} retry={contact.retry}/>;
}
export function ContentPage({editable=true}:{editable?:boolean}) {
  const [view,setView] = useState<'home'|'contacts'>('home');
  return <div className="cc-stack">
    <div className="cc-actions"><button className="cc-button" aria-pressed={view==='home'} onClick={()=>setView('home')}>صفحهٔ خانه</button>
      <button className="cc-button" aria-pressed={view==='contacts'} onClick={()=>setView('contacts')}>ارتباط با ما</button></div>
    <fieldset disabled={!editable} className="cc-admin-read-only">{view==='home'?<Home/>:<Contacts/>}</fieldset>
  </div>;
}
