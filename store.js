// MONGODB_URI ho to MongoDB, warna memory (restart par data mit jata hai)
let ready=null;
const mem={users:[],results:[]};
if(process.env.MONGODB_URI){
  const {MongoClient}=require('mongodb'),c=new MongoClient(process.env.MONGODB_URI);
  ready=c.connect().then(async()=>{const db=c.db('mock');await db.collection('users').createIndex({phone:1},{unique:true});console.log('Database jud gaya');return db;});
  ready.catch(e=>console.error('Database error:',e.message));
}
const col=async n=>(await ready).collection(n);
const match=q=>x=>Object.keys(q).every(k=>x[k]===q[k]);
exports.user=async q=>ready?(await col('users')).findOne(q):mem.users.find(match(q));
exports.users=async()=>ready?(await col('users')).find().toArray():mem.users;
exports.saveUser=async u=>{
  if(ready){const {_id,...d}=u;return (await col('users')).updateOne({id:u.id},{$set:d},{upsert:true});}
  if(!mem.users.includes(u))mem.users.push(u);
};
exports.addResult=async r=>ready?(await col('results')).insertOne(r):mem.results.push(r);
exports.results=async()=>ready?(await col('results')).find().toArray():mem.results;
exports.result=async code=>ready?(await col('results')).findOne({code},{sort:{at:-1}}):[...mem.results].reverse().find(r=>r.code===code);
// user aur uske saved marks dono hatao
exports.removeUser=async id=>{
  if(ready){await(await col('users')).deleteOne({id});return(await col('results')).updateMany({},{$pull:{board:{uid:id}}});}
  mem.users=mem.users.filter(u=>u.id!==id);
  mem.results.forEach(r=>r.board=r.board.filter(b=>b.uid!==id));
};
exports.deleteUser=async id=>{
  if(ready)return (await col('users')).deleteOne({id});
  const i=mem.users.findIndex(u=>u.id===id);if(i>=0)mem.users.splice(i,1);
};
exports.mocks=async()=>ready?(await col('mocks')).find().toArray():(mem.mocks=mem.mocks||[]);
exports.addMock=async m=>ready?(await col('mocks')).insertOne(m):(await exports.mocks()).push(m);
exports.deleteMock=async id=>{
  if(ready)return (await col('mocks')).deleteOne({id});
  mem.mocks=(await exports.mocks()).filter(m=>m.id!==id);
};
