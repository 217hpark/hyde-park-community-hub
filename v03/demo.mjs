import {capacity} from './engine.mjs';
import {createState,register,windowUsage,checkIn,teeOptions,confirmTee,cancel,markNoShow,missions,stamp} from './event.mjs';
import {configure,simulate,forecastQueue} from './planner.mjs';
const KEY='hyde-park-v03-demo-1';
const app=document.querySelector('#app'),role=document.body.dataset.role;
const fresh=()=>({state:createState(),day:'2027-01-16',now:780,active:null});
let memory=fresh(),message='';
function read(){try{const raw=localStorage.getItem(KEY);return raw?JSON.parse(raw):memory}catch{return memory}}
function write(data){memory=data;try{localStorage.setItem(KEY,JSON.stringify(data))}catch{}}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=n=>String(Math.floor(n/60)%12||12)+':'+String(n%60).padStart(2,'0')+(n<720?' AM':' PM');
const hhmm=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const dayName=d=>d.endsWith('16')?'Saturday, January 16':'Sunday, January 17';
const option=(v,t,selected=false)=>'<option value="'+esc(v)+'" '+(selected?'selected':'')+'>'+esc(t)+'</option>';
const btn=(action,label,attrs='',secondary=false)=>'<button type="button" data-action="'+action+'" '+attrs+' class="'+(secondary?'secondary':'')+'">'+esc(label)+'</button>';
const regLabel=r=>r.id+' · '+r.size+' guest'+(r.size===1?'':'s')+' · '+r.preference;
function clock(d){return '<section class="card"><div class="eyebrow">Demo controls · not part of the production guest experience</div><form data-form="clock" class="clock"><label>Event day<select name="day">'+d.state.config.days.map(x=>option(x,dayName(x),x===d.day)).join('')+'</select></label><label>Simulated local time<input name="clock" type="time" value="'+hhmm(d.now)+'" required></label><button>Set demo clock</button>'+btn('reset','Reset all demo data','',true)+'</form></section>'}
function guest(d){
 const s=d.state,c=s.config,r=s.registrations.find(x=>x.id===d.active);
 const windows=c.arrivalStarts.map(w=>{const u=windowUsage(s,d.day,w);return '<div class="card"><strong>'+time(w)+' – '+time(w+c.windowMinutes)+'</strong><p class="muted">'+u.advanceLeft+' advance group credits · '+u.guestsLeft+' guest places</p></div>'}).join('');
 const form='<section class="card"><h2>Reserve your free visit</h2><p>Choose a two-hour arrival window. Select your actual tee time after checking in.</p><div class="grid">'+windows+'</div><hr><form data-form="register" class="stack"><label>Arrival window<select name="window">'+c.arrivalStarts.map(w=>option(w,time(w)+' – '+time(w+c.windowMinutes))).join('')+'</select></label><div class="grid"><label>Party size<select name="size">'+Array.from({length:8},(_,i)=>option(i+1,i+1)).join('')+'</select></label><label>Playing preference<select name="preference">'+option('private','Keep it private')+option('social','Join other golfers')+option('flexible','Either is fine')+'</select></label><label>Registration type<select name="source">'+option('advance','Early registration')+option('walk-in','Walk-in demo')+'</select></label></div><label class="row"><input name="split" type="checkbox"> For a party larger than four, I agree to split into parallel groups.</label><button>Reserve my arrival window · FREE</button><small>Demo uses generated guest IDs only. No personal or payment information.</small></form></section>';
 let pass='<section class="card"><h2>My demo pass</h2><p class="muted">Create a registration to start.</p></section>';
 if(s.registrations.length){
 const chooser='<form data-form="select" class="clock"><label>Choose a fictional registration<select name="id">'+s.registrations.map(x=>option(x.id,regLabel(x),x.id===d.active)).join('')+'</select></label><button>Open pass</button></form>';
 if(r){
 const groups=s.groups.filter(g=>r.groupIds.includes(g.id));
 let actions='';
 if(r.status==='registered')actions=btn('checkin','Check in now','data-id="'+esc(r.id)+'"');
 if(r.status==='checked-in'){
 const opts=r.day===d.day?teeOptions(s,r.id,d.now,{includeLater:true}):[];
 actions='<h3>Live tee sheet</h3><p class="muted">Private groups cannot be joined. Social groups are optional. Later starts may extend beyond your arrival window.</p>'+(!opts.length?'<p class="notice">No available start at this time. Ask staff for assistance.</p>':'<div class="stack">'+opts.map(o=>'<div class="card row space"><div><strong>'+time(o.start)+' · '+(o.mode==='private'?'Private':o.groupId?'Join open group':'Start open group')+'</strong><br><small>'+o.wait+' min until start'+(o.wait>c.waitTarget?' · Later return option':'')+(o.groupId?' · '+o.open+' open places':'')+'</small></div>'+btn('tee','Select','data-id="'+esc(r.id)+'" data-key="'+esc(o.key)+'"')+'</div>').join('')+'</div>');
 }
 if(r.status==='assigned')actions='<h3>Your Golf Journey</h3>'+groups.map(g=>'<div class="card"><strong>'+time(g.start)+' · '+(g.private?'Private':'Social')+' · '+esc(g.id)+'</strong><p class="muted">'+g.size+' golfers</p>'+g.plan.map(p=>'<div class="row space"><span>'+esc(p.stage)+(p.stage==='Combined Challenges'?' · Longest Drive & Nearest to the Pin':'')+'</span><small>Room '+p.room+' · '+time(p.start)+'–'+time(p.end)+'</small></div>').join('')+'</div>').join('');
 const passports=r.people.map(p=>'<div class="card"><strong>'+esc(p.id)+'</strong> <small>'+p.stamps.length+'/6</small><div class="grid">'+missions.map(m=>'<div class="mission '+(p.stamps.includes(m)?'done':'')+'">'+(p.stamps.includes(m)?'✓ ':'○ ')+esc(m)+'</div>').join('')+'</div></div>').join('');
 pass='<section class="card stack"><h2>My demo pass</h2>'+chooser+'<hr><div class="row space"><strong>'+esc(regLabel(r))+'</strong><span class="pill">'+esc(r.status)+'</span></div><p>'+dayName(r.day)+' · '+time(r.windowStart)+'–'+time(r.windowStart+c.windowMinutes)+'</p>'+actions+(['registered','checked-in','assigned'].includes(r.status)?btn('cancel','Cancel reservation','data-id="'+esc(r.id)+'"',true):'')+'<h3>Individual Golf Passports</h3><p class="muted">Staff verify each participant’s experience.</p>'+passports+'</section>';
 }else pass='<section class="card"><h2>My demo pass</h2>'+chooser+'</section>';
 }
 return '<section class="hero"><div class="eyebrow">Grand Opening · January 16 & 17, 2027</div><h1>Your first round is on us.</h1><p>Come alone. Come together. Play your way.</p><strong>$28 per private room, per hour.</strong><p>24/7 · 8 private rooms · Flexible booking</p></section>'+form+pass+'<section class="card"><h2>Discover Hyde Park</h2><p>Try online booking, learn facility access and operate the simulator. Then warm up, play a Par 5 and enjoy Longest Drive and Nearest to the Pin.</p><small>Booking and access tutorials will be based on verified equipment and real booking screens.</small></section>';
}
function operations(d){
 const c=d.planner?.config||d.state.config,p=d.planner?.scenario||{solo:6,pairs:0,fours:0,eights:0,preference:'private',spread:0,carry:false};
 const q=capacity(c);
 const field=(name,label,value,min,max,step=1)=>'<label>'+esc(label)+'<input type="number" name="'+name+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(value)+'" required></label>';
 const parties=[...Array(p.solo).fill(1),...Array(p.pairs).fill(2),...Array(p.fours).fill(4),...Array(p.eights).fill(8)].map((size,i,a)=>({size,preference:p.preference,splitConsent:true,arrival:c.arrivalStarts[0]+Math.floor(i*p.spread/Math.max(1,a.length-1))}));
 const occupied=p.carry?d.state.groups:[];
 const f=simulate(c,parties,{occupied,day:d.day}),v=f.summary;
 const rows=f.rows.map(r=>'<tr><td>'+r.party+' · '+r.size+'</td><td>'+time(r.arrival)+'</td><td>'+(r.start===null?'No start':time(r.start))+'</td><td>'+(r.wait===null?'—':r.wait+' min')+'</td><td>'+esc(r.mode||'—')+(r.joined?' · joined':'')+'</td></tr>').join('');
 const quota=q.groups+' group credits · '+q.advance+' advance / '+q.walkIn+' walk-in';
 return '<section class="card"><div class="eyebrow">Planning only · does not change live demo bookings</div><h2>Operations Simulator</h2><p>Configure room capacity, then test simultaneous or staggered arrivals. Assumes voluntary matching and earliest feasible tee time. No actual reservations are created.</p><form data-form="planner" class="stack"><div class="grid">'+field('open','Opening time (minutes after midnight)',c.open,0,1439)+field('close','Closing time (minutes after midnight)',c.close,1,1440)+c.stages.map((s,i)=>field('rooms'+i,s.name+' rooms',s.rooms.length,1,6)+field('minutes'+i,s.name+' minutes',s.minutes,5,90,5)).join('')+field('transition','Transition minutes',c.transition,0,30)+field('orientation','Orientation minutes',c.orientation,0,60)+field('waitTarget','Target maximum wait (min)',c.waitTarget,0,120)+field('utilization','Utilization (%)',Math.round(c.utilization*100),1,100)+field('advanceShare','Advance share (%)',Math.round(c.advanceShare*100),0,100)+field('guestLimit','Guest quota per arrival window',c.guestLimit,1,100)+'</div><hr><h3>Arrival scenario</h3><div class="grid">'+field('solo','Solo parties',p.solo,0,20)+field('pairs','Two-person parties',p.pairs,0,20)+field('fours','Four-person parties',p.fours,0,20)+field('eights','Eight-person parties (split agreed)',p.eights,0,20)+field('spread','Spread arrivals over (min)',p.spread,0,119)+'<label>Playing preference<select name="preference">'+['private','social','flexible'].map(x=>option(x,x,p.preference===x)).join('')+'</select></label></div><label class="row"><input name="carry" type="checkbox" '+(p.carry?'checked':'')+'> Include existing assigned journeys for this day (room numbers unchanged).</label><button>Calculate scenario</button></form><hr><p><strong>'+esc(quota)+'</strong> per '+c.windowMinutes+' min window</p><p class="muted">Eligible windows: '+c.arrivalStarts.map(w=>time(w)+'–'+time(w+c.windowMinutes)).join(' · ')+'</p><div class="grid">'+[['Parties / guests',v.parties+' / '+v.guests],['Served / unserved',v.served+' / '+v.unserved],['Average wait',v.averageWait===null?'—':v.averageWait.toFixed(1)+' min'],['Longest wait',v.maxWait===null?'—':v.maxWait+' min'],['Beyond target',v.overTarget]].map(([k,x])=>'<div class="metric-card"><small>'+esc(k)+'</small><strong>'+esc(x)+'</strong></div>').join('')+'</div><p class="muted">Stress test may exceed registration quotas; this is not a safe occupancy model. Wait includes orientation; unserved parties are excluded from averages. Existing assigned groups are only included if selected.</p><div class="table-wrap"><table><thead><tr><th>Party / size</th><th>Arrival</th><th>Tee time</th><th>Wait</th><th>Mode</th></tr></thead><tbody>'+rows+'</tbody></table></div></section>';
}

