import {staffOperations, settings, scenario} from './staff-operations.mjs';
import {escapeHtml as esc, transferForm, transferCode, education, eventStation, drawControls, displayBoard, scoreboards, winners, guestPages, hubHero, homeView, rewardProgress} from './event-views.mjs';
const app=document.querySelector('#app');
const role=document.body.dataset.role;
const PASS_KEY='hyde-park-v03-shared-pass';
const CLIENT_KEY='hyde-park-v03-client';
const STAFF_KEY='hyde-park-v03-staff';
const missions=['Booking','Access','Warm Up','Par 5','Longest Drive','Nearest to the Pin'];
let message='',loading=false,model=null,options=[],optionRegistration=null;
const time=minute=>String(Math.floor(minute/60)%12||12)+':'+String(minute%60).padStart(2,'0')+(minute<720?' AM':' PM');
const dayName=day=>day==='2027-01-16'?'Saturday, January 16':'Sunday, January 17';
let walkInPass=null, polling=false, dirty=false, generation=0;
const shortDay=day=>new Intl.DateTimeFormat('en-CA',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));
const key=()=>crypto.randomUUID();
const clientId=()=>{let id=localStorage.getItem(CLIENT_KEY);if(!id){id=crypto.randomUUID();localStorage.setItem(CLIENT_KEY,id)}return id};
const pass=()=>{try{return JSON.parse(localStorage.getItem(PASS_KEY)||'null')}catch{return null}};
const staffToken=()=>sessionStorage.getItem(STAFF_KEY)||'';
async function api(path,{method='GET',token='',staff=false,body,key:idempotencyKey}={}){
 const headers={'Accept':'application/json','X-Client-ID':clientId()};
 if(body!==undefined)headers['Content-Type']='application/json';
 if(token)headers.Authorization='Bearer '+token;
 if(staff)headers['X-Staff-Request']='1';
 let pending;
 if(idempotencyKey){
   pending='hyde-pending-'+role+':'+path+':'+JSON.stringify(body);
   headers['Idempotency-Key']=sessionStorage.getItem(pending)||idempotencyKey;
   sessionStorage.setItem(pending,headers['Idempotency-Key']);
 }
 const response=await fetch(path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
 const data=await response.json();
 if(pending && response.status<500)sessionStorage.removeItem(pending);
 if(!response.ok)throw Object.assign(Error(data.error?.message||'Request failed'),{status:response.status});
 return data;
}
function hero(admin=false){return `<section class="hero"><div class="eyebrow">${admin?'Staff operations · shared backend':'Grand Opening · January 16 & 17, 2027'}</div><h1>${admin?'Reservation Control Centre':'Your first round is on us.'}</h1><p>${admin?'Arrival desk, room schedule and passports':'Your golf. Your time.'}</p>${admin?'':'<strong>Complimentary Grand Opening visit</strong><p>112 13 St N · Lethbridge, Alberta</p>'}</section>`}
function shell(content){dirty=false;app.innerHTML=`<div class="notice">Restricted preview · Fictional guests only.</div>${message?`<div role="status" class="error">${esc(message)}</div>`:''}${loading?'<div class="notice">Updating…</div>':''}${content}`}
function guestRegistration(config){
 const windows=config.days.flatMap(day=>config.arrivalStarts.map(start=>`<option value="${day}|${start}">${shortDay(day)} · ${time(start)}–${time(start+config.windowMinutes)}</option>`)).join('');
 return `<section class="card"><h2>Reserve your complimentary visit</h2><p>Choose a two-hour arrival window. Your exact tee time becomes available only after check-in.</p><form data-form="register" class="stack"><label>Arrival window<select name="window">${windows}</select></label><label>Estimated arrival<select name="estimate"><option value="">I’m flexible</option><option value="0">Near the start</option><option value="30">30 minutes after opening</option><option value="60">60 minutes after opening</option><option value="90">90 minutes after opening</option></select></label><div class="grid"><label>Party size<select name="size">${Array.from({length:8},(_,i)=>`<option>${i+1}</option>`).join('')}</select></label><label>Playing preference<select name="preference"><option value="private">Keep it private</option><option value="social">Join other golfers</option><option value="flexible">Either is fine</option></select></label></div><label class="row"><input name="split" type="checkbox"> For a party larger than four, I agree to split into parallel groups.</label><button>Reserve my arrival window · FREE</button><small>No name, email, payment or real customer information is collected.</small></form></section>`;
}
function passport(registration){return registration.people.map(person=>`<div class="card"><strong>${esc(person.id)}</strong> <small>${person.stamps.length}/6</small><progress class="stamp-progress" max="6" value="${person.stamps.length}" aria-label="Passport stamps collected"></progress><div class="grid">${missions.map(mission=>`<div class="mission ${person.stamps.includes(mission)?'done':''}">${person.stamps.includes(mission)?'✓':'○'} ${esc(mission)}</div>`).join('')}</div></div>`).join('')}
function journey(registration){return registration.groups.map(group=>`<div class="card"><strong>${time(group.start)} · ${group.mode==='private'?'Private':'Social'}</strong><p class="muted">${group.size} golfers · Your passports: ${group.passports.map(esc).join(', ')}</p>${group.plan.map(stage=>`<div class="row space"><span>${esc(stage.stage)}${stage.stage==='Combined Challenges'?' · Longest Drive & Nearest to the Pin':''}</span><small>Room ${stage.room} · ${time(stage.start)}–${time(stage.end)}</small></div>`).join('')}</div>`).join('')}
function guestPass(snapshot){
 const registration=snapshot.registration;
 let actions='';
 if(registration.status==='registered')actions='<button data-action="check-in">Check in now</button>';
 if(registration.status==='checked-in')actions=`<h3>Live tee sheet</h3><p class="muted">Private groups never accept strangers. Social choices are optional.</p>${options.length?options.map(option=>`<div class="card row space"><div><strong>${time(option.start)} · ${option.mode==='private'?'Private':option.groupId?'Join open social group':'Start social group'}</strong><br><small>${option.wait} min until start${option.groupId?` · ${option.open} open places`:''}</small></div><button data-action="tee" data-key="${esc(option.key)}">Select</button></div>`).join(''):'<p class="notice">No available start. Ask staff for assistance.</p>'}`;
 if(['assigned','departed'].includes(registration.status))actions=`<h3>${registration.status==='departed'?'Visit summary':'Your Golf Journey'}</h3>${journey(registration)}`;
 return `<section class="card stack"><div class="row space"><div><div class="eyebrow">Digital Golf Passport</div><h2>${esc(registration.id)}</h2></div><span class="pill">${esc(registration.status)}</span></div><p>${dayName(registration.day)} · arrival ${time(registration.windowStart)}–${time(registration.windowStart+snapshot.config.windowMinutes)}</p>${actions}${['registered','checked-in','assigned'].includes(registration.status)?'<button class="secondary" data-action="cancel">Cancel reservation</button>':''}<h3>Individual passports</h3>${passport(registration)}<a href="#rewards">View reward progress</a></section>`;
}
async function readGuest(){
 const saved=pass();
 if(saved){
   const path='/api/v1/registrations/'+encodeURIComponent(saved.id);
   try{
     const snapshot=await api(path+'/snapshot',{token:saved.token});
     const choices=snapshot.registration.status==='checked-in' ? (await api(path+'/tee-options',{token:saved.token})).options : [];
     return {snapshot,choices};
   }catch(error){if(error.status!==403)throw error}
 }
 return {snapshot:await api('/api/v1/config'),choices:[],invalid:saved};
}
function renderGuest(){
 const id=location.hash.slice(1);
 const route=guestPages.some(([key])=>key===id)?id:'home';
 const r=model.registration, saved=pass(), board=model.board;
 const nav='<nav class="guest-menu" aria-label="Community Hub">'+guestPages.map(([key,title])=>
   `<a href="#${key}"${key===route?' aria-current="page"':''}>${title}</a>`).join('')+'</nav>';
 let content;
 switch(route){
   case 'visit':
     content=hubHero('My visit','Reserve an arrival window, check in and select your tee time.')
       +(r?guestPass(model):guestRegistration(model.config)+transferForm());
     break;
   case 'passport':
     content=hubHero('My golf passport','One passport per golfer. Staff verify your stamps as you go.');
     if(r && saved)content+=guestPass(model)+drawControls(r)+transferCode(saved)+'<button class="secondary" data-action="forget">Close pass on this device</button>';
     else content+='<section class="card"><h2>Sample passport</h2><p>Here is a golfer partway through the event.</p>'+passport({people:[{id:'Example golfer',stamps:missions.slice(0,3)}]})+'<a href="#visit">Reserve a visit to start your own passport</a></section>'+transferForm();
     break;
   case 'leaderboard':
     content=hubHero('Challenge leaderboard','Best verified score per golfer, across Grand Opening Weekend.')+scoreboards(board.scores,r?.people)+'<a href="./display.html">Open the live event display</a>';
     break;
   case 'rewards':
     content=hubHero('Rewards &amp; prize draw','Complete your passport and track the fictional draw.')
       +rewardProgress(r)+(r?drawControls(r):'')+winners(board);
     break;
   case 'guide':
     content=hubHero('First visit guide','Lethbridge plays here.')+education;
     break;
   default: content=homeView(board,r);
 }
 shell(nav+content);
}
function staffLogin(){return hero(true)+'<section class="card"><h2>Staff authorization</h2><p>Enter the temporary token printed by the local development server. It is kept only in this browser tab.</p><form data-form="staff-login" class="stack"><label>Local staff token<input name="token" type="password" autocomplete="off" required></label><button>Open staff controls</button></form></section>'}
function clockForm(snapshot){return `<section class="card"><form data-form="clock" class="clock"><label>Event day<select name="day">${snapshot.config.days.map(day=>`<option value="${day}" ${day===snapshot.clock.day?'selected':''}>${shortDay(day)}</option>`).join('')}</select></label><label>Server demo time<input name="minute" type="time" value="${String(Math.floor(snapshot.clock.minute/60)).padStart(2,'0')}:${String(snapshot.clock.minute%60).padStart(2,'0')}" required></label><button>Set trusted demo clock</button><button class="secondary" type="button" data-action="staff-logout">Lock staff controls</button></form></section>`}
function staffRegistration(registration){
 const actions=[];
 if(registration.status==='registered' && registration.windowStart+model.config.windowMinutes<=model.clock.minute)actions.push('<button data-action="late-check-in">Review late check-in</button>');
 else if(registration.status==='registered')actions.push('<button data-action="staff-check-in">Check in</button>');
 if(registration.status==='checked-in')actions.push('<button data-action="load-options">Choose tee time</button>');
 if(['checked-in','assigned'].includes(registration.status))actions.push('<button class="secondary" data-action="checkout">Check out</button>');
 const choices=registration.status==='checked-in'&&optionRegistration===registration.id?`<div class="tee-choices">${options.map(option=>`<button class="secondary" data-action="staff-tee" data-key="${esc(option.key)}">${time(option.start)} · ${option.groupId?'Join social':option.mode}</button>`).join('')||'<span>No feasible starts</span>'}</div>`:'';
 const stamps=registration.status==='departed'?passport(registration):['checked-in','assigned'].includes(registration.status)?registration.people.map(person=>`<div class="card"><strong>${esc(person.id)}</strong><div class="tee-choices">${missions.map(mission=>person.stamps.includes(mission)?`<span class="pill">✓ ${esc(mission)}</span>`:`<button class="secondary" data-action="stamp" data-person="${esc(person.id)}" data-mission="${esc(mission)}">${esc(mission)}</button>`).join('')}</div></div>`).join(''):'';
 return `<article class="card stack" data-registration="${esc(registration.id)}"><div class="row space"><strong>${esc(registration.id)} · ${registration.size} guest${registration.size===1?'':'s'} · ${esc(registration.preference)}</strong><span class="pill">${esc(registration.status)}</span></div><p>${dayName(registration.day)} · ${time(registration.windowStart)}–${time(registration.windowStart+model.config.windowMinutes)}</p><div class="row">${actions.join('')}</div>${choices}${stamps}</article>`;
}
function renderAdmin(){
 if(!staffToken()){shell(staffLogin());return}
 const snapshot=model;
 const dayRegistrations=snapshot.registrations.filter(item=>item.day===snapshot.clock.day);
 if(location.hash==='#station'){
   const attendees=dayRegistrations.filter(r=>['checked-in','assigned','departed'].includes(r.status));
   return shell(hubHero('Activity &amp; reward station','Verify individual passport stamps and record competition results.','Staff operations')
     +'<a href="#desk">Return to the arrival desk</a>'+eventStation(attendees)
     +'<section><h2>Attendee passports</h2>'+(attendees.map(staffRegistration).join('')||'<p>No checked-in parties yet.</p>')+'</section>'
     +'<button class="secondary" data-action="staff-logout">Lock staff controls</button>');
 }
 const schedule=snapshot.roomReservations.filter(item=>item.day===snapshot.clock.day).map(item=>`<tr><td>${time(item.start)}–${time(item.end)}</td><td>${item.room}</td><td>${esc(item.stage)}</td><td>${esc(item.group_id)}</td></tr>`).join('');
 shell(hero(true)+'<a class="station-link" href="#station">Open activity &amp; reward station</a>'+clockForm(snapshot)+(walkInPass?'<section class="card"><h2>Walk-in pass</h2><p>Estimated wait: '+walkInPass.wait+' minutes.</p>'+transferCode(walkInPass)+'<button data-action="dismiss-pass">Finish pass handover</button></section>':'')+staffOperations(snapshot,time)+eventStation(dayRegistrations)+`<div class="grid"><div class="card"><small>Server revision</small><div class="metric">${snapshot.revision}</div></div><div class="card"><small>Registrations today</small><div class="metric">${dayRegistrations.length}</div></div><div class="card"><small>Checked in / assigned</small><div class="metric">${dayRegistrations.filter(item=>['checked-in','assigned'].includes(item.status)).length}</div></div><div class="card"><small>Audit records</small><div class="metric">${snapshot.audit.length}</div></div></div><section><h2>Guest queue</h2><button class="secondary" data-action="export-register">Export fictional guest register (CSV)</button>${dayRegistrations.map(staffRegistration).join('')||'<div class="card">No fictional registrations.</div>'}</section><section class="card"><h2>Room schedule</h2><div class="table-wrap"><table><thead><tr><th>Time</th><th>Room</th><th>Activity</th><th>Group</th></tr></thead><tbody>${schedule||'<tr><td colspan="4">No assigned journeys.</td></tr>'}</tbody></table></div></section><section class="card"><h2>Audit log</h2><div class="table-wrap"><table><thead><tr><th>Server time</th><th>Actor</th><th>Action</th><th>Target</th></tr></thead><tbody>${snapshot.audit.slice(0,15).map(item=>`<tr><td>${esc(item.occurred_at)}</td><td>${esc(item.role)}</td><td>${esc(item.action)}</td><td>${esc(item.target||'—')}</td></tr>`).join('')}</tbody></table></div></section>`)}
async function update(work){
 if(loading)return;
 const form=document.activeElement?.closest('form');
 const recoverable=form && ['register','settings','clock','walk-in','score','announce','reward'].includes(form.dataset.form);
 const previous=recoverable?new FormData(form):null;
 generation++;loading=true;message='';let failed=false;
 try{await work()}catch(error){failed=true;message=error.message}
 try{await refresh()}catch(error){message=error.message;if(error.status===401){sessionStorage.removeItem(STAFF_KEY);model=null;walkInPass=null}}
 loading=false; render();
 if(failed && previous){
   const replacement=app.querySelector('form[data-form="'+form.dataset.form+'"]');
   for(const field of replacement?.elements||[]){
     if(field.type==='checkbox')field.checked=previous.has(field.name);
     else if(previous.has(field.name))field.value=previous.get(field.name);
   }
   if(replacement?.closest('details'))replacement.closest('details').open=true;
   dirty=true;
 }
}
async function refresh(current=()=>true){
 if(role==='guest'){
   const [{snapshot,choices,invalid},board]=await Promise.all([readGuest(),api('/api/v1/display')]);
   if(!current())return;
   if(invalid){localStorage.removeItem(PASS_KEY);message='This saved pass is unavailable. Open a current pass or register below.'}
   model={...snapshot,board,revision:Math.min(snapshot.revision,board.revision)};options=choices;
 }else if(role==='display'||(role==='admin'&&staffToken())){
   const result=role==='display'?await api('/api/v1/display'):await api('/api/v1/staff/snapshot',{token:staffToken()});
   if(current())model=result;
 }
}
function render(){
 if(role==='kiosk')return shell('<section class="hero"><h1>Check-in kiosk</h1><p>Enter your party’s private pass code during your arrival window. Choose a tee time on your own device after check-in.</p></section>'+transferForm(true)+'<a href="./admin.html#desk">Staff walk-in desk</a>');
 if(role==='admin' && !staffToken())return renderAdmin();
 if(!model)return shell('<section class="card"><h1>Connection unavailable</h1><button data-action="retry">Reconnect</button></section>');
 if(role==='display')return shell(displayBoard(model));
 if(role==='guest')return renderGuest();
 renderAdmin()
}
function staffCommand(action,body={}){
 return api('/api/v1/staff/'+action,{method:'POST',token:staffToken(),key:key(),body});
}
function readCode(data){
 const [id,token,...rest]=String(data.get('code')).trim().split('.');
 if(!/^R[0-9]+$/.test(id)||!token||rest.length)throw Error('Enter the complete private pass code.');
 return {id,token};
}
app.addEventListener('submit',event=>{event.preventDefault();const form=event.target,data=new FormData(form);
 const kind=form.dataset.form;
 if(kind==='restore'||kind==='kiosk')update(async()=>{
   const {id,token}=readCode(data);
   if(kind==='restore'){
     await api('/api/v1/registrations/'+id+'/snapshot',{token});localStorage.setItem(PASS_KEY,JSON.stringify({id,token}));location.hash='passport';
   }else{
     await api('/api/v1/registrations/'+id+'/check-in',{method:'POST',token,key:key(),body:{}});
     message='Checked in. Choose your tee time on your own device.';
   }
 });
 if(kind==='settings' && event.submitter?.value==='simulate'){
   try{form.querySelector('output').textContent=scenario(data,model)}catch(error){form.querySelector('output').textContent=error.message}
 }
 if(kind==='settings' && event.submitter?.value==='apply' && confirm('Apply these settings to the empty event?'))update(()=>staffCommand('settings',settings(data)));
 if(kind==='walk-in')update(async()=>{
   const result=await staffCommand(kind,{size:Number(data.get('size')),preference:data.get('preference'),splitConsent:data.has('split')});
   walkInPass={id:result.registration.id,token:result.guestToken,wait:result.wait};
 });
 if(['reward','announce','score'].includes(kind))update(async()=>{
   const body=Object.fromEntries(data);
   if(kind==='score')body.distance=Number(body.distance)/(body.activity==='Nearest to the Pin'?36:1);
   await staffCommand(kind,body); message='Saved to the shared event.';
 });
 if(form.dataset.form==='register')update(async()=>{const [day,start]=String(data.get('window')).split('|');const offset=data.get('estimate');const result=await api('/api/v1/registrations',{method:'POST',key:key(),body:{day,windowStart:Number(start),estimatedArrival:offset===''?null:Number(start)+Number(offset),size:Number(data.get('size')),preference:String(data.get('preference')),splitConsent:data.has('split')},});localStorage.setItem(PASS_KEY,JSON.stringify({id:result.registration.id,token:result.guestToken}));location.hash='passport';});
 if(form.dataset.form==='staff-login')update(async()=>{
   const token=String(data.get('token'));
   model=await api('/api/v1/staff/snapshot',{token});sessionStorage.setItem(STAFF_KEY,token)
 })
 if(form.dataset.form==='clock')update(async()=>{const [hours,minutes]=String(data.get('minute')).split(':').map(Number);await api('/api/v1/staff/clock',{method:'POST',token:staffToken(),key:key(),body:{day:String(data.get('day')),minute:hours*60+minutes}})})
});
app.addEventListener('click',event=>{const button=event.target.closest('button[data-action]');if(!button)return;const action=button.dataset.action;const saved=pass();const registration=button.closest('[data-registration]')?.dataset.registration;
 if(action==='export-register' && role==='admin' && staffToken() && model?.registrations){
   const fields=['id','day','windowStart','size','preference','source','status'];
   const csv=[fields,...model.registrations.map(r=>fields.map(f=>r[f]))].map(row=>row.join(',')).join('\r\n');
   const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
   const link=document.createElement('a');link.href=url;link.download='hyde-park-fictional-register.csv';link.click();
   setTimeout(()=>URL.revokeObjectURL(url),1000);return;
 }
 if(action==='retry')return update(async()=>{});
 if(action==='forget' && confirm('Close this pass on this device? Keep your private pass code to open it again.')){localStorage.removeItem(PASS_KEY);location.hash='visit';return update(async()=>{})}
 if(action==='dismiss-pass'){walkInPass=null;render();return}
 if(action==='release' && confirm('Close advance registration for this window and release unused credits?'))return update(()=>staffCommand('release',{windowStart:Number(button.dataset.start)}));
 if(action==='no-shows' && confirm('Mark all expired, unarrived parties for today as no-shows?'))return update(()=>staffCommand('no-shows'));
 if(action==='late-check-in' && confirm('Move this late party into the current arrival window?'))return update(()=>staffCommand(action,{id:registration}));
 if(action==='draw' && confirm('Draw one winner from the opted-in fictional passports?'))return update(async()=>{const r=await staffCommand('draw');message='Winner: '+r.winner});
 if(action==='enter-draw')return update(()=>api('/api/v1/registrations/'+saved.id+'/enter-draw',{method:'POST',token:saved.token,key:key(),body:{person:button.dataset.person}}));
 if(action==='staff-logout'){generation++;sessionStorage.removeItem(STAFF_KEY);model=null;options=[];walkInPass=null;optionRegistration=null;message='';render();return}
 if(action==='check-in')update(()=>api(`/api/v1/registrations/${saved.id}/check-in`,{method:'POST',token:saved.token,key:key(),body:{}}));
 if(action==='tee')update(()=>api(`/api/v1/registrations/${saved.id}/tee`,{method:'POST',token:saved.token,key:key(),body:{optionKey:button.dataset.key}}));
 if(action==='cancel'&&confirm('Cancel this fictional reservation and release its capacity?'))update(()=>api(`/api/v1/registrations/${saved.id}/cancel`,{method:'POST',token:saved.token,key:key(),body:{}}));
 if(action==='staff-check-in')update(()=>api(`/api/v1/staff/registrations/${registration}/check-in`,{method:'POST',token:staffToken(),key:key(),body:{}}));
 if(action==='load-options')update(async()=>{options=(await api(`/api/v1/registrations/${registration}/tee-options`,{token:staffToken(),staff:true})).options;optionRegistration=registration});
 if(action==='staff-tee'&&confirm('Confirm this exact tee time and playing mode with the guest?'))update(async()=>{await api(`/api/v1/registrations/${registration}/tee`,{method:'POST',token:staffToken(),staff:true,key:key(),body:{optionKey:button.dataset.key}});optionRegistration=null;options=[]});
 if(action==='stamp')update(()=>api(`/api/v1/staff/registrations/${registration}/stamp`,{method:'POST',token:staffToken(),key:key(),body:{participantId:button.dataset.person,mission:button.dataset.mission}}));
 if(action==='checkout'&&confirm('Confirm this entire fictional party has left?'))update(()=>api(`/api/v1/staff/registrations/${registration}/checkout`,{method:'POST',token:staffToken(),key:key(),body:{}}));
});
window.addEventListener('hashchange',()=>{
 if(loading||!model)return;
 message='';render();
 app.querySelector('h1')?.focus({preventScroll:true});
 window.scrollTo(0,0);
});
app.addEventListener('change',event=>{
 const field=event.target;
 if(field.name==='activity' && field.form?.dataset.form==='score'){
   field.form.querySelector('[data-score-unit]').textContent=field.value==='Nearest to the Pin'?'inches':'yards';
   field.form.elements.distance.value='';
 }
});
app.addEventListener('input',()=>{dirty=true});
await update(async()=>{});
setInterval(async()=>{
 if(polling||role==='kiosk'||(role==='admin'&&!staffToken()))return;
 const start=generation;
 const current=()=>start===generation && !loading && !dirty && !app.querySelector('details[open]') && !document.activeElement?.matches('input,select');
 if(!current())return;
 polling=true;
 try{
   const {revision}=await api('/api/v1/config');
   if(revision!==model?.revision && current()){
     await refresh(current);
     if(current())render();
   }
 }catch(error){if(error.status===401 && role==='admin' && current()){sessionStorage.removeItem(STAFF_KEY);walkInPass=null;model=null;render()}}
 finally{polling=false}
},1500);
