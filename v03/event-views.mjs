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
    <label>Distance (yards)<input type="number" min="0" max="10000" step="any" name="distance" required></label><button>Record score</button></form>
    <form class="stack" data-form="reward">${select}<button>Issue completed passport reward</button></form>` : ''}
    <form class="stack" data-form="announce"><label>Display announcement<input name="message" maxlength="160" required></label><button>Post to event display</button></form>
    <button data-action="draw">Draw one fictional prize winner</button></section>`;
}

export function drawControls(r) {
  if (!['checked-in','assigned','departed'].includes(r.status)) return '';
  return '<section class="card"><h3>Fictional prize draw</h3>' + r.people.map(p =>
    `<p>${escapeHtml(p.id)} · ${p.entered ? 'Entered' : `<button data-action="enter-draw" data-person="${escapeHtml(p.id)}">Enter this passport</button>`}${p.reward ? ' · Reward issued' : ''}</p>`
  ).join('') + '</section>';
}

export function displayBoard(model) {
  const list = values => values.length ? '<ol>'+values.map(v=>'<li>'+escapeHtml(v)+'</li>').join('')+'</ol>' : '<p>None yet.</p>';
  const leaders = ['Longest Drive','Nearest to the Pin'].map(activity => `<article class="card"><h2>${activity}</h2>
    ${list(model.scores.filter(s=>s.activity===activity).map(s=>s.person+' · '+s.distance+' yd'))}</article>`).join('');
  return `<section class="hero"><div class="eyebrow">Hyde Park Indoor Golf · Lethbridge</div><h1>Live event display</h1><p>Lethbridge plays here.</p></section>
    <section class="card"><h2>Announcements</h2>${list(model.announcements)}</section><div class="grid">${leaders}</div>
    <section class="card"><h2>Prize draw winners</h2>${list(model.winners)}</section>`;
}
