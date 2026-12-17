// Demo attendance tracking; not a building occupancy or safety certification.
export function attendance(s,day,now){
 const regs=s.registrations.filter(r=>r.day===day);
 const present=regs.filter(r=>Number.isInteger(r.checkedInAt)&&r.checkedInAt<=now&&(r.departedAt==null?['checked-in','assigned'].includes(r.status):r.departedAt>now));
 return {present:present.reduce((a,r)=>a+r.size,0),parties:present.length,departed:regs.filter(r=>r.departedAt!=null&&r.departedAt<=now).reduce((a,r)=>a+r.size,0),limit:s.config.occupancyLimit??null};
}
export function depart(s,id,now){
 const r=s.registrations.find(r=>r.id===id);
 if(!r||!['checked-in','assigned'].includes(r.status)||r.departedAt!=null||!Number.isInteger(now)||now<r.checkedInAt||now>s.config.close)throw Error('Invalid departure');
 const groups=s.groups.filter(g=>r.groupIds.includes(g.id));
 if(groups.some(g=>g.plan.some(p=>p.end>now)))throw Error('Journey still scheduled; ask staff to resolve before checkout');
 const n=JSON.parse(JSON.stringify(s));const rr=n.registrations.find(r=>r.id===id);rr.departedAt=now;rr.status='departed';return n;
}
