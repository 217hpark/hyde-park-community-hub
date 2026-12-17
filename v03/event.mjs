// Local demonstration only. Never use as a production booking database.
import {defaults,capacity,planJourney,canJoin} from './engine.mjs';
export const demoConfig={...defaults,days:['2027-01-16','2027-01-17'],open:660,close:1140,arrivalStarts:[660,780,900],grid:15,orientation:10,waitTarget:30,guestLimit:24};
const copy=x=>JSON.parse(JSON.stringify(x));
const fail=message=>{throw Error(message)};
const integer=n=>Number.isInteger(n);
export function createState(config=demoConfig){
 capacity(config);
 if(!Array.isArray(config.days)||!config.days.length||new Set(config.days).size!==config.days.length||!integer(config.open)||!integer(config.close)||config.open>=config.close||!integer(config.grid)||config.grid<1||!integer(config.orientation)||config.orientation<0||!integer(config.waitTarget)||config.waitTarget<0||!integer(config.guestLimit)||config.guestLimit<1||!Array.isArray(config.arrivalStarts)||!config.arrivalStarts.length||config.arrivalStarts.some((x,i)=>!integer(x)||x<config.open||x+config.windowMinutes>config.close||(i>0&&x<config.arrivalStarts[i-1]+config.windowMinutes)))fail('Invalid event configuration');
 return {config:copy(config),nextId:1,registrations:[],groups:[],releasedAdvance:[]};
}
export function windowUsage(s,day,windowStart){
 const q=capacity(s.config);
 const active=s.registrations.filter(r=>r.day===day&&r.windowStart===windowStart&&!['cancelled','no-show'].includes(r.status));
 const credits=source=>active.filter(r=>r.source===source).reduce((a,r)=>a+r.credits,0);
 const advance=credits('advance'),walkIn=credits('walk-in'),guests=active.reduce((a,r)=>a+r.size,0);
 const released=(s.releasedAdvance||[]).some(x=>x.day===day&&x.windowStart===windowStart);
 const walkInLimit=released?q.groups-advance:q.walkIn;
 return {advance,walkIn,guests,released,walkInLimit,advanceLeft:released?0:Math.max(0,q.advance-advance),walkInLeft:Math.max(0,walkInLimit-walkIn),guestsLeft:Math.max(0,s.config.guestLimit-guests)};
}
// Close new advance registration only for an active window; existing bookings remain protected.
export function releaseAdvance(s,day,windowStart,now){
 const c=s.config;
 if(!c.days.includes(day)||!c.arrivalStarts.includes(windowStart)||!integer(now)||now<windowStart||now>=windowStart+c.windowMinutes)fail('Release is only available during the active arrival window');
 if(windowUsage(s,day,windowStart).released)return s;
 const n=copy(s);(n.releasedAdvance??=[]).push({day,windowStart,at:now});return n;
}
export function expireNoShows(s,day,now){
 if(!s.config.days.includes(day)||!integer(now)||now<s.config.open||now>s.config.close)fail('Invalid no-show review time');
 const n=copy(s);
 for(const r of n.registrations)if(r.day===day&&r.status==='registered'&&now>=r.windowStart+s.config.windowMinutes)r.status='no-show';
 return n;
}
export function register(s,{day,windowStart,size,preference,source='advance',splitConsent=false,label='Demo guest',estimatedArrival=null}){
 const c=s.config;
 if(!c.days.includes(day)||!c.arrivalStarts.includes(windowStart)||!integer(size)||size<1||size>8||!['private','social','flexible'].includes(preference)||!['advance','walk-in'].includes(source))fail('Invalid registration');
 if(estimatedArrival!==null&&(!integer(estimatedArrival)||estimatedArrival<windowStart||estimatedArrival>=windowStart+c.windowMinutes))fail('Estimated arrival must be inside your arrival window');
 if(size>c.maxGroup&&!splitConsent)fail('Larger parties must agree to split');
 const credits=Math.ceil(size/c.maxGroup),u=windowUsage(s,day,windowStart);
 if(credits>(source==='advance'?u.advanceLeft:u.walkInLeft)||size>u.guestsLeft)fail('Arrival window capacity reached');
 const n=copy(s),id='R'+n.nextId++;
 n.registrations.push({id,day,windowStart,estimatedArrival,size,preference,source,splitConsent,label:String(label).slice(0,60),credits,status:'registered',checkedInAt:null,groupIds:[],people:Array.from({length:size},(_,i)=>({id:id+'-P'+(i+1),stamps:[]}))});
 return {state:n,id};
}
function getReg(s,id){return s.registrations.find(r=>r.id===id)||fail('Registration not found')}
export function checkIn(s,id,now){
 const r=getReg(s,id);
 if(r.status!=='registered')fail('Registration is not awaiting check-in');
 if(!integer(now)||now<r.windowStart||now>=r.windowStart+s.config.windowMinutes)fail('Check-in is outside the arrival window; ask staff for assistance');
 const n=copy(s),rr=getReg(n,id);rr.status='checked-in';rr.checkedInAt=now;return n;
}
// Staff may move a late, still-registered party only into an active window with spare capacity.
export function lateCheckIn(s,id,now){
 const r=getReg(s,id),c=s.config;
 if(r.status!=='registered'||!integer(now)||now<r.windowStart+c.windowMinutes)fail('Only late, unarrived parties can use this action');
 const target=c.arrivalStarts.find(w=>w<=now&&now<w+c.windowMinutes);
 if(target===undefined)fail('No active arrival window; offer another visit');
 const u=windowUsage(s,r.day,target);
 if(r.credits>(r.source==='advance'?u.advanceLeft:u.walkInLeft)||r.size>u.guestsLeft)fail('Current arrival window is full; offer another visit');
 const n=copy(s),rr=getReg(n,id);
 rr.originalWindowStart=rr.originalWindowStart??rr.windowStart;rr.windowStart=target;rr.estimatedArrival=null;
 const checked=checkIn(n,id,now);
 if(!teeOptions(checked,id,now,{includeLater:true}).length)fail('No feasible remaining journey; offer another visit');
 return checked;
}
// A planner draft is never applied over existing registrations, even cancelled ones.
export function applyConfig(s,config){
 if(s.registrations.length||s.groups.length||s.releasedAdvance?.length)fail('Reset fictional registrations before applying new event settings');
 return createState(config);
}
// Forecast estimated arrival counts, keeping flexible arrivals separate rather than guessing.
export function arrivalForecast(s,day,windowStart){
 if(!s.config.days.includes(day)||!s.config.arrivalStarts.includes(windowStart))fail('Invalid forecast window');
 const buckets=Array.from({length:Math.ceil(s.config.windowMinutes/30)},(_,i)=>({start:windowStart+i*30,guests:0,parties:0}));
 let flexibleGuests=0,flexibleParties=0;
 for(const r of s.registrations.filter(r=>r.day===day&&r.windowStart===windowStart&&r.status==='registered')){
  if(r.estimatedArrival==null){flexibleGuests+=r.size;flexibleParties++;continue}
  const b=buckets[Math.floor((r.estimatedArrival-windowStart)/30)];if(b){b.guests+=r.size;b.parties++}
 }
 return {buckets,flexibleGuests,flexibleParties};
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
 if(r.checkedInAt!=null&&(!integer(now)||now<r.checkedInAt||now>s.config.close))fail('Invalid cancellation time');
 const n=copy(s),rr=getReg(n,id);rr.status='cancelled';if(rr.checkedInAt!=null)rr.departedAt=now;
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
