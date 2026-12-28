const express=require('express'),http=require('http'),crypto=require('crypto');
const {Server}=require('socket.io');
const pdf=async b=>{const m=await import('mupdf'),d=m.Document.openDocument(b,'application/pdf');let t='';for(let i=0;i<d.countPages();i++)t+=d.loadPage(i).toStructuredText().asText()+'\n';return t;};
const parse=require('./parse');
const db=require('./store');
const PASS=process.env.ADMIN_PASSWORD;
if(!PASS){console.error('ADMIN_PASSWORD set karo');process.exit(1);}
const app=express(),srv=http.createServer(app);
const io=new Server(srv,{cors:{origin:'*'},maxHttpBufferSize:10e6});
app.use(express.static('public')); // student site: admin ka kuchh bhi yahan nahi
const rooms=new Map(),fails=new Map();
const count=p=>Object.keys(p.ans).length;
const paper=r=>r.questions.map(({q,options})=>({q,options}));
function send(r){
  const base={code:r.code,status:r.status,end:r.end,now:Date.now(),total:r.players.length,q:r.questions.length};
  io.to(r.code).emit('state',base);
  io.of('/admin').to('admin:'+r.code).emit('room',{...base,players:r.players.map(p=>({name:p.name,done:p.done,count:count(p)}))});
}
function result(r){
  const board=r.players.filter(p=>!p.removed).map(p=>{
    let right=0,wrong=0;
    r.questions.forEach((q,i)=>{if(p.ans[i]!==undefined)p.ans[i]===q.answer?right++:wrong++;});
    return {id:p.id,uid:p.uid,name:p.name,right,wrong,score:right*r.marks-wrong*r.negative,acc:right+wrong?Math.round(100*right/(right+wrong)):0};
  }).sort((a,b)=>b.score-a.score);
  return {board,key:r.questions};
}
// saved mock ki rank: sabhi users ke attempts milakar (bina sawal ke)
async function mockBoard(mockId,uid){
  const live=new Set((await db.users()).map(u=>u.id));
  return best((await db.results()).filter(x=>x.mockId===mockId).flatMap(x=>x.board).filter(b=>live.has(b.uid)))
    .sort((a,b)=>b.score-a.score).map(({uid:u,...b})=>({...b,id:u===uid?1:0}));
}
async function emitResult(r,p){ // sawal wapas nahi bhejte
  try{
    await r.saved;
    const out=r.mockId?{board:await mockBoard(r.mockId,p.uid),you:1}:{board:result(r).board.map(({uid,...b})=>b),you:p.id};
    io.to(p.sid).emit('result',out);
  }catch(e){console.error(e.message);}
}
// admin login 30 din yaad rakhne ke liye signed token
const sign=t=>t+'.'+crypto.createHmac('sha256',PASS).update(t).digest('hex');
const same=(a,b)=>{const h=x=>crypto.createHash('sha256').update(String(x)).digest();return crypto.timingSafeEqual(h(a),h(b));};
const valid=t=>{const exp=String(t||'').split('.')[0];return +exp>Date.now()&&same(t,sign(exp));};
async function ranking(){
  const m=await stats();
  return (await db.users()).map(u=>{const x=m.get(u.id)||{};return {id:u.id,name:u.name,phone:u.phone,tests:x.tests||0,total:x.total||0,rank:x.rank||'-'};})
    .sort((a,b)=>b.tests&&a.tests?b.total-a.total:b.tests-a.tests);
}
// overall rank: sabhi tests ke marks ka jod
async function stats(){
  const m=new Map(),live=new Set((await db.users()).map(u=>u.id));
  const all=await db.results(),groups=new Map(),key=r=>r.mockId||r.code+'|'+new Date(r.at).getTime();
  for(const r of all)groups.set(key(r),[...(groups.get(key(r))||[]),...r.board.filter(b=>live.has(b.uid))]);
  for(const [k,v] of groups)groups.set(k,best(v));
  const counted=new Set();
  for(const r of all)for(const b of r.board){
    if(!live.has(b.uid))continue;
    const k=key(r),g=groups.get(k),x=m.get(b.uid)||{total:0,tests:0,history:[]};
    if(!counted.has(k+b.uid)){counted.add(k+b.uid);x.total+=g.find(y=>y.uid===b.uid).score;x.tests++;} // repeat se total nahi badhta
    x.history.push({title:r.title||'Live mock',at:r.at,score:b.score,rank:1+g.filter(y=>y.score>b.score).length,of:g.length});
    m.set(b.uid,x);
  }
  for(const x of m.values())x.rank=1+[...m.values()].filter(y=>y.total>x.total).length;
  return m;
}
const clean=d=>{
  const name=String(d&&d.name||'').trim().slice(0,20);
  let phone=String(d&&d.phone||'').replace(/\D/g,'');
  if(phone.length===12&&phone.startsWith('91'))phone=phone.slice(2);
  return name.length<2?{error:'Enter your name'}:!/^[6-9]\d{9}$/.test(phone)?{error:'Enter a valid 10-digit mobile number'}:{name,phone};
};
const mineBoard=(r,id)=>({code:r.code,board:r.board.map(({uid,...b})=>({...b,you:uid===id}))});
// error ka asli kaaran (bina password ya link dikhaye)
const why=e=>{const m=String(e&&e.message);
  return /auth/i.test(m)?'Database password or username is wrong':
    /ENOTFOUND|querySrv|Invalid scheme|parse|URI|must be|unescaped/i.test(m)?'MONGODB_URI link is wrong':
    /timed out|Server selection|ECONN|SSL|TLS/i.test(m)?'Database not reachable (check Atlas IP access)':'Server error, please try again';};
