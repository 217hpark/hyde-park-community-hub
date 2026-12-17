// Run from the repository root with Playwright and Chromium available locally.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdtemp, rm, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {once} from 'node:events';

const {chromium} = await import(process.env.HP_PLAYWRIGHT || 'playwright');
const axe = process.env.HP_AXE ? await readFile(process.env.HP_AXE,'utf8') : null;
const temp = await mkdtemp(join(tmpdir(),'hp-e2e-'));
const staffToken = randomUUID();
const fixture = `from v03.backend.server import CommunityHubHandler, ThreadingHTTPServer
from v03.backend.app import ReservationService
import sys, os
CommunityHubHandler.service=ReservationService(sys.argv[1],os.environ['HP_DEMO_STAFF_TOKEN'])
with ThreadingHTTPServer(('127.0.0.1', 0), CommunityHubHandler) as server:
    print(server.server_port, flush=True)
    server.serve_forever()`;
const server = spawn('python3',['-c',fixture,join(temp,'event.sqlite3')],{
  stdio:['ignore','pipe','inherit'], env:{...process.env,HP_NODE:process.execPath,HP_DEMO_STAFF_TOKEN:staffToken}
});
const stopped = once(server,'exit');
const pages = [];
const errors = [];
let browser, origin;
async function page(role,width,height) {
  const ctx = await browser.newContext({viewport:{width,height}});
  const p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  const loads=[];
  p.on('requestfailed',r=>loads.push([new URL(r.url()).pathname,r.failure()?.errorText]));
  p.on('response',r=>loads.push([new URL(r.url()).pathname,r.status(),r.headers()['content-type']]));
  p.on('console',entry=>{if(entry.type()==='error' && !entry.text().startsWith('Failed to load resource'))errors.push(entry.text())});
  p.on('response',r=>{if(r.status()>=400 && !r.url().includes('/api/'))console.error(role,new URL(r.url()).pathname,r.status())});
  p.on('pageerror', error=>errors.push(error.message));
  p.on('dialog',dialog=>dialog.accept());
  await p.goto(origin+'/v03/'+role+'.html');
  try{await p.locator('h1').waitFor()}catch(error){
    throw Error(role+' failed to load: '+(await p.locator('body').innerText()).slice(0,300)+'; '+errors.join(' | ')+' '+JSON.stringify(loads),{cause:error});
  }
  pages.push(p);
  return p;
}
const form=(p,name)=>p.locator('[data-form="'+name+'"]');
async function submit(p,name,path,status=200) {
  const response = p.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname===path);
  await form(p,name).locator('button').first().click();
  assert.equal((await response).status(),status);
}
async function register(p,{window='2027-01-16|660',size=1,mode='private'}={}) {
  await p.getByRole('link',{name:'My visit',exact:true}).click();
  const f=form(p,'register');
  await f.locator('[name=window]').selectOption(window);
  await f.locator('[name=size]').selectOption(String(size));
  await f.locator('[name=preference]').selectOption(mode);
  if(size>4)await f.locator('[name=split]').check();
  await submit(p,'register','/api/v1/registrations',201);
  await p.getByText('Individual passports',{exact:true}).waitFor();
}
async function accessibility(p) {
  if(!axe)return;
  await p.evaluate(axe);
  const violations=await p.evaluate(async()=> (await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})));
  assert.deepEqual(violations,[], 'Accessibility findings on '+new URL(p.url()).pathname+': '+JSON.stringify(violations));
}
async function layout(p) {
  await accessibility(p);
  await p.evaluate(()=>document.fonts.ready);
  assert.equal(await p.evaluate(()=>document.fonts.check('bold 18px Montserrat')),true);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(await p.locator('html').getAttribute('lang'),'en-CA');
  assert.equal(await p.locator('h1').count(),1);
  for(const input of await p.locator('input:visible, select:visible').all()){
    assert.ok(await input.evaluate(el=>el.labels.length>0),'Visible form control needs a label');
  }
}
async function apiPost(ctx,path,data,headers={}) {
  return ctx.request.post(origin+path,{data,headers:{'Idempotency-Key':randomUUID(),...headers}});
}
async function clock(admin,minute) {
  const hhmm=String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
  const f=form(admin,'clock');
  await f.locator('[name=minute]').fill(hhmm);
  await submit(admin,'clock','/api/v1/staff/clock');
  await f.locator('[value="'+hhmm+'"]').waitFor({state:'attached'});
}
try {
  const lines=createInterface({input:server.stdout});
  const port=await Promise.race([once(lines,'line').then(([line])=>Number(line)),stopped.then(()=>{throw Error('Preview server exited before listening')})]);
  origin='http://127.0.0.1:'+port;
  browser=await chromium.launch({executablePath:process.env.HP_CHROME||undefined});
  const guest=await page('guest',390,844), admin=await page('admin',820,1180);
  const kiosk=await page('kiosk',768,1024), display=await page('display',1280,720);
  for(const p of pages)await layout(p);
  await guest.keyboard.press('Tab');
  assert.ok(await guest.locator('nav a:focus').count());
  if(process.env.HP_SCREEN_DIR)await guest.screenshot({path:join(process.env.HP_SCREEN_DIR,'guest.png')});
  const menu=guest.getByRole('navigation',{name:'Community Hub'});
  await menu.getByRole('link',{name:'My passport'}).click();
  await guest.getByRole('heading',{name:'Sample passport'}).waitFor();
  await layout(guest);
  await menu.getByRole('link',{name:'Leaderboard'}).click();
  await guest.getByRole('heading',{name:'Longest Drive'}).waitFor();
  await guest.getByRole('heading',{name:'Nearest to the Pin'}).waitFor();
  await menu.getByRole('link',{name:'Rewards & draw'}).click();
  await guest.getByRole('heading',{name:'Completion reward',exact:true}).waitFor();
  await menu.getByRole('link',{name:'First visit guide'}).click();
  await guest.getByRole('heading',{name:'Access the facility'}).waitFor();
  await form(admin,'staff-login').locator('input').fill('invalid-local-token');
  await form(admin,'staff-login').locator('button').click();
  await admin.getByText('Valid staff authorization is required').waitFor();
  await form(admin,'staff-login').locator('input').fill(staffToken);
  await form(admin,'staff-login').locator('button').click();
  await admin.getByText('Arrival desk',{exact:true}).waitFor();
  await layout(admin);
  assert.equal((await kiosk.request.get(origin+'/api/v1/staff/snapshot')).status(),401);
  assert.equal((await kiosk.request.get(origin+'/v03/backend/schema.sql')).status(),404);
  if(process.env.HP_SCREEN_DIR)await admin.screenshot({path:join(process.env.HP_SCREEN_DIR,'admin.png')});
  console.log('Guest mobile, Admin tablet, kiosk and display loaded in isolated Chrome contexts; labels, layout and keyboard entry passed.');

  await register(guest,{mode:'social'});
  await guest.getByText('Use this pass on another device').click();
  const code=await guest.locator('details input[readonly]').inputValue();
  const [rid]=code.split('.');
  await guest.getByText('Use this pass on another device').click();
  await form(kiosk,'kiosk').locator('input').fill(code);
  await submit(kiosk,'kiosk','/api/v1/registrations/'+rid+'/check-in');
  await kiosk.getByText('Checked in. Choose your tee time on your own device.').waitFor();
  assert.equal(await form(kiosk,'kiosk').locator('input').inputValue(),'');
  await guest.locator('button[data-action=tee]').first().click();
  await guest.getByText('Your Golf Journey').waitFor();
  const peer=await page('guest',390,844);
  await register(peer,{mode:'flexible'});
  await peer.locator('[data-action=check-in]').click();
  await peer.locator('[data-action=tee][data-key^="join:"]').first().click();
  await peer.getByText('Your Golf Journey').waitFor();
  await peer.locator('[data-action=cancel]').click();
  await peer.getByText('cancelled',{exact:true}).waitFor();
  await admin.getByText('cancelled',{exact:true}).waitFor();
  assert.equal(await admin.locator('section').filter({has:admin.getByRole('heading',{name:'Room schedule'})}).locator('tbody tr').count(),3);
  const exported=admin.waitForEvent('download');
  await admin.getByRole('button',{name:'Export fictional guest register (CSV)'}).click();
  const download=await exported;
  const csv=await readFile(await download.path(),'utf8');
  assert.equal(download.suggestedFilename(),'hyde-park-fictional-register.csv');
  assert.equal(csv.split('\r\n')[0],'id,day,windowStart,size,preference,source,status');
  assert.ok(csv.includes(rid+',2027-01-16,660,1,social,advance,assigned'));
  assert.ok(!csv.includes(code.split('.')[1]));
  const party=admin.locator('[data-registration="'+rid+'"]');
  for(const mission of ['Booking','Access','Warm Up','Par 5','Longest Drive','Nearest to the Pin']){
    await party.locator('[data-action=stamp][data-mission="'+mission+'"]').first().click();
    await party.getByText('✓ '+mission,{exact:true}).waitFor();
  }
  await guest.getByText('6/6',{exact:true}).waitFor();
  await guest.locator('[data-action=enter-draw]').click();
  await guest.getByText(/· Entered/).waitFor();
  await admin.getByRole('link',{name:'Open activity & reward station'}).click();
  await admin.getByRole('heading',{name:'Activity & reward station'}).waitFor();
  await form(admin,'score').locator('[name=distance]').fill('201');
  await submit(admin,'score','/api/v1/staff/score');
  await display.getByRole('cell',{name:'201 yd'}).waitFor();
  await form(admin,'score').locator('[name=activity]').selectOption('Nearest to the Pin');
  await form(admin,'score').getByLabel('Distance (inches)').fill('18');
  await submit(admin,'score','/api/v1/staff/score');
  await menu.getByRole('link',{name:'Leaderboard'}).click();
  await guest.getByRole('cell',{name:'201 yd'}).waitFor();
  await guest.getByRole('cell',{name:'18 in'}).waitFor();
  await layout(guest);
  await menu.getByRole('link',{name:'Rewards & draw'}).click();
  await submit(admin,'reward','/api/v1/staff/reward');
  await guest.getByText(/Reward issued/).waitFor();
  await form(admin,'announce').locator('input').fill('Fictional rounds are ready.');
  await submit(admin,'announce','/api/v1/staff/announce');
  await display.getByText('Fictional rounds are ready.').waitFor();
  await menu.getByRole('link',{name:'Event hub'}).click();
  await guest.getByRole('heading',{name:'Leading scores'}).waitFor();
  await guest.getByText('Fictional rounds are ready.').waitFor();
  await guest.getByText('201 yd',{exact:true}).waitFor();
  await menu.getByRole('link',{name:'Rewards & draw'}).click();
  await admin.locator('[data-action=draw]').click();
  await display.getByRole('listitem').filter({hasText:rid+'-P1'}).waitFor();
  await guest.getByRole('listitem').filter({hasText:rid+'-P1'}).waitFor();
  await menu.getByRole('link',{name:'My passport'}).click();
  await admin.getByRole('link',{name:'Return to the arrival desk'}).click();
  await clock(admin,780);
  await party.locator('[data-action=checkout]').click();
  await guest.getByText('Visit summary').waitFor();
  console.log('Kiosk check-in, explicit social matching, shared room schedule, cancellation, six stamps, scoring, reward, draw, announcement and checkout passed.');

  const bigA=await page('guest',390,844), bigB=await page('guest',390,844);
  await Promise.all([bigA,bigB].map(p=>register(p,{window:'2027-01-16|780',size:8})));
  await Promise.all([bigA,bigB].map(p=>p.locator('[data-action=check-in]').click()));
  const choice='[data-action=tee][data-key="new:private:795"]';
  await Promise.all([bigA,bigB].map(p=>p.locator(choice).waitFor()));
  const responses=Promise.all([bigA,bigB].map(p=>p.waitForResponse(r=>r.request().method()==='POST' && r.url().endsWith('/tee'))));
  await Promise.all([bigA,bigB].map(p=>p.locator(choice).click()));
  assert.deepEqual((await responses).map(r=>r.status()).sort(),[200,409]);
  const read=async()=> (await admin.request.get(origin+'/api/v1/staff/snapshot',{headers:{Authorization:'Bearer '+staffToken}})).json();
  const state=await read();
  assert.equal(state.groups.filter(g=>g.start===795).length,2);
  assert.equal(state.roomReservations.filter(r=>r.start>=795).length,6);
  console.log('Two isolated browser sessions raced the same simultaneous private tee slot. One success, one conflict, six committed room intervals.');

  const arrival={day:'2027-01-17',windowStart:660,preference:'private',size:1,splitConsent:false};
  const book=p=>apiPost(p,'/api/v1/registrations',arrival,{'X-Client-ID':randomUUID()});
  for(let i=0;i<3;i++)assert.equal((await book(guest)).status(),201);
  const finalGuests=[await page('guest',390,844),await page('guest',390,844)];
  for(const p of finalGuests)await p.getByRole('link',{name:'My visit',exact:true}).click();
  for(const p of finalGuests)await form(p,'register').locator('[name=window]').selectOption('2027-01-17|660');
  const finalResponses=Promise.all(finalGuests.map(p=>p.waitForResponse(r=>r.request().method()==='POST' && r.url().endsWith('/registrations'))));
  await Promise.all(finalGuests.map(p=>form(p,'register').locator('button').click()));
  assert.deepEqual((await finalResponses).map(r=>r.status()).sort(),[201,409]);
  await form(admin,'clock').locator('[name=day]').selectOption('2027-01-17');
  await clock(admin,660);
  await submit(admin,'walk-in','/api/v1/staff/walk-in');
  await admin.getByRole('heading',{name:'Walk-in pass'}).waitFor();
  await admin.getByText('Use this pass on another device').click();
  const transfer=await admin.locator('details input[readonly]').inputValue();
  const walk=await page('guest',390,844);
  await walk.getByRole('link',{name:'My passport',exact:true}).click();
  await form(walk,'restore').locator('input').fill(transfer);
  await form(walk,'restore').locator('button').click();
  await walk.getByText('Live tee sheet',{exact:true}).waitFor();
  await layout(walk);
  const retry=await page('guest',390,844);
  const countBefore=(await read()).registrations.length;
  const createPath='**/api/v1/registrations';
  await retry.route(createPath,async route=>{
    const response=await route.fetch();
    assert.equal(response.status(),201);
    await route.abort('failed');
  },{times:1});
  await retry.getByRole('link',{name:'My visit',exact:true}).click();
  await form(retry,'register').locator('[name=window]').selectOption('2027-01-17|780');
  await form(retry,'register').locator('button').click();
  await retry.getByRole('status').filter({hasText:'fetch'}).waitFor();
  assert.equal(await form(retry,'register').locator('[name=window]').inputValue(),'2027-01-17|780');
  await submit(retry,'register','/api/v1/registrations',201);
  await retry.getByText('Individual passports',{exact:true}).waitFor();
  assert.equal((await read()).registrations.length,countBefore+1);
  assert.deepEqual(errors,[]);
  console.log('Lost registration response retried from the browser without duplicating the party.');
  if(axe)console.log('axe-core WCAG A/AA rules passed on the guest hub, sample and live passes, populated leaderboard, admin, kiosk and display.');
  console.log('Last advance credit race and walk-in pass transfer passed. No browser page errors.');
} finally {
  if(browser)await browser.close();
  server.kill();
  await stopped;
  await rm(temp,{recursive:true,force:true});
}
