// Local demonstration only. Never use as a production booking database.
import {defaults,capacity,planJourney,canJoin} from './engine.mjs';
export const demoConfig={...defaults,days:['2027-01-16','2027-01-17'],open:660,close:1140,arrivalStarts:[660,780,900],grid:15,orientation:10,waitTarget:30,guestLimit:24};
const copy=x=>JSON.parse(JSON.stringify(x));
const fail=message=>{throw Error(message)};
const integer=n=>Number.isInteger(n);
export function createState(config=demoConfig){
 capacity(config);
 if(!Array.isArray(config.days)||!config.days.length||new Set(config.days).size!==config.days.length||!integer(config.open)||!integer(config.close)||config.open>=config.close||!integer(config.grid)||config.grid<1||!integer(config.orientation)||config.orientation<0||!integer(config.waitTarget)||config.waitTarget<0||!integer(config.guestLimit)||config.guestLimit<1||!Array.isArray(config.arrivalStarts)||!config.arrivalStarts.length||config.arrivalStarts.some((x,i)=>!integer(x)||x<config.open||x+config.windowMinutes>config.close||(i>0&&x<config.arrivalStarts[i-1]+config.windowMinutes)))fail('Invalid event configuration');
 return {config:copy(config),nextId:1,registrations:[],groups:[]};
}
export function windowUsage(s,day,windowStart){
 const q=capacity(s.config);
 const active=s.registrations.filter(r=>r.day===day&&r.windowStart===windowStart&&!['cancelled','no-show'].includes(r.status));
 const credits=source=>active.filter(r=>r.source===source).reduce((a,r)=>a+r.credits,0);
 const advance=credits('advance'),walkIn=credits('walk-in'),guests=active.reduce((a,r)=>a+r.size,0);
 return {advance,walkIn,guests,advanceLeft:Math.max(0,q.advance-advance),walkInLeft:Math.max(0,q.walkIn-walkIn),guestsLeft:Math.max(0,s.config.guestLimit-guests)};
}
export function register(s,{day,windowStart,size,preference,source='advance',splitConsent=false,label='Demo guest'}){
 const c=s.config;
 if(!c.days.includes(day)||!c.arrivalStarts.includes(windowStart)||!integer(size)||size<1||size>8||!['private','social','flexible'].includes(preference)||!['advance','walk-in'].includes(source))fail('Invalid registration');
 if(size>c.maxGroup&&!splitConsent)fail('Larger parties must agree to split');
 const credits=Math.ceil(size/c.maxGroup),u=windowUsage(s,day,windowStart);
 if(credits>(source==='advance'?u.advanceLeft:u.walkInLeft)||size>u.guestsLeft)fail('Arrival window capacity reached');
 const n=copy(s),id='R'+n.nextId++;
 n.registrations.push({id,day,windowStart,size,preference,source,splitConsent,label:String(label).slice(0,60),credits,status:'registered',checkedInAt:null,groupIds:[],people:Array.from({length:size},(_,i)=>({id:id+'-P'+(i+1),stamps:[]}))});
 return {state:n,id};
}
function getReg(s,id){return s.registrations.find(r=>r.id===id)||fail('Registration not found')}
export function checkIn(s,id,now){
 const r=getReg(s,id);
 if(r.status!=='registered')fail('Registration is not awaiting check-in');
 if(!integer(now)||now<r.windowStart||now>=r.windowStart+s.config.windowMinutes)fail('Check-in is outside the arrival window; ask staff for assistance');
 const n=copy(s),rr=getReg(n,id);rr.status='checked-in';rr.checkedInAt=now;return n;
}
function modes(r){return r.preference==='flexible'?['private','social']:[r.preference]}
function reservationsForDay(s,day){return s.groups.filter(g=>g.day===day).flatMap(g=>g.plan)}
function buildNew(s,r,start,mode){
 const occupied=reservationsForDay(s,r.day),plans=[];
 let left=r.size;
 while(left>0){
 const size=Math.min(left,s.config.maxGroup);
 const plan=planJourney({start,close:s.config.close,occupied:occupied.concat(plans.flatMap(p=>p.plan)),config:s.config});
 if(!plan)return null;
 plans.push({size,plan,private:mode==='private'});left-=size;
 }
 return plans;
}
export function teeOptions(s,id,now,{includeLater=false}={}){
 const r=getReg(s,id),c=s.config;
 if(r.status!=='checked-in'||!integer(now)||now<r.checkedInAt||now>=c.close)return [];
 const earliest=Math.max(now,r.checkedInAt+c.orientation),limit=includeLater?c.close:now+c.waitTarget;
 const out=[];
 for(let start=Math.ceil(earliest/c.grid)*c.grid;start<=limit&&start<c.close;start+=c.grid){
 for(const mode of modes(r)){
 if(mode==='social'&&r.size<=c.maxGroup){
 for(const g of s.groups.filter(g=>g.day===r.day&&g.start===start&&canJoin(g,{size:r.size,socialConsent:true},c.maxGroup)))out.push({key:'join:'+g.id,mode,start,groupId:g.id,open:c.maxGroup-g.size,wait:start-now});
 }
 const plans=buildNew(s,r,start,mode);
 if(plans)out.push({key:'new:'+mode+':'+start,mode,start,open:mode==='private'?0:plans.length*c.maxGroup-r.size,wait:start-now});
 }
 }
 return out;
}
export function confirmTee(s,id,key,now){
 const r=getReg(s,id),option=teeOptions(s,id,now,{includeLater:true}).find(o=>o.key===key);
 if(!option)fail('Tee time is no longer available or check-in is required');
 const n=copy(s),rr=getReg(n,id);
 if(option.groupId){
 const g=n.groups.find(x=>x.id===option.groupId);
 g.size+=r.size;g.members.push({registrationId:id,personIds:rr.people.map(p=>p.id)});rr.groupIds=[g.id];
 }else{
 const plans=buildNew(n,rr,option.start,option.mode);
 let offset=0;
 for(const p of plans){
 const gid='G'+n.nextId++;
 n.groups.push({id:gid,day:rr.day,start:option.start,size:p.size,private:p.private,socialConsent:!p.private,plan:p.plan,members:[{registrationId:id,personIds:rr.people.slice(offset,offset+p.size).map(p=>p.id)}]});
 rr.groupIds.push(gid);offset+=p.size;
 }
 }
 rr.status='assigned';return n;
}
export function cancel(s,id,now){
 const r=getReg(s,id);
 if(!['registered','checked-in','assigned'].includes(r.status))fail('Cannot cancel this registration');
 if(r.status==='assigned'&&(!integer(now)||s.groups.some(g=>r.groupIds.includes(g.id)&&now>=g.start)))fail('A started journey needs staff assistance');
 const n=copy(s),rr=getReg(n,id);rr.status='cancelled';
 for(const g of n.groups.filter(g=>rr.groupIds.includes(g.id))){
 g.members=g.members.filter(m=>m.registrationId!==id);g.size=g.members.reduce((a,m)=>a+m.personIds.length,0);
 }
 n.groups=n.groups.filter(g=>g.size>0);rr.groupIds=[];return n;
}
export function markNoShow(s,id,now){
 const r=getReg(s,id);
 if(r.status!=='registered'||!integer(now)||now<r.windowStart+s.config.windowMinutes)fail('No-show can only be released after the arrival window');
 const n=copy(s);getReg(n,id).status='no-show';return n;
}
export const missions=['Booking','Access','Warm Up','Par 5','Longest Drive','Nearest to the Pin'];
export function stamp(s,id,personId,mission){
 const n=copy(s),r=getReg(n,id),p=r.people.find(x=>x.id===personId);
 if(!p||!['checked-in','assigned'].includes(r.status)||!missions.includes(mission))fail('Invalid passport action');
 if(missions.indexOf(mission)>=2&&r.status!=='assigned')fail('Tee time required for golf activities');
 if(!p.stamps.includes(mission)){
 if(mission==='Par 5'&&!p.stamps.includes('Warm Up')||mission==='Longest Drive'&&!p.stamps.includes('Par 5')||mission==='Nearest to the Pin'&&!p.stamps.includes('Longest Drive'))fail('Complete prior golf stage first');
 p.stamps.push(mission);
 }
 return n;
}
