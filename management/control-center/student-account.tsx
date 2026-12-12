import { useState } from 'react';
import { api } from './api';
import { ActionBox, LoadState, Overlay, times, useData } from './widgets';

type Student = {
  username:string;
  firstName:string;
  lastName:string;
  studentNumber?:string | null;
  active:boolean;
  linked:boolean;
  approved:boolean;
  approvedAt:string | null;
  manageable:boolean;
};

export function StudentAccountOverlay({id,owner,editable,close,onChange}: {
  id:string;owner:boolean;editable:boolean;close:()=>void;onChange:(message:string)=>void;
}) {
  const overview = useData<{student:Student}>({action:'account:student',id});
  const student = overview.value?.student;
  return <Overlay title="اطلاعات دانشجو" label="اطلاعات دانشجو" onClose={close}>
    {student ? <StudentAccountDetails id={id} student={student} canEdit={owner && student.manageable}
      canToggle={editable && student.manageable} close={close} onChange={onChange} refresh={overview.retry}/>
      : <LoadState error={overview.error} retry={overview.retry}/>}
  </Overlay>;
}

function StudentAccountDetails({id,student,canEdit,canToggle,close,onChange,refresh}: {
  id:string;student:Student;canEdit:boolean;canToggle:boolean;close:()=>void;onChange:(message:string)=>void;refresh:()=>void;
}) {
  const [command,setCommand] = useState<'edit'|'access'|'purge'>();
  const [firstName,setFirstName] = useState(student.firstName);
  const [lastName,setLastName] = useState(student.lastName);
  const [reason,setReason] = useState('');
  const [confirmUsername,setConfirmUsername] = useState('');
  const name = student.firstName+' '+student.lastName;
  const toggleLabel = student.active?'غیرفعال‌سازی حساب':'فعال‌سازی حساب';

  return <div className="cc-stack">
    <dl className="cc-details">
      <div><dt>نام و نام خانوادگی</dt><dd>{name}</dd></div>
      <div><dt>نام کاربری</dt><dd><bdi>{student.username}</bdi></dd></div>
      {student.studentNumber!==undefined&&<div><dt>شمارهٔ دانشجویی</dt><dd><bdi>{student.studentNumber??'ثبت نشده'}</bdi></dd></div>}
      <div><dt>وضعیت حساب</dt><dd>{student.active?'فعال':student.approved?'غیرفعال':'تأیید نشده'}</dd></div>
      <div><dt>تلگرام</dt><dd>{student.linked?'متصل':'جدا'}</dd></div>
      {student.approvedAt&&<div><dt>زمان تأیید</dt><dd>{times.format(new Date(student.approvedAt))}</dd></div>}
    </dl>
    {!command && <div className="cc-actions">
      {canEdit&&<button className="cc-button" type="button" onClick={()=>setCommand('edit')}>ویرایش اطلاعات</button>}
      {canToggle&&<button className="cc-button" type="button" onClick={()=>{setReason('');setCommand('access');}}>{toggleLabel}</button>}
      {canEdit&&<button className="cc-button cc-danger" type="button" onClick={()=>{setConfirmUsername('');setCommand('purge');}}>حذف کامل حساب</button>}
    </div>}
    {command==='edit'&&<ActionBox title="ویرایش اطلاعات دانشجو" label="ذخیرهٔ تغییرات" onCancel={()=>setCommand(undefined)} onConfirm={async()=>{
      await api({action:'account:student-edit',id,firstName,lastName,
        expectedFirstName:student.firstName,expectedLastName:student.lastName});
      onChange('اطلاعات دانشجو ذخیره شد.');setCommand(undefined);refresh();
    }}>
      <label>نام<input value={firstName} required maxLength={80} onChange={event=>setFirstName(event.target.value)}/></label>
      <label>نام خانوادگی<input value={lastName} required maxLength={80} onChange={event=>setLastName(event.target.value)}/></label>
    </ActionBox>}
    {command==='access'&&<ActionBox title={toggleLabel} label={toggleLabel} onCancel={()=>setCommand(undefined)} onConfirm={async()=>{
      const result = await api<{delivery:string;outcome:string}>({action:student.active?'account:disable':'account:enable',id,reason});
      onChange((result.outcome==='unchanged'?'حساب همین وضعیت را دارد.':'وضعیت حساب ثبت شد.')+
        (result.delivery==='failed'?' ارسال اعلان تلگرام ناموفق بود.':result.delivery==='sent'?' اعلان تلگرام ارسال شد.':''));
      setCommand(undefined);refresh();
    }}>
      {student.active&&<label>علت غیرفعال‌سازی<textarea value={reason} required maxLength={600} onChange={event=>setReason(event.target.value)}/></label>}
    </ActionBox>}
    {command==='purge'&&<ActionBox title="حذف دائمی حساب دانشجو" label="حذف دائمی" danger onCancel={()=>setCommand(undefined)} onConfirm={async()=>{
      if (confirmUsername.trim()!==student.username) throw Error('نام کاربری واردشده با این حساب مطابقت ندارد.');
      await api({action:'account:student-purge',id,confirmUsername});onChange('حساب دانشجو و داده‌های وابستهٔ آن حذف شدند.');close();
    }}>
      <p>حساب و داده‌های وابستهٔ «{name}» برای همیشه از پلتفرم حذف می‌شوند.</p>
      <label>برای تأیید، نام کاربری <bdi>{student.username}</bdi> را وارد کنید.
        <input dir="ltr" value={confirmUsername} autoComplete="off" required maxLength={32} onChange={event=>setConfirmUsername(event.target.value)}/></label>
    </ActionBox>}
  </div>;
}
