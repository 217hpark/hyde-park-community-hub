export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g,
  c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));

export function transferForm(kiosk = false) {
  return `<form class="stack card" data-form="${kiosk ? 'kiosk' : 'restore'}">
    <label>Private pass code<input name="code" type="password" autocomplete="off" required></label>
    <button>${kiosk ? 'Check in with my pass' : 'Open existing pass'}</button></form>`;
}

export function transferCode(pass) {
  return `<details class="card"><summary>Use this pass on another device</summary>
    <label>Private pass code<input readonly value="${escapeHtml(pass.id + '.' + pass.token)}"></label>
    <small>Anyone with this code can manage the party. Share only with your party or the check-in kiosk.</small></details>`;
}

export const education = `<section class="card"><h2>Before your first round</h2>
  <h3>Book your room</h3><p>For a regular visit, choose Lethbridge in AllBooked. Select a private room and duration in 15-minute increments. Hyde Park has eight private rooms and is open 24/7. Choose an available room at $28 per hour.</p>
  <h3>Access the facility</h3><p>For a regular booking, the access link sent by text and email activates ten minutes before the start. Use it at the door. This event demo pass works only in the preview.</p>
  <h3>Play the simulator</h3><p>The simulator starts automatically for a regular booking. At the event, ask staff to show you where to tee up and how to select your activity. Follow Warm Up, Par 5, Longest Drive and Nearest to the Pin in order.</p></section>`;

export function eventStation(registrations) {
  const people = registrations.filter(r => ['checked-in','assigned','departed'].includes(r.status)).flatMap(r => r.people);
  const select = '<label>Passport<select name="person">' + people.map(p => '<option>'+escapeHtml(p.id)+'</option>').join('') + '</select></label>';
  return `<section class="card stack"><h2>Event station</h2>
    ${people.length ? `<form class="stack" data-form="score">${select}<label>Challenge<select name="activity"><option>Longest Drive</option><option>Nearest to the Pin</option></select></label>
    <label>Distance (<span data-score-unit>yards</span>)<input type="number" min="0" max="10000" step="any" name="distance" required></label><button>Record score</button></form>
    <form class="stack" data-form="reward">${select}<button>Issue completed passport reward</button></form>` : ''}
    <form class="stack" data-form="announce"><label>Display announcement<input name="message" maxlength="160" required></label><button>Post to event display</button></form>
    <p>Draw entries are voluntary. Previous winners are excluded from subsequent draws.</p>
    <button data-action="draw">Draw one fictional prize winner</button></section>`;
}

export function drawControls(r) {
  if(r.status==='registered')return '<section class="card"><h3>Prize draw</h3><p>Check in to enter a passport in the fictional draw.</p></section>';
  if (!['checked-in','assigned','departed'].includes(r.status)) return '';
  return '<section class="card"><h3>Fictional prize draw</h3>' + r.people.map(p =>
    `<p>${escapeHtml(p.id)} · ${p.entered ? 'Entered' : `<button data-action="enter-draw" data-person="${escapeHtml(p.id)}">Enter this passport</button>`}${p.reward ? ' · Reward issued' : ''}</p>`
  ).join('') + '</section>';
}

const challengeInfo = [
  {name:'Longest Drive', rule:'Longest verified drive wins.', unit:'yd', scale:1},
  {name:'Nearest to the Pin', rule:'Closest verified shot wins.', unit:'in', scale:36}
];

function distanceLabel(distance,challenge) {
  return (distance*challenge.scale).toLocaleString('en-CA',{maximumFractionDigits:2})+' '+challenge.unit;
}

export function scoreboards(scores, ownPeople=[]) {
  const known = new Set(ownPeople.map(p=>p.id));
  return '<div class="boards">' + challengeInfo.map(c=>{
    const results = scores.filter(s=>s.activity===c.name);
    let rank=0;
    const rows=results.map((s,i)=>{
      if (!i || s.distance!==results[i-1].distance) rank=i+1;
      const measured=distanceLabel(s.distance,c);
      return `<tr><td>${rank}</td><th scope="row">${escapeHtml(s.person)}${known.has(s.person)?' · You':''}</th><td>${measured}</td></tr>`;
    }).join('');
    return `<article class="card scoreboard"><h2>${c.name}</h2><p>${c.rule}</p>${rows
      ? '<table aria-label="'+c.name+' standings"><thead><tr><th>Rank</th><th>Passport</th><th>Distance</th></tr></thead><tbody>'+rows+'</tbody></table>'
      : '<p class="muted">Waiting for the first verified score.</p>'}</article>`;
  }).join('')+'</div>';
}

