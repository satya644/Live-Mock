// Format: "1. sawal" / "A) option" / "Ans: B"  ya end mein "Answer Key" ke neeche "1-B 2-C"
exports.parse=text=>{
  const [body,keyText='']=String(text).split(/^\s*answer\s*key.*$/im);
  const key={};for(const m of keyText.matchAll(/(\d+)\s*[-.):]?\s*\(?([A-D])\b/gi))key[m[1]]=m[2].toUpperCase();
  const list=[];let c,m;
  for(const line of body.split('\n').map(x=>x.replace(/^[\s●•▪◦]+/,'').trim()).filter(Boolean)){
    if(/^section\s*\d+\s*:/i.test(line))c=null;
    else if((m=line.match(/^(?:Q\.?\s*)?(\d+)\s*[.)](?!\d)\s*(.*)/i))&&(!list.length||+m[1]===+list[list.length-1].n+1)){c={n:m[1],q:m[2],options:[]};list.push(c);}
    else if(!c)continue;
    else if(m=line.match(/^(?:ans(?:wer)?|correct)\s*[:\-]\s*\(?([A-D])\b/i))c.a=m[1].toUpperCase();
    else if(m=line.match(/^\(?([A-D])[).]\s*(.*)/))c.options.push(m[2]);
    else if(c.options.length)c.options[c.options.length-1]+=' '+line;
    else c.q+=' '+line;
  }
  const errors=list.length?[]:['Koi question nahi mila'];
  const questions=list.map(x=>{
    const answer='ABCD'.indexOf(x.a||key[x.n]||'-');
    if(x.options.length<2)errors.push('Q'+x.n+': options nahi mile');
    else if(answer<0||answer>=x.options.length)errors.push('Q'+x.n+': answer nahi mila');
    return {q:x.q,options:x.options,answer};
  });
  return {questions,errors};
};
// ek line mein likhe options ko alag lines par lao
exports.clean=t=>t.replace(/\u200b/g,'').replace(/[ \t]+(?=\(?[B-D]\)\s)/g,'\n').trim();
