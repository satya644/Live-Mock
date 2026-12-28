// MONGODB_URI ho to MongoDB, warna memory. Connection toote to agli request par dobara judta hai.
const URI=process.env.MONGODB_URI,mem={users:[],results:[],mocks:[]};
let ready=null;
function open(){
  if(!ready)ready=(async()=>{ // galat link par server crash na ho
    const {MongoClient}=require('mongodb'),c=new MongoClient(URI,{serverSelectionTimeoutMS:8000});
    await c.connect();
    const db=c.db('mock');
    await db.collection('users').createIndex({phone:1},{unique:true}).catch(e=>console.error('Index:',e.message));
    console.log('Database jud gaya');return db;
  })().catch(e=>{ready=null;console.error('Database error:',e.message);throw e;});
  return ready;
}
if(URI)open().catch(()=>{});
const col=async n=>(await open()).collection(n);
const match=q=>x=>Object.keys(q).every(k=>x[k]===q[k]);
const all=async n=>URI?(await col(n)).find().toArray():mem[n];
const add=async(n,x)=>URI?(await col(n)).insertOne(x):mem[n].push(x);
const del=async(n,id)=>URI?(await col(n)).deleteOne({id}):void(mem[n]=mem[n].filter(x=>x.id!==id));
exports.user=async q=>URI?(await col('users')).findOne(q):mem.users.find(match(q));
exports.users=()=>all('users');
exports.saveUser=async u=>{
  if(URI){const {_id,...d}=u;return (await col('users')).updateOne({id:u.id},{$set:d},{upsert:true});}
  if(!mem.users.includes(u))mem.users.push(u);
};
exports.deleteUser=id=>del('users',id);
exports.mocks=()=>all('mocks');
exports.addMock=m=>add('mocks',m);
exports.deleteMock=id=>del('mocks',id);
exports.renameMock=async(id,title)=>{
  if(URI)return (await col('mocks')).updateOne({id},{$set:{title}});
  const m=mem.mocks.find(x=>x.id===id);if(m)m.title=title;
};
exports.addResult=r=>add('results',r);
exports.results=()=>all('results');
exports.result=async code=>URI?(await col('results')).findOne({code},{sort:{at:-1}}):[...mem.results].reverse().find(r=>r.code===code);