export function eventNews(board) {
  return `<section class="card"><h2>Event announcements</h2>${board.announcements.length
    ? '<ul>'+board.announcements.map(text=>'<li>'+escapeHtml(text)+'</li>').join('')+'</ul>'
    : '<p>Staff updates will appear here during the event.</p>'}</section>`;
}

export function winners(board) {
  return `<section class="card"><h2>Prize draw winners</h2>${board.winners.length
    ? '<ol>'+board.winners.map(id=>'<li>'+escapeHtml(id)+'</li>').join('')+'</ol>'
    : '<p>The first draw is still to come.</p>'}</section>`;
}

export function displayBoard(model) {
  return '<section class="hero"><div class="eyebrow">Grand Opening · Live display</div><h1>Lethbridge plays here.</h1></section>'
    +scoreboards(model.scores)+eventNews(model)+winners(model);
}

export const guestPages = [
  ['home','Event hub'], ['visit','My visit'], ['passport','My passport'],
  ['leaderboard','Leaderboard'], ['rewards','Rewards & draw'], ['guide','First visit guide']
];

export function hubHero(title,caption,eyebrow='Grand Opening · January 16 & 17, 2027') {
  return `<section class="hero"><div class="eyebrow">${eyebrow}</div><h1 tabindex="-1">${title}</h1><p>${caption}</p></section>`;
}

export function homeView(board,registration) {
  const links=[
    ['visit',registration?'Manage my visit':'Reserve my visit',registration?'Check in and choose your tee time.':'Choose a complimentary arrival window.'],
    ['passport','Golf passport',registration?registration.people.length+' individual passport'+(registration.people.length===1?'':'s')+' in your party.':'See the six stamps you can collect.'],
    ['leaderboard','Challenge leaderboard','Find the longest drive and closest shot.'],
    ['rewards','Rewards & prize draw','Check reward progress and draw results.']
  ];
  const leaders=challengeInfo.map(c=>{
    const top=board.scores.find(s=>s.activity===c.name);
    return `<div><small>${c.name}</small><strong>${top?distanceLabel(top.distance,c):'—'}</strong><span>${top?escapeHtml(top.person):'Awaiting first score'}</span></div>`;
  }).join('');
  return hubHero('Your golf. Your time.','Complimentary Grand Opening · 112 13 St N, Lethbridge')
    +'<div class="hub-links">'+links.map(([id,title,desc])=>`<a class="hub-link" href="#${id}"><strong>${title} <span aria-hidden="true">↗</span></strong><small>${desc}</small></a>`).join('')+'</div>'
    +'<section class="card"><h2>Leading scores</h2><div class="leading-pair">'+leaders+'</div><a href="#leaderboard">See full standings</a></section>'
    +eventNews(board)+'<section class="card"><h2>Your golf journey</h2><ol class="journey-steps"><li>Warm Up</li><li>Par 5</li><li>Longest Drive</li><li>Nearest to the Pin</li></ol><a href="#guide">Explore the first visit guide</a></section>'
    +'<section class="card"><h2>Regular visits</h2><p>$28 per private room per hour · Open 24/7 · Eight rooms · Book in 15-minute increments.</p></section>';
}

export function rewardProgress(registration) {
  if(!registration)return '<section class="card"><h2>Completion reward</h2><p>Collect all six passport stamps, then visit the staff station. Each guest can enter the fictional prize draw after check-in.</p><a href="#passport">Explore the passport</a></section>';
  return '<section class="card"><h2>Completion rewards</h2>'+registration.people.map(p=>{
    const status=p.reward?'Issued':p.stamps.length===6?'Ready to collect at the staff station':(6-p.stamps.length)+' stamps to go';
    return `<p><strong>${escapeHtml(p.id)}</strong> · ${status}</p>`;
  }).join('')+'</section>';
}