app.get('/health',async(q,res)=>{try{await db.users();res.json({ok:true,database:process.env.MONGODB_URI?'connected':'not set',version:'v10'});}
  catch(e){console.error(e.message);res.status(503).json({ok:false,problem:why(e),version:'v10'});}});
// ek user ka sabse achha score
const best=list=>{const m=new Map();for(const b of list)if(!m.has(b.uid)||b.score>m.get(b.uid).score)m.set(b.uid,b);return [...m.values()];};
const safe=fn=>async(d,cb)=>{if(typeof cb!=='function')return;try{cb(await fn(d||{}));}catch(e){console.error(e.message);cb({error:why(e)});}};
function finish(r){
  if(r.status!=='live')return;
  r.status='over';clearTimeout(r.timer);send(r);
  r.saved=db.addResult({mockId:r.mockId,title:r.title,code:r.code,at:new Date(),total:r.questions.length,board:result(r).board}).catch(e=>console.error('Result save nahi hua:',e.message));
  r.players.forEach(p=>emitResult(r,p));
  io.of('/admin').to('admin:'+r.code).emit('board',result(r).board);
}
io.of('/admin').use((s,next)=>{
  const ip=s.handshake.headers['x-forwarded-for']||s.handshake.address;
  const f=fails.get(ip)||0;
  if(f>=10)return next(new Error('Bahut galat koshish. Server restart karo.'));
  const {password,token}=s.handshake.auth;
  if(valid(token)||(password&&same(password,PASS)))return next();
  fails.set(ip,f+1);next(new Error('Password galat hai'));
}).on('connection',s=>{
  let r;
  s.emit('token',sign(String(Date.now()+30*864e5)));
  s.on('pdf',async(buf,cb)=>{
    try{cb({text:parse.clean(await pdf(buf))});}
    catch(e){cb({error:'PDF padh nahi paya'});}
  });
  s.on('create',(d,cb)=>{
    const {questions,errors}=parse.parse(d.text);
    if(errors.length)return cb({error:errors.slice(0,8).join('\n')});
    let code;do{code=String(crypto.randomInt(100000,1000000));}while(rooms.has(code));
    r={code,title:String(d.title||'').trim().slice(0,60)||'Live mock',status:'wait',end:0,players:[],questions,minutes:Math.min(Math.max(+d.minutes||30,1),300),
      marks:+d.marks||1,negative:Math.abs(+d.negative||0)};
    rooms.set(code,r);s.join('admin:'+code);cb({code});send(r);
  });
  s.on('watch',code=>{const x=rooms.get(code);if(!x)return;r=x;s.join('admin:'+code);send(r);
    if(r.status==='over')s.emit('board',result(r).board);});
  s.on('users',safe(async()=>({list:await ranking()})));
  s.on('remove',safe(async d=>{await db.deleteUser(String(d.id));return {ok:true};}));
  s.on('mocks',safe(async()=>({
    live:[...rooms.values()].filter(x=>x.status!=='over'&&!x.mockId).map(x=>({code:x.code,title:x.title,status:x.status,students:x.players.length})),
    past:(await db.results()).map(x=>({title:x.title,code:x.code,at:x.at,board:x.board.map(({uid,...b})=>b)})).reverse()
  })));
  s.on('library',safe(async()=>({list:(await db.mocks()).map(m=>({id:m.id,title:m.title,n:m.questions.length,minutes:m.minutes}))})));
  s.on('savemock',safe(async d=>{
    const {questions,errors}=parse.parse(d.text);
    if(errors.length)return {error:errors.slice(0,8).join('\n')};
    await db.addMock({id:crypto.randomUUID(),title:String(d.title||'').trim().slice(0,60)||'Mock',questions,
      minutes:Math.min(Math.max(+d.minutes||30,1),300),marks:+d.marks||1,negative:Math.abs(+d.negative||0)});
    return {ok:true};
  }));
  s.on('renamemock',safe(async d=>{const t=String(d.title||'').trim().slice(0,60);if(!t)return {error:'Naam likho'};await db.renameMock(String(d.id),t);return {ok:true};}));
  s.on('delmock',safe(async d=>{await db.deleteMock(String(d.id));return {ok:true};}));
  s.on('start',()=>{
    if(!r||r.status!=='wait'||!r.players.length)return;
    r.status='live';r.end=Date.now()+r.minutes*60000;
    r.timer=setTimeout(()=>finish(r),r.minutes*60000);
    io.to(r.code).emit('paper',paper(r));send(r);
  });
  s.on('end',()=>r&&finish(r));
});
io.on('connection',s=>{
  let r,p;
  s.on('login',safe(async d=>{
    const c=clean(d);if(c.error)return c;
    let u=await db.user({phone:c.phone});
    if(!u){u={id:crypto.randomUUID(),token:crypto.randomUUID(),...c};await db.saveUser(u);}
    return {token:u.token,name:u.name,phone:u.phone};
  }));
  const auth=d=>d.token?db.user({token:String(d.token)}):null;
  s.on('ranks',safe(async d=>{
    const u=await auth(d);if(!u)return {logout:true};
    return {list:(await ranking()).map(({id,phone,...x})=>({...x,me:id===u.id}))}; // phone students ko nahi
  }));
  s.on('me',safe(async d=>{
    const u=await auth(d);if(!u)return {logout:true};
    const last=(await db.results()).filter(x=>x.board.some(b=>b.uid===u.id)).sort((a,b)=>new Date(b.at)-new Date(a.at))[0];
    return {name:u.name,phone:u.phone,stats:(await stats()).get(u.id)||null,last:last?mineBoard(last,u.id):null};
  }));
  s.on('ranking',safe(async d=>{
    const u=await auth(d);if(!u)return {logout:true};
    return {list:(await ranking()).map(({id,phone,...x})=>({...x,you:id===u.id}))};
  }));
  s.on('update',safe(async d=>{
    const u=await auth(d);if(!u)return {logout:true};
    const c=clean(d);if(c.error)return c;
    const o=await db.user({phone:c.phone});
    if(o&&o.id!==u.id)return {error:'This number belongs to another account'};
    Object.assign(u,c);await db.saveUser(u);return c;
  }));
  s.on('library',safe(async d=>{
    const u=await auth(d);if(!u)return {logout:true};
    const given=new Set((await db.results()).filter(x=>x.board.some(b=>b.uid===u.id)).map(x=>x.mockId));
    return {list:(await db.mocks()).map(m=>({id:m.id,title:m.title,n:m.questions.length,minutes:m.minutes,done:given.has(m.id)}))};
  }));
  s.on('attempt',safe(async d=>{
    const u=await auth(d);if(!u)return {logout:true};
    const m=(await db.mocks()).find(x=>x.id===d.id);if(!m)return {error:'This mock has been removed'};
    const board=await mockBoard(m.id,u.id);
    if(d.view)return {board};
    const running=[...rooms.values()].find(x=>x.mockId===m.id&&x.status==='live'&&x.players[0].uid===u.id);
    if(running)return {code:running.code};
    let code;do{code=String(crypto.randomInt(100000,1000000));}while(rooms.has(code));
    const room={code,mockId:m.id,title:m.title,status:'live',end:Date.now()+m.minutes*60000,questions:m.questions,minutes:m.minutes,
      marks:m.marks,negative:m.negative,players:[{id:0,uid:u.id,name:u.name,ans:{},done:false}]};
    rooms.set(code,room);room.timer=setTimeout(()=>finish(room),m.minutes*60000);
    setTimeout(()=>rooms.delete(code),8*3600e3);
    return {code};
  }));
  s.on('join',safe(async d=>{
    const u=await auth(d);if(!u)return {logout:true};
    const room=rooms.get(String(d.code));
    if(!room){
      const old=await db.result(String(d.code));
      return old?{old:mineBoard(old,u.id)}:{error:'Room not found. Check the code.'};
    }
    let pl=room.players.find(x=>x.uid===u.id);
    if(!pl){
      if(room.status!=='wait')return {error:'The test has already started.'};
      if(room.players.length>=100)return {error:'The room is full.'};
      pl={id:room.players.length,uid:u.id,name:u.name,ans:{},done:false};
      room.players.push(pl);
    }
    r=room;p=pl;p.sid=s.id;s.join(r.code);
    setImmediate(()=>{send(r);if(r.status==='over')emitResult(r,p);});
    return {code:r.code,ans:p.ans,done:p.done,paper:r.status==='live'?paper(r):null};
  }));
  s.on('answer',d=>{
    if(!p||!d||r.status!=='live'||p.done)return;
    const q=r.questions[d.i];
    if(!q)return;
    if(d.o===null)delete p.ans[d.i];else if(q.options[d.o]!==undefined)p.ans[d.i]=d.o;
    send(r);
  });
  s.on('submit',()=>{
    if(!p||r.status!=='live')return;
    p.done=true;r.players.every(x=>x.done)?finish(r):send(r);
  });
});
srv.listen(process.env.PORT||3000,()=>console.log('Chal raha hai: http://localhost:'+(process.env.PORT||3000)));
