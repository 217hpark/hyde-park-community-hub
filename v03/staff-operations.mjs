import {attendance} from './attendance.mjs';
import {capacity} from './engine.mjs';
import {windowUsage, arrivalForecast} from './event.mjs';
import {forecastQueue, configure, simulate} from './planner.mjs';

function settingsForm(config) {
  const number = (name, label, value, min, max) =>
    `<label>${label}<input name="${name}" type="number" value="${value}" min="${min}" max="${max}" required></label>`;
  return `<details class="card"><summary>Capacity settings and scenario planner</summary>
    <form class="stack" data-form="settings"><div class="grid">
    ${number('open', 'Opening minute after midnight', config.open, 0, 1439)}
    ${number('close', 'Closing minute after midnight', config.close, 1, 1440)}
    ${config.stages.map((s,i) => number('rooms'+i,s.name+' rooms',s.rooms.length,1,8)
                              + number('minutes'+i,s.name+' minutes',s.minutes,5,120)).join('')}
    ${number('orientation','Orientation minutes',config.orientation,0,60)}
    ${number('transition','Transition minutes',config.transition,0,30)}
    ${number('waitTarget','Target wait (minutes)',config.waitTarget,0,120)}
    ${number('utilization','Room utilization (%)',Math.round(config.utilization*100),1,100)}
    ${number('advanceShare','Advance share (%)',Math.round(config.advanceShare*100),0,100)}
    ${number('guestLimit','Guest places per window',config.guestLimit,1,200)}</div>
    ${[1,2,4,8].map(size=>number('count'+size,'Number of '+size+'-guest parties',size===1?6:0,0,20)).join('')}
    ${number('spread','Minutes between arrivals',0,0,119)}
    <label class="row"><input type="checkbox" name="carry"> Include existing room bookings for the selected day</label>
    <label>Scenario mode<select name="mode"><option>private</option><option>social</option><option>flexible</option></select></label>
    <button value="simulate">Forecast scenario</button><output role="status"></output>
    <button class="secondary" value="apply">Apply settings to empty event</button></form></details>`;
}

export function settings(data) {
  const n = name => Number(data.get(name));
  return {open:n('open'), close:n('close'), roomCounts:[0,1,2].map(i=>n('rooms'+i)),
    stageMinutes:[0,1,2].map(i=>n('minutes'+i)), transition:n('transition'), orientation:n('orientation'),
    waitTarget:n('waitTarget'), utilization:n('utilization')/100, advanceShare:n('advanceShare')/100, guestLimit:n('guestLimit')};
}

export function scenario(data, snapshot) {
  const {config, clock} = snapshot;
  const draft = configure(config, settings(data));
  if(data.has('carry') && JSON.stringify(draft.stages)!==JSON.stringify(config.stages))throw Error('Keep room assignments and durations unchanged to include current bookings.');
  const sizes=[1,2,4,8].flatMap(size => Array(Number(data.get('count'+size))).fill(size));
  const parties=sizes.map((size,i)=>({arrival:draft.open+i*Number(data.get('spread')),size,preference:data.get('mode'),splitConsent:true}));
  const occupied=data.has('carry')?eventGroups(snapshot.registrations):[];
  const {summary} = simulate(draft, parties, {occupied,day:clock.day});
  return `${summary.served} parties served · ${summary.unserved} unserved · longest wait ${summary.maxWait ?? '—'} min`;
}

function eventGroups(registrations) {
  const groups = new Map();
  for (const r of registrations) for (const g of r.groups) groups.set(g.id, {
    ...g, private:g.mode==='private', socialConsent:g.mode==='social', members:[]
  });
  return [...groups.values()];
}

export function staffOperations(snapshot, time) {
  const {config, clock, registrations} = snapshot;
  const state = {config, registrations, groups:eventGroups(registrations), nextId:registrations.length + 1,
    releasedAdvance:snapshot.released.map(windowStart=>({day:clock.day, windowStart}))};
  const counts = attendance(state,clock.day,clock.minute);
  const queue = forecastQueue(state,clock.day,clock.minute);
  const windows = config.arrivalStarts.map(start=>{
    const usage = windowUsage(state,clock.day,start);
    const forecast = arrivalForecast(state,clock.day,start);
    const active = start<=clock.minute && clock.minute<start+config.windowMinutes;
    return `<article><h3>${time(start)}–${time(start+config.windowMinutes)}</h3>
      <p>${usage.advanceLeft} advance · ${usage.walkInLeft} walk-in · ${usage.guestsLeft} guest places left</p>
      <small>Expected guests by half-hour: ${forecast.buckets.map(b=>b.guests).join(' / ')} · ${forecast.flexibleGuests} flexible</small>
      ${active && !usage.released ? `<button data-action="release" data-start="${start}">Release unused advance places</button>` : ''}</article>`;
  }).join('');
  return `<section class="card stack"><h2>Arrival desk</h2><p>${counts.present} guests present · ${counts.departed} guests departed</p><div class="grid">${windows}</div>
    <p>${capacity(config).groups} group places per window. Walk-in wait target: ${config.waitTarget} minutes.</p>
    <form class="stack" data-form="walk-in"><label>Walk-in party size<input type="number" min="1" max="8" value="1" name="size" required></label>
    <label>Playing preference<select name="preference"><option>private</option><option>social</option><option>flexible</option></select></label>
    <label class="row"><input type="checkbox" name="split"> The party agrees to split into parallel groups.</label>
    <button>Admit walk-in</button></form><button class="secondary" data-action="no-shows">Mark expired registrations as no-shows</button>
    <h3>Waiting parties</h3>${queue.map(p=>`<p>${p.id} · ${p.start===null?'No remaining start':time(p.start)+' · '+p.wait+' min estimated wait'}</p>`).join('')||'<p>Queue clear.</p>'}
    </section>${settingsForm(config)}`;
}