function admin(d){
 const s=d.state,c=s.config,q=capacity(c),regs=s.registrations.filter(r=>r.day===d.day),groups=s.groups.filter(g=>g.day===d.day);
 const metrics=[['Registered guests',regs.filter(r=>!['cancelled','no-show'].includes(r.status)).reduce((a,r)=>a+r.size,0)],['Checked in / assigned',regs.filter(r=>['checked-in','assigned'].includes(r.status)).reduce((a,r)=>a+r.size,0)],['Awaiting tee time',regs.filter(r=>r.status==='checked-in').length],['Assigned groups',groups.length]];
 const windows=c.arrivalStarts.map(w=>{const u=windowUsage(s,d.day,w);return '<tr><td>'+time(w)+'–'+time(w+c.windowMinutes)+'</td><td>'+u.advance+' / '+q.advance+'</td><td>'+u.walkIn+' / '+q.walkIn+'</td><td>'+u.guests+' / '+c.guestLimit+'</td></tr>'}).join('');
 const queue=regs.map(r=>'<tr><td>'+esc(regLabel(r))+'<br><small>'+esc(r.source)+'</small></td><td>'+time(r.windowStart)+'</td><td>'+esc(r.status)+'</td><td>'+ (r.status==='registered'?btn('checkin','Check in','data-id="'+esc(r.id)+'"')+' '+btn('no-show','No-show','data-id="'+esc(r.id)+'"',true):'')+(['registered','checked-in','assigned'].includes(r.status)?btn('cancel','Cancel','data-id="'+esc(r.id)+'"',true):'')+'</td></tr>').join('');
 const schedule=groups.flatMap(g=>g.plan.map(p=>({...p,g}))).sort((a,b)=>a.start-b.start||a.room-b.room).map(p=>'<tr><td>'+time(p.start)+'–'+time(p.end)+'</td><td>'+p.room+'</td><td>'+esc(p.stage)+'</td><td>'+esc(p.g.id)+' · '+p.g.size+' · '+(p.g.private?'Private':'Social')+'</td></tr>').join('');
 const passport=regs.filter(r=>['checked-in','assigned'].includes(r.status)).flatMap(r=>r.people.map(p=>'<div class="card stack"><strong>'+esc(p.id)+' · '+p.stamps.length+'/6</strong><div class="row">'+missions.map(m=>p.stamps.includes(m)?'<span class="pill">✓ '+esc(m)+'</span>':btn('stamp',m,'data-id="'+esc(r.id)+'" data-person="'+esc(p.id)+'" data-mission="'+esc(m)+'"',true)).join('')+'</div></div>')).join('');
 const waiting=forecastQueue(s,d.day,d.now).map(x=>{const r=regs.find(r=>r.id===x.id);return '<div class="row space"><strong>'+esc(regLabel(r))+'</strong><span>'+(x.start!==null?'Forecast '+time(x.start)+' · '+x.wait+' min total wait':'No feasible start')+'</span></div>'}).join('');
 return '<section class="hero"><div class="eyebrow">Staff demo · not authenticated</div><h1>Reservation Control Centre</h1><p>'+dayName(d.day)+' · '+time(d.now)+'</p></section><div class="grid">'+metrics.map(([k,v])=>'<div class="card"><small>'+k+'</small><div class="metric">'+v+'</div></div>').join('')+'</div><section class="card"><h2>Capacity assumptions</h2><p>'+q.groups+' group journeys per two-hour window · '+q.throughput+' theoretical groups/hour · '+Math.round(c.utilization*100)+'% utilization.</p><p class="muted">Advance '+q.advance+' / walk-in '+q.walkIn+' group credits after integer rounding. Guest limit is a registration quota, not safe building occupancy.</p><div class="grid">'+q.rates.map(x=>'<div><strong>'+esc(x.name)+'</strong><br>'+x.groupsPerHour.toFixed(1)+' groups/hour</div>').join('')+'</div></section><section class="card"><h2>Arrival windows</h2><div class="table-wrap"><table><thead><tr><th>Window</th><th>Advance credits</th><th>Walk-in credits</th><th>Guests</th></tr></thead><tbody>'+windows+'</tbody></table></div></section><section class="card"><h2>Guest queue</h2><div class="table-wrap"><table><thead><tr><th>Party</th><th>Arrival window</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+ (queue||'<tr><td colspan="4">No fictional registrations.</td></tr>')+'</tbody></table></div><hr><h3>Waiting for a tee time</h3>'+(waiting||'<p class="muted">No waiting groups.</p>')+'</section><section class="card"><h2>Room schedule</h2><div class="table-wrap"><table><thead><tr><th>Time</th><th>Room</th><th>Activity</th><th>Group</th></tr></thead><tbody>'+(schedule||'<tr><td colspan="4">No assigned journeys.</td></tr>')+'</tbody></table></div></section><section class="card"><h2>Staff passport verification</h2><div class="stack">'+(passport||'<p class="muted">Check in a participant to verify missions.</p>')+'</div></section>'+operations(d);
}
function render(){const d=read();app.innerHTML='<div class="notice">Development preview only. No real reservation, email, payment or staff authentication. Data is local to this browser.</div>'+(message?'<div role="status" class="error">'+esc(message)+'</div>':'')+clock(d)+(role==='admin'?admin(d):guest(d))}
function update(fn){try{const d=read();fn(d);write(d);message=''}catch(e){message=e.message}render()}
app.addEventListener('submit',e=>{e.preventDefault();const f=e.target,data=new FormData(f);update(d=>{
 if(f.dataset.form==='clock'){d.day=String(data.get('day'));const [h,m]=String(data.get('clock')).split(':').map(Number);d.now=h*60+m}
 if(f.dataset.form==='register'){const r=register(d.state,{day:d.day,windowStart:Number(data.get('window')),size:Number(data.get('size')),preference:String(data.get('preference')),source:String(data.get('source')),splitConsent:data.has('split')});d.state=r.state;d.active=r.id}
 if(f.dataset.form==='planner'&&role==='admin'){
 const n=k=>Number(data.get(k)), config=configure(d.state.config,{open:n('open'),close:n('close'),roomCounts:[0,1,2].map(i=>n('rooms'+i)),stageMinutes:[0,1,2].map(i=>n('minutes'+i)),transition:n('transition'),orientation:n('orientation'),waitTarget:n('waitTarget'),utilization:n('utilization')/100,advanceShare:n('advanceShare')/100,guestLimit:n('guestLimit')});
 const scenario={solo:n('solo'),pairs:n('pairs'),fours:n('fours'),eights:n('eights'),spread:n('spread'),preference:String(data.get('preference')),carry:data.has('carry')};
 if([scenario.solo,scenario.pairs,scenario.fours,scenario.eights].some(x=>!Number.isInteger(x)||x<0||x>20)||!Number.isInteger(scenario.spread)||scenario.spread<0||scenario.spread>=config.windowMinutes||!['private','social','flexible'].includes(scenario.preference))throw Error('Invalid scenario');
 if(scenario.carry&&JSON.stringify(config.stages)!==JSON.stringify(d.state.config.stages))throw Error('To include existing room bookings, keep room assignments and stage durations unchanged.');
 d.planner={config,scenario};
 }
 if(f.dataset.form==='select')d.active=String(data.get('id'));
})});
app.addEventListener('click',e=>{const b=e.target.closest('button[data-action]');if(!b)return;const {action,id,key,person,mission}=b.dataset;
 if(action==='reset'&&!confirm('Reset all fictional registrations and groups in this browser?'))return;
 update(d=>{if(action==='reset'){Object.assign(d,fresh());return}
 const r=d.state.registrations.find(x=>x.id===id);if(!r)throw Error('Registration not found');
 if(r.day!==d.day)throw Error('Select the matching event day on the demo clock first');
 if(action==='checkin')d.state=checkIn(d.state,id,d.now);
 if(action==='tee')d.state=confirmTee(d.state,id,key,d.now);
 if(action==='cancel')d.state=cancel(d.state,id,d.now);
 if(action==='no-show'&&role==='admin')d.state=markNoShow(d.state,id,d.now);
 if(action==='stamp'&&role==='admin')d.state=stamp(d.state,id,person,mission);
 });
});
window.addEventListener('storage',e=>{if(e.key===KEY)render()});
render();
