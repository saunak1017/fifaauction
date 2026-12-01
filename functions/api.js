import {check,band,wallet,start,active,bid,settle} from '../lib/engine.js';
const json=(x,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store'}});
async function hash(s){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),n=>n.toString(16).padStart(2,'0')).join('')}
function shuffle(a){for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
async function roster(team){let u=new URL('https://api.msmc.cc/api/eafc/players');u.search=new URLSearchParams({team,game:'fc26',update:'2',gender:'m'});let res=await fetch(u);check(res.ok,'MSMC unavailable. Retry or paste roster JSON.');let data=await res.json();return (Array.isArray(data)?data:data.players||data.data||[]).filter(p=>String(p.team).toLowerCase()===team.toLowerCase()).map(p=>({...p,id:String(p.id),ovr:Number(p.ovr)}))}
export async function onRequestPost({request,env}){try{let a=await request.json(),db=env.DB,now=Date.now();if(['import','create','admin','open','edit'].includes(a.op)){check(env.ADMIN_PASSWORD&&a.password===env.ADMIN_PASSWORD,'Incorrect setup password');if(a.op==='admin')return json((await db.prepare("SELECT id,json_extract(state,'$.name') AS name,json_extract(state,'$.phase') AS phase FROM auctions ORDER BY rowid DESC").all()).results);
let row=null,previous=null;
if(a.op==='open'||a.op==='edit'){
 row=await db.prepare('SELECT * FROM auctions WHERE id=?').bind(a.id).first();
 check(row,'Auction unavailable');previous=JSON.parse(row.state);
 if(a.op==='open'){let {name,people,clubs,rosters,budget,seconds,publicBudget,phase}=previous;return json({id:a.id,version:row.version,name,people,clubs,rosters,budget,seconds,publicBudget,phase})}
 check(row.version===a.version,'Auction changed. Reopen before editing.');
 if(previous.phase!=='lobby'){
 check(a.name?.trim()&&Number.isInteger(a.seconds)&&a.seconds>0,'Enter a name and round duration');
 Object.assign(previous,{name:a.name.trim(),seconds:a.seconds,publicBudget:!!a.publicBudget});
 let result=await db.prepare('UPDATE auctions SET state=?,version=version+1 WHERE id=? AND version=?').bind(JSON.stringify(previous),a.id,a.version).run();check(result.meta.changes,'Auction changed. Reopen before editing.');return json({ok:true})
 }
}
if(a.op==='import')return json(await roster(a.team));let {people,clubs,rosters,seconds,budget}=a;check(people?.length&&clubs?.length&&Number.isSafeInteger(budget)&&budget>0&&Number.isInteger(seconds)&&seconds>0,'Check setup fields');check(new Set(clubs).size===clubs.length&&new Set(people.map(p=>p.team)).size===people.length,'Use distinct teams');let seen=new Set();for(let c of clubs){check(rosters[c]?.length,'Missing roster: '+c);for(let p of rosters[c]){check(p.name&&p.position&&Number.isInteger(+p.ovr)&&+p.ovr>0&&+p.ovr<=99&&p.id&&!seen.has(String(p.id)),'Invalid or duplicate player');p.id=String(p.id);seen.add(p.id)}}check(people.some(p=>p.admin)&&people.every(p=>p.name&&p.team),'Assign participants and an auction admin');let id=row?.id||crypto.randomUUID(),codes=[...people.map(p=>p.code),a.viewer];
let old=row?(await db.prepare('SELECT actor,hash FROM access_codes WHERE auction=?').bind(id).all()).results:[];
let hashes=await Promise.all(codes.map(async(c,i)=>{
 if(c?.trim()){check(c.trim().length>=4,'Use codes of at least four characters');return hash(c.trim())}
 let actor=i===people.length?-1:people[i].original;
 let prior=old.find(x=>x.actor===actor);check(prior,'Enter a login code');return prior.hash
}));
check(new Set(hashes).size===hashes.length,'Login codes must be unique');
let state={name:a.name?.trim()||'Auction '+id.slice(0,8),people:people.map(({name,team,admin})=>({name,team,admin})),clubs:previous&&JSON.stringify(previous.clubs)===JSON.stringify(clubs)?clubs:shuffle(clubs),rosters,seconds,budget,publicBudget:!!a.publicBudget,round:-1,wave:0,wins:[],done:[],ties:{},phase:'lobby'};
let statements=[];
if(row){
 let guard='EXISTS (SELECT 1 FROM auctions WHERE id=? AND version=?)';
 statements.push(db.prepare('DELETE FROM access_codes WHERE auction=? AND '+guard).bind(id,id,row.version));
 hashes.forEach((h,i)=>statements.push(db.prepare('INSERT INTO access_codes SELECT ?,?,? WHERE '+guard).bind(h,id,i===people.length?-1:i,id,row.version)));
 statements.push(db.prepare('UPDATE auctions SET state=?,version=version+1 WHERE id=? AND version=?').bind(JSON.stringify(state),id,row.version));
}else{
 statements.push(db.prepare('INSERT INTO auctions(id,state) VALUES(?,?)').bind(id,JSON.stringify(state)));
 hashes.forEach((h,i)=>statements.push(db.prepare('INSERT INTO access_codes VALUES(?,?,?)').bind(h,id,i===people.length?-1:i)));
}
let changes=await db.batch(statements);check(changes.at(-1).meta.changes,'Auction changed. Reopen before editing.');return json({ok:true})}
let key=await db.prepare('SELECT * FROM access_codes WHERE hash=?').bind(await hash(String(a.code).trim())).first();check(key,'Unknown login code');let i=key.actor;for(let retry=0;retry<12;retry++){let row=await db.prepare('SELECT * FROM auctions WHERE id=?').bind(key.auction).first(),s=JSON.parse(row.state),dirty=false;now=Date.now();if(s.phase==='bidding'&&now>=s.deadline){settle(s);dirty=true}else if(a.op!=='state'){check(a.round===s.round&&a.wave===s.wave,'Round changed. Refresh your sheet.');if(a.op==='start'){check(s.people[i]?.admin,'Admin required');start(s,now)}else if(a.op==='extend'){check((i===-1||s.people[i]?.admin)&&s.phase==='bidding','Timer unavailable');s.deadline+=30000}else if(a.op==='bid')bid(s,i,a.id,a.price);else if(a.op==='submit'){check(i>=0&&active(s,i)&&['ties','bidding'].includes(s.phase),'Sheet unavailable');if(!s.done.includes(i))s.done.push(i);if(s.people.every((_,n)=>!active(s,n)||s.done.includes(n)))settle(s)}else throw Error('Unknown action');dirty=true}
if(dirty){let r=await db.prepare('UPDATE auctions SET state=?,version=version+1 WHERE id=? AND version=?').bind(JSON.stringify(s),key.auction,row.version).run();if(!r.meta.changes)continue}
return json({i,phase:s.phase,round:s.round,wave:s.wave,deadline:s.deadline,clubs:s.clubs,people:s.people,rosters:s.rosters,wins:s.wins,done:s.done,bids:s.bids?.[i]||{},available:i<0?null:wallet(s,i)-(s.phase==='ties'?s.pending.filter(w=>w.i===i).reduce((n,w)=>n+w.price,0):0),budgets:s.people.map((_,n)=>s.publicBudget||n===i||s.phase==='finished'?wallet(s,n):null),eligible:i>=0&&active(s,i),auction:key.auction})}throw Error('Busy. Please retry.')}catch(e){return json({error:e.message.includes('UNIQUE')?'Login codes must be unique':e.message},400)}}

