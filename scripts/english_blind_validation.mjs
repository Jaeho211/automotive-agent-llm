import {readFileSync,writeFileSync,mkdirSync,existsSync,realpathSync} from "node:fs";
import {resolve,dirname,relative,isAbsolute,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {createHash,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import {englishRevisionCandidate} from "./validate_phase1_training.mjs";
import {score} from "./phase1_benchmark.mjs";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const system='You are an automotive single-turn request classifier. Use only the provided tool schemas. Return exactly one JSON object with key tool_calls, an array containing zero or one item. Each item has exactly name and arguments. If the request cannot be represented as exactly one available valid call, return {"tool_calls":[]}. Do not invent missing information, execute actions, or report success. Preserve explicitly stated place text and ordered waypoints. Do not substitute an approximate value or a different function for an unsupported request.';
const hash=s=>createHash("sha256").update(s).digest("hex");
const jsonl=rows=>rows.map(x=>JSON.stringify(x)).join("\n")+"\n";
const read=p=>readFileSync(p,"utf8");
const loadLines=p=>read(p).trim().split("\n").map(JSON.parse);
const safeNew=p=>{const dest=resolve(realpathSync(dirname(resolve(p))),resolve(p).split(sep).at(-1)),rel=relative(realpathSync(root),dest);assert(rel===".."||rel.startsWith(".."+sep)||isAbsolute(rel),"output must be outside repository");assert(!existsSync(dest),"output exists");return dest;};
function makeBlind(rows,salt){
 const pairs=rows.map(r=>({id:hash(salt+"\0"+r.id).slice(0,32),r}));
 pairs.sort((a,b)=>a.id.localeCompare(b.id));assert.equal(new Set(pairs.map(p=>p.id)).size,rows.length);
 const prompts=pairs.map(({id,r})=>({id,messages:[{role:"system",content:system},{role:"user",content:r.utterance}],tools:r.tools}));
 const gold=pairs.map(({id,r})=>({id,request_id:r.id,profile:r.profile,category:r.category,tool_calls:r.tool_calls}));
 assert(prompts.every(p=>Object.keys(p).sort().join(",")==="id,messages,tools"));
 return {prompts,gold};
}
function adjudicate(prompts,gold,responses){
 const g=new Map(gold.map(r=>[r.id,r])),p=new Map(prompts.map(r=>[r.id,r])),seen=new Set(),details=[];
 assert.equal(g.size,1035);assert.equal(p.size,1035);assert([...g.keys()].every(id=>p.has(id)));
 for(const r of responses){assert.deepEqual(Object.keys(r).sort(),["id","response"]);assert(g.has(r.id)&&!seen.has(r.id),"unknown/duplicate response");assert.equal(typeof r.response,"string","raw string required");seen.add(r.id);
 const expected=g.get(r.id),s=score(r.response,p.get(r.id).tools,{tool_calls:expected.tool_calls});
 details.push({id:r.id,request_id:expected.request_id,category:expected.category,profile:expected.profile,...s,expected:{tool_calls:expected.tool_calls},response:r.response});}
 assert.equal(seen.size,1035,"incomplete response file");
 const group=xs=>({n:xs.length,exact:xs.filter(x=>x.exact).length,format_valid:xs.filter(x=>x.format_valid).length,schema_valid:xs.filter(x=>x.schema_valid).length});
 const mismatches=details.filter(x=>!x.exact);
 return {status:"teacher_agreement_only",final_accepted:0,overall:group(details),by_category:Object.fromEntries([...new Set(details.map(x=>x.category))].sort().map(c=>[c,group(details.filter(x=>x.category===c))])),mismatches,details};
}
const [cmd,a,b,c,d]=process.argv.slice(2);
if(cmd==="self-test"){
 const {rows,summary}=englishRevisionCandidate(),{prompts,gold}=makeBlind(rows,"test-only-salt");
 const oracle=adjudicate(prompts,gold,gold.map(g=>({id:g.id,response:JSON.stringify({tool_calls:g.tool_calls})})));
 const empty=adjudicate(prompts,gold,gold.map(g=>({id:g.id,response:'{"tool_calls":[]}'})));
 assert.equal(oracle.overall.exact,1035);assert.equal(empty.overall.exact,207);
 assert.equal(prompts.length,1035);console.log(JSON.stringify({...summary,blind_packet_self_test:"PASS",oracle:oracle.overall,always_no_call:empty.overall},null,2));
}else if(cmd==="export"){
 assert(a&&b,"export REVIEWER_DIR PRIVATE_DIR");const reviewer=safeNew(a),priv=safeNew(b);assert(reviewer!==priv&&!reviewer.startsWith(priv+sep)&&!priv.startsWith(reviewer+sep),"separate sibling directories required");
 const {rows,summary}=englishRevisionCandidate(),{prompts,gold}=makeBlind(rows,randomBytes(32).toString("hex"));
 mkdirSync(reviewer,{mode:0o700});mkdirSync(priv,{mode:0o700});
 const promptText=jsonl(prompts),goldText=jsonl(gold);
 writeFileSync(resolve(reviewer,"prompts.jsonl"),promptText,{flag:"wx",mode:0o600});writeFileSync(resolve(priv,"gold.jsonl"),goldText,{flag:"wx",mode:0o600});
 writeFileSync(resolve(priv,"manifest.json"),JSON.stringify({...summary,prompts_sha256:hash(promptText),gold_sha256:hash(goldText)},null,2)+"\n",{flag:"wx",mode:0o600});
 console.log(JSON.stringify({reviewer,private:priv,rows:1035,status:"exported_not_reviewed"}));
}else if(cmd==="score"){
 assert(a&&b&&c&&d,"score PROMPTS.jsonl GOLD.jsonl RESPONSES.jsonl REPORT.json");
 const manifest=JSON.parse(read(resolve(dirname(resolve(b)),"manifest.json")));assert.equal(hash(read(a)),manifest.prompts_sha256);assert.equal(hash(read(b)),manifest.gold_sha256);
 const report=adjudicate(loadLines(a),loadLines(b),loadLines(c));writeFileSync(d,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});console.log(JSON.stringify({status:report.status,overall:report.overall,by_category:report.by_category,mismatch_count:report.mismatches.length}));
}else throw Error("Usage: self-test | export REVIEWER_DIR PRIVATE_DIR | score PROMPTS GOLD RESPONSES REPORT");
