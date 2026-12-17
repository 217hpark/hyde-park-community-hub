// Hyde Park V0.3 — deterministic planning engine, not a production booking service.
export const defaults={rooms:8,windowMinutes:120,utilization:.8,advanceShare:.8,maxGroup:4,stages:[{name:"Warm Up",rooms:[1,2],minutes:15},{name:"Par 5",rooms:[3,4,5,6],minutes:30},{name:"Combined Challenges",rooms:[7,8],minutes:30}],transition:5};
export function capacity(c=defaults){
 if(!Number.isInteger(c.rooms)||c.rooms<1||!Array.isArray(c.stages)||!c.stages.length||!Number.isInteger(c.maxGroup)||c.maxGroup<1||!Number.isFinite(c.transition)||c.transition<0)throw Error("Invalid configuration");
 const ids=c.stages.flatMap(s=>s.rooms);
 if(new Set(ids).size!==ids.length||ids.some(r=>!Number.isInteger(r)||r<1||r>c.rooms)||c.stages.some(s=>!s.rooms.length||!Number.isFinite(s.minutes)||s.minutes<=0)||!(c.utilization>0&&c.utilization<=1)||!(c.advanceShare>=0&&c.advanceShare<=1)||!(c.windowMinutes>0))throw Error("Invalid configuration");
 const rates=c.stages.map(s=>({name:s.name,groupsPerHour:60*s.rooms.length/s.minutes}));
 const throughput=Math.min(...rates.map(s=>s.groupsPerHour));
 const groups=Math.floor(throughput*c.windowMinutes/60*c.utilization);
 const advance=Math.floor(groups*c.advanceShare);
 return {rates,throughput,groups,advance,walkIn:groups-advance};
}
export function planJourney({start,close,occupied=[],config=defaults}){
 capacity(config);
 if(!Number.isFinite(start)||!Number.isFinite(close)||start>=close)return null;
 let time=start;const plan=[];
 for(const stage of config.stages){
 const end=time+stage.minutes;
 if(end>close)return null;
 const room=stage.rooms.find(r=>!occupied.concat(plan).some(b=>b.room===r&&b.start<end&&time<b.end));
 if(room===undefined)return null;
 plan.push({stage:stage.name,room,start:time,end});time=end+config.transition;
 }
 return plan;
}
export function canJoin(group,party,maxGroup=4){
 return Number.isInteger(group.size)&&group.size>0&&Number.isInteger(party.size)&&party.size>0&&group.size+party.size<=maxGroup&&!group.private&&group.socialConsent===true&&party.socialConsent===true;
}
