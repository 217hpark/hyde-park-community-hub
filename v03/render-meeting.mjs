import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {
  education, escapeHtml as esc, guestPages, homeView, hubHero, rewardProgress, scoreboards, winners, displayBoard
} from './event-views.mjs';

const {board, missions, visit, journey, windowMinutes} = JSON.parse(readFileSync(0,'utf8'));
const output = process.argv[2];
const time = min => (Math.floor(min / 60) % 12 || 12) + ':' + String(min % 60).padStart(2,'0') + (min < 720 ? ' AM' : ' PM');
const nav = guestPages.map(([id,label])=>`<a href="#${id}">${label}</a>`).join('');
const cards = visit.people.map(person => `<article class="card"><h2>${esc(person.id)}</h2>
  <p>${person.stamps.length} of ${missions.length} stamps collected</p>
  <progress class="stamp-progress" max="${missions.length}" value="${person.stamps.length}" aria-label="Stamps collected"></progress>
  <div class="grid">${missions.map(m=>`<div class="mission ${person.stamps.includes(m)?'done':''}">${person.stamps.includes(m)?'✓':'○'} ${esc(m)}</div>`).join('')}</div>
  </article>`).join('');
const schedule = '<section class="card"><h2>Room schedule</h2><ol>'+journey.map(s=>
  `<li><strong>${esc(s.stage)}</strong> · Room ${s.room} · ${time(s.start)}–${time(s.end)}</li>`).join('')+'</ol></section>';
const visitCard = `<section class="card"><h2>Opening group · ${esc(visit.id)}</h2>
  <p>${esc(visit.day)} · Arrival ${time(visit.windowStart)}–${time(visit.windowStart+windowMinutes)}</p>
  <p>${visit.size} guests · Private group · Checked in</p><a href="#passport">View individual passports</a></section>`;
const sections = {
  home:homeView(board,visit),
  visit:hubHero('My visit','See the opening group’s arrival window, tee time and private room schedule.')+visitCard+schedule,
  passport:hubHero('My golf passport','One passport per golfer. These are the opening group’s verified stamps.')+cards+'<a href="#rewards">View reward progress</a>',
  leaderboard:hubHero('Challenge leaderboard','Best verified score per golfer in this fictional event.')+scoreboards(board.scores)+'<a href="#display">Open the event display</a>',
  rewards:hubHero('Rewards &amp; prize draw','See the completion rewards and the fictional draw result.')
    +rewardProgress(visit)+winners(board),
  guide:hubHero('First visit guide','Lethbridge plays here.')+education,
  display:displayBoard(board),
  kiosk:hubHero('Check-in kiosk','A guest checks in during their arrival window and chooses a tee time on their own device.')
    +visitCard+'<a href="#visit">See the example tee time and room schedule</a>',
  station:hubHero('Activity &amp; reward station','Sample staff view of the opening group’s verified results.')+rewardProgress(visit)+scoreboards(board.scores),
  admin:hubHero('Arrival desk','Sample staff view of the opening group’s attendance and room assignments.')
    +visitCard+schedule
};
const panels=Object.entries(sections).map(([key,html])=>`<div data-panel="${key}" class="stack"${key==='home'?'':' hidden'}>${html}</div>`).join('');
writeFileSync(join(output,'index.html'),`<!doctype html>
<html lang="en-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="Explore the Hyde Park Indoor Golf Lethbridge Grand Opening demo, golf passports and challenge leaderboards.">
<title>Community Hub | Hyde Park Indoor Golf</title><link rel="stylesheet" href="./demo.css"><link rel="stylesheet" href="./preview.css"></head>
<body data-role="guest"><header><div><div class="brand">HYDE PARK</div><div class="eyebrow">INDOOR GOLF · LETHBRIDGE</div></div><strong>Community Hub</strong></header>
<main><p class="notice">Public meeting demo · Fictional guests and scores · Registration is closed.</p>
<nav class="guest-menu" aria-label="Community Hub">${nav}</nav>${panels}</main>
<footer><nav aria-label="Event operations"><a href="#display">Event display</a><a href="#kiosk">Check-in kiosk</a><a href="#station">Staff station</a><a href="#admin">Admin overview</a></nav>Lethbridge plays here.</footer>
<script src="./navigation.js" defer></script></body></html>`);
writeFileSync(join(output,'preview.css'),'[data-panel][hidden]{display:none}.notice{margin-bottom:0}main>.stack{gap:1rem}');
writeFileSync(join(output,'navigation.js'),`const panels = [...document.querySelectorAll('[data-panel]')];
function openPanel(focus) {
  const active = panels.find(p => p.dataset.panel === location.hash.slice(1)) || panels[0];
  for (const p of panels) p.hidden = p !== active;
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash === '#' + active.dataset.panel) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  if (focus) {
    const heading = active.querySelector('h1');
    heading.tabIndex = -1;
    heading.focus({preventScroll:true});
    window.scrollTo(0,0);
  }
}
openPanel(false);
window.addEventListener('hashchange',()=>openPanel(true));\n`);
