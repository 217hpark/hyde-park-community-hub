// Deterministic scenario planner. Forecast only; never changes registrations.
import {capacity,planJourney,canJoin} from './engine.mjs';
import {createState,teeOptions,confirmTee,register,checkIn} from './event.mjs';
const clone=x=>JSON.parse(JSON.stringify(x));
export function configure(base,settings){
 const c=clone(base);
 const {open,close,roomCounts,stageMinutes,transition,orientation,waitTarget,utilization,advanceShare,guestLimit}=settings;
 Object.assign(c,{open,close,transition,orientation,waitTarget,utilization,advanceShare,guestLimit});
 if(!Array.isArray(roomCounts)||roomCounts.length!==3||roomCounts.some(n=>!Number.isInteger(n)||n<1)||roomCounts.reduce((a,b)=>a+b,0)>c.rooms||!Array.isArray(stageMinutes)||stageMinutes.length!==3||stageMinutes.some(n=>!Number.isInteger(n)||n<5)||!Number.isInteger(open)||!Number.isInteger(close)||open<0||close>1440||!Number.isInteger(guestLimit)||guestLimit<1)throw Error('Invalid room or time settings');
 let room=1;c.stages=c.stages.map((s,i)=>({...s,minutes:stageMinutes[i],rooms:Array.from({length:roomCounts[i]},()=>room++)}));
 // Keep full arrival windows only when a guest arriving at the end could still finish.
 const length=stageMinutes.reduce((a,b)=>a+b,0)+transition*2;
 c.arrivalStarts=[];
 for(let w=open;w+c.windowMinutes<=close;w+=c.windowMinutes){
 const last=Math.ceil((w+c.windowMinutes-1+orientation)/c.grid)*c.grid;
 if(last+length<=close)c.arrivalStarts.push(w);
 }
 return createState(c).config;
}
const choose=opts=>opts.slice().sort((a,b)=>a.start-b.start||Number(!a.groupId)-Number(!b.groupId)||Number(a.mode==='social')-Number(b.mode==='social'))[0];
export function forecastQueue(state,day,now){
 let s=clone(state);const rows=[];
 const queue=s.registrations.filter(r=>r.day===day&&r.status==='checked-in').sort((a,b)=>a.checkedInAt-b.checkedInAt||Number(a.source==='walk-in')-Number(b.source==='walk-in')||Number(a.id.slice(1))-Number(b.id.slice(1)));
 for(const r of queue){
 const o=choose(teeOptions(s,r.id,now,{includeLater:true}));
 if(o)s=confirmTee(s,r.id,o.key,now);
 rows.push({id:r.id,size:r.size,start:o?.start??null,wait:o?.start==null?null:o.start-r.checkedInAt,remaining:o?.wait??null,mode:o?.mode??null});
 }
 return rows;
}
export function simulate(config,parties,{occupied=[],day=config.days[0]}={}){
 createState(config);
 if(!Array.isArray(parties)||parties.length>200)throw Error('Too many scenario parties');
 const groups=clone(occupied.filter(g=>g.day===day));const rows=[];
 let next=1;
 for(const p of parties.map((p,i)=>({...p,index:i})).sort((a,b)=>a.arrival-b.arrival||a.index-b.index)){
 if(!Number.isInteger(p.arrival)||p.arrival<config.open||p.arrival>=config.close||!Number.isInteger(p.size)||p.size<1||p.size>8||!['private','social','flexible'].includes(p.preference)||p.size>config.maxGroup&&!p.splitConsent)throw Error('Invalid scenario party');
 let result=null;
 const modes=p.preference==='flexible'?['private','social']:[p.preference];
 for(let start=Math.ceil((p.arrival+config.orientation)/config.grid)*config.grid;start<config.close&&!result;start+=config.grid){
 const join=modes.includes('social')&&p.size<=config.maxGroup&&groups.find(g=>g.start===start&&canJoin(g,{size:p.size,socialConsent:true},config.maxGroup));
 if(join){join.size+=p.size;result={start,mode:'social',joined:true};break}
 // Prefer private if a flexible party has no earlier open group to join.
 const plans=[];let left=p.size;
 while(left>0){
 const plan=planJourney({start,close:config.close,config,occupied:groups.flatMap(g=>g.plan).concat(plans.flatMap(g=>g.plan))});
 if(!plan)break;
 const size=Math.min(left,config.maxGroup);plans.push({day,id:'S'+next++,start,size,private:modes[0]==='private',socialConsent:modes[0]==='social',plan});left-=size;
 }
 if(left===0){groups.push(...plans);result={start,mode:modes[0],joined:false}}
 }
 rows.push({party:p.index+1,arrival:p.arrival,size:p.size,preference:p.preference,start:result?.start??null,wait:result?result.start-p.arrival:null,mode:result?.mode??null,joined:result?.joined??false});
 }
 const served=rows.filter(r=>r.start!==null),waits=served.map(r=>r.wait);
 return {rows,groups,summary:{parties:rows.length,guests:rows.reduce((a,r)=>a+r.size,0),served:served.length,unserved:rows.length-served.length,overTarget:served.filter(r=>r.wait>config.waitTarget).length,averageWait:waits.length?waits.reduce((a,b)=>a+b,0)/waits.length:null,maxWait:waits.length?Math.max(...waits):null}};
}

// Local admission: reject without mutation when capacity or forecast target is exceeded.
export function admitWalkIn(state,{day,size,preference,splitConsent=false},now){
 const c=state.config;
 if(!Number.isInteger(now)||!c.days.includes(day))throw Error('Invalid walk-in arrival');
 const windowStart=c.arrivalStarts.find(w=>w<=now&&now<w+c.windowMinutes);
 if(windowStart===undefined)throw Error('No active arrival window. Offer another visit.');
 const r=register(state,{day,windowStart,size,preference,splitConsent,source:'walk-in',estimatedArrival:now});
 const checked=checkIn(r.state,r.id,now);
 const before=forecastQueue(state,day,now),after=forecastQueue(checked,day,now);
 const row=after.find(x=>x.id===r.id);
 if(!row||row.start===null)throw Error('No feasible remaining journey. Offer another visit.');
 if(row.wait>c.waitTarget)throw Error('Forecast wait '+row.wait+' min exceeds the '+c.waitTarget+' min target. Offer a later return; no registration created.');
 if(before.some(b=>b.start!==null&&after.some(a=>a.id===b.id&&(a.start===null||a.start>b.start))))throw Error('Walk-in would delay an existing waiting party.');
 return {state:checked,id:r.id,forecast:row};
}
