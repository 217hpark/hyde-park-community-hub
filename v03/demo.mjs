import {capacity} from './engine.mjs';
import {createState,register,windowUsage,checkIn,teeOptions,confirmTee,cancel,markNoShow,missions,stamp} from './event.mjs';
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
function admin(d){
 const s=d.state,c=s.config,q=capacity(c),regs=s.registrations.filter(r=>r.day===d.day),groups=s.groups.filter(g=>g.day===d.day);
 const metrics=[['Registered guests',regs.filter(r=>!['cancelled','no-show'].includes(r.status)).reduce((a,r)=>a+r.size,0)],['Checked in / assigned',regs.filter(r=>['checked-in','assigned'].includes(r.status)).reduce((a,r)=>a+r.size,0)],['Awaiting tee time',regs.filter(r=>r.status==='checked-in').length],['Assigned groups',groups.length]];
 const windows=c.arrivalStarts.map(w=>{const u=windowUsage(s,d.day,w);return '<tr><td>'+time(w)+'–'+time(w+c.windowMinutes)+'</td><td>'+u.advance+' / '+q.advance+'</td><td>'+u.walkIn+' / '+q.walkIn+'</td><td>'+u.guests+' / '+c.guestLimit+'</td></tr>'}).join('');
 const queue=regs.map(r=>'<tr><td>'+esc(regLabel(r))+'<br><small>'+esc(r.source)+'</small></td><td>'+time(r.windowStart)+'</td><td>'+esc(r.status)+'</td><td>'+ (r.status==='registered'?btn('checkin','Check in','data-id="'+esc(r.id)+'"')+' '+btn('no-show','No-show','data-id="'+esc(r.id)+'"',true):'')+(['registered','checked-in','assigned'].includes(r.status)?btn('cancel','Cancel','data-id="'+esc(r.id)+'"',true):'')+'</td></tr>').join('');
 const schedule=groups.flatMap(g=>g.plan.map(p=>({...p,g}))).sort((a,b)=>a.start-b.start||a.room-b.room).map(p=>'<tr><td>'+time(p.start)+'–'+time(p.end)+'</td><td>'+p.room+'</td><td>'+esc(p.stage)+'</td><td>'+esc(p.g.id)+' · '+p.g.size+' · '+(p.g.private?'Private':'Social')+'</td></tr>').join('');
 const passport=regs.filter(r=>['checked-in','assigned'].includes(r.status)).flatMap(r=>r.people.map(p=>'<div class="card stack"><strong>'+esc(p.id)+' · '+p.stamps.length+'/6</strong><div class="row">'+missions.map(m=>p.stamps.includes(m)?'<span class="pill">✓ '+esc(m)+'</span>':btn('stamp',m,'data-id="'+esc(r.id)+'" data-person="'+esc(p.id)+'" data-mission="'+esc(m)+'"',true)).join('')+'</div></div>')).join('');
 const waiting=regs.filter(r=>r.status==='checked-in').map(r=>{const o=teeOptions(s,r.id,d.now,{includeLater:true})[0];return '<div class="row space"><strong>'+esc(regLabel(r))+'</strong><span>'+(o?'Earliest '+time(o.start)+' · '+o.wait+' min':'No feasible start')+'</span></div>'}).join('');
 return '<section class="hero"><div class="eyebrow">Staff demo · not authenticated</div><h1>Reservation Control Centre</h1><p>'+dayName(d.day)+' · '+time(d.now)+'</p></section><div class="grid">'+metrics.map(([k,v])=>'<div class="card"><small>'+k+'</small><div class="metric">'+v+'</div></div>').join('')+'</div><section class="card"><h2>Capacity assumptions</h2><p>'+q.groups+' group journeys per two-hour window · '+q.throughput+' theoretical groups/hour · '+Math.round(c.utilization*100)+'% utilization.</p><p class="muted">Advance '+q.advance+' / walk-in '+q.walkIn+' group credits after integer rounding. Guest limit is a registration quota, not safe building occupancy.</p><div class="grid">'+q.rates.map(x=>'<div><strong>'+esc(x.name)+'</strong><br>'+x.groupsPerHour.toFixed(1)+' groups/hour</div>').join('')+'</div></section><section class="card"><h2>Arrival windows</h2><div class="table-wrap"><table><thead><tr><th>Window</th><th>Advance credits</th><th>Walk-in credits</th><th>Guests</th></tr></thead><tbody>'+windows+'</tbody></table></div></section><section class="card"><h2>Guest queue</h2><div class="table-wrap"><table><thead><tr><th>Party</th><th>Arrival window</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+ (queue||'<tr><td colspan="4">No fictional registrations.</td></tr>')+'</tbody></table></div><hr><h3>Waiting for a tee time</h3>'+(waiting||'<p class="muted">No waiting groups.</p>')+'</section><section class="card"><h2>Room schedule</h2><div class="table-wrap"><table><thead><tr><th>Time</th><th>Room</th><th>Activity</th><th>Group</th></tr></thead><tbody>'+(schedule||'<tr><td colspan="4">No assigned journeys.</td></tr>')+'</tbody></table></div></section><section class="card"><h2>Staff passport verification</h2><div class="stack">'+(passport||'<p class="muted">Check in a participant to verify missions.</p>')+'</div></section>';
}
function render(){const d=read();app.innerHTML='<div class="notice">Development preview only. No real reservation, email, payment or staff authentication. Data is local to this browser.</div>'+(message?'<div role="status" class="error">'+esc(message)+'</div>':'')+clock(d)+(role==='admin'?admin(d):guest(d))}
function update(fn){try{const d=read();fn(d);write(d);message=''}catch(e){message=e.message}render()}
app.addEventListener('submit',e=>{e.preventDefault();const f=e.target,data=new FormData(f);update(d=>{
 if(f.dataset.form==='clock'){d.day=String(data.get('day'));const [h,m]=String(data.get('clock')).split(':').map(Number);d.now=h*60+m}
 if(f.dataset.form==='register'){const r=register(d.state,{day:d.day,windowStart:Number(data.get('window')),size:Number(data.get('size')),preference:String(data.get('preference')),source:String(data.get('source')),splitConsent:data.has('split')});d.state=r.state;d.active=r.id}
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
