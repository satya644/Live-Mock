const express=require('express'),http=require('http'),crypto=require('crypto');
const {Server}=require('socket.io');
const pdf=async b=>{const m=await import('mupdf'),d=m.Document.openDocument(b,'application/pdf');let t='';for(let i=0;i<d.countPages();i++)t+=d.loadPage(i).toStructuredText().asText()+'\n';return t;};
const parse=require('./parse');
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
  const board=r.players.map(p=>{
    let right=0,wrong=0;
    r.questions.forEach((q,i)=>{if(p.ans[i]!==undefined)p.ans[i]===q.answer?right++:wrong++;});
    return {id:p.id,name:p.name,right,wrong,score:right*r.marks-wrong*r.negative,acc:right+wrong?Math.round(100*right/(right+wrong)):0};
  }).sort((a,b)=>b.score-a.score);
  return {board,key:r.questions};
}
function emitResult(r,p){io.to(p.sid).emit('result',{...result(r),you:p.id,ans:p.ans});}
function finish(r){
  if(r.status!=='live')return;
  r.status='over';clearTimeout(r.timer);send(r);
  r.players.forEach(p=>emitResult(r,p));
  io.of('/admin').to('admin:'+r.code).emit('board',result(r).board);
}
io.of('/admin').use((s,next)=>{
  const ip=s.handshake.headers['x-forwarded-for']||s.handshake.address;
  const f=fails.get(ip)||0;
  if(f>=10)return next(new Error('Bahut galat koshish. Server restart karo.'));
  const h=x=>crypto.createHash('sha256').update(String(x)).digest();
  if(crypto.timingSafeEqual(h(s.handshake.auth.password),h(PASS)))return next();
  fails.set(ip,f+1);next(new Error('Password galat hai'));
}).on('connection',s=>{
  let r;
  s.on('pdf',async(buf,cb)=>{
    try{cb({text:parse.clean(await pdf(buf))});}
    catch(e){cb({error:'PDF padh nahi paya'});}
  });
  s.on('create',(d,cb)=>{
    const {questions,errors}=parse.parse(d.text);
    if(errors.length)return cb({error:errors.slice(0,8).join('\n')});
    let code;do{code=String(crypto.randomInt(100000,1000000));}while(rooms.has(code));
    r={code,status:'wait',end:0,players:[],questions,minutes:Math.min(Math.max(+d.minutes||30,1),300),
      marks:+d.marks||1,negative:Math.abs(+d.negative||0)};
    rooms.set(code,r);s.join('admin:'+code);cb({code});send(r);
  });
  s.on('watch',code=>{const x=rooms.get(code);if(!x)return;r=x;s.join('admin:'+code);send(r);
    if(r.status==='over')s.emit('board',result(r).board);});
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
  s.on('join',(d,cb)=>{
    if(typeof cb!=='function'||!d)return;
    const room=rooms.get(String(d.code));
    if(!room)return cb({error:'Ye room nahi mila. Code check karo.'});
    let pl=room.players.find(x=>x.token===d.token);
    if(!pl){
      if(room.status!=='wait')return cb({error:'Test shuru ho chuka hai.'});
      if(room.players.length>=100)return cb({error:'Room full hai.'});
      pl={id:room.players.length,name:String(d.name||'Student').slice(0,20),token:crypto.randomUUID(),ans:{},done:false};
      room.players.push(pl);
    }
    r=room;p=pl;p.sid=s.id;s.join(r.code);
    cb({token:p.token,code:r.code,ans:p.ans,done:p.done,paper:r.status==='live'?paper(r):null});
    send(r);if(r.status==='over')emitResult(r,p);
  });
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
