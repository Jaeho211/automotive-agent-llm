import {readFileSync,writeFileSync,mkdirSync,realpathSync,existsSync} from "node:fs";
import {resolve,dirname,isAbsolute,relative,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {load,validSchema} from "./phase1_benchmark.mjs";
const LANGS=["ko","en"];
const STYLES=["direct","conversational","short","indirect"];
const PLACES={ko:["가람 광장","솔빛 도서관","푸른별 문화관","새봄 공원"],en:["Maple Plaza","Cedar Library","Silverleaf Museum","Willow Park"]};
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const key=x=>JSON.stringify(canonical(x));
const uniq=xs=>[...new Map(xs.map(x=>[key(x),x])).values()];
function hash(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return h>>>0}
function product(xs){let out=[[]];for(const a of xs){out=out.flatMap(row=>a.map(v=>[...row,v]));assert(out.length<=30000,"candidate product exceeds bound")}return out}
const allowedKeys=new Set(["type","description","enum","const","minimum","maximum","multipleOf","minLength","maxLength","properties","required","additionalProperties","oneOf","maxItems","items"]);
function domain(s,lang,path=""){
 for(const k of Object.keys(s))assert(allowedKeys.has(k),"unsupported schema keyword "+path+":"+k);
 let out;
 if(Object.hasOwn(s,"const"))out=[s.const];
 else if(s.enum)out=s.enum;
 else if(s.oneOf)out=s.oneOf.flatMap(x=>domain(x,lang,path));
 else if(s.type==="boolean")out=[false,true];
 else if(s.type==="number"||s.type==="integer"){
  assert(Number.isFinite(s.minimum)&&Number.isFinite(s.maximum)&&Number.isFinite(s.multipleOf)&&s.multipleOf>0,"unbounded numeric field "+path);
  const lo=Math.ceil(s.minimum/s.multipleOf-1e-9),hi=Math.floor(s.maximum/s.multipleOf+1e-9);
  assert(hi>=lo&&hi-lo<=200,"numeric grid out of bounds "+path);
  out=Array.from({length:hi-lo+1},(_,i)=>Number(((lo+i)*s.multipleOf).toFixed(10)));
 }else if(s.type==="string"){
  assert(path==="destination"||path==="waypoints[]","no approved string bank for "+path);
  out=PLACES[lang];
 }else if(s.type==="array"){
  assert(Number.isInteger(s.maxItems)&&s.maxItems>=1&&s.maxItems<=2&&s.items,"unsupported array "+path);
  const a=domain(s.items,lang,path+"[]");
  // Empty optional arrays are omitted, not expressed as an invisible argument.
  out=Array.from({length:s.maxItems},(_,i)=>product(Array.from({length:i+1},()=>a))).flat().filter(v=>uniq(v).length===v.length);
 }else if(s.type==="object"){
  assert(s.additionalProperties===false,"object must be closed "+path);
  const entries=Object.entries(s.properties||{});
  const req=new Set(s.required||[]);
  assert([...req].every(k=>Object.hasOwn(s.properties||{},k)),"invalid required fields");
  const dims=entries.map(([k,v])=>{const a=domain(v,lang,path?path+"."+k:k);return req.has(k)?a:[undefined,...a]});
  out=product(dims).map(values=>Object.fromEntries(entries.flatMap(([k],i)=>values[i]===undefined?[]:[[k,values[i]]])));
 }else throw Error("unsupported schema type "+path);
 const valid=uniq(out).filter(v=>validSchema(s,v));
 assert(valid.length>0,"no valid values "+path);
 return valid;
}
function coherent(name,args){
 if(name==="request_ad_lane_follow")return !(args.way_point||[]).some(p=>key(p)===key(args.end_pose));
 if(name==="request_ad_destination")return !(args.waypoints||[]).includes(args.destination);
 return true;
}
// Features are observable marginal values, not a claim of exhaustive joint coverage.
function features(profile,args,schema){
 const f=[["profile:"+profile,7]];
 for(const [k,p] of Object.entries(schema.properties||{})){
  if(!Object.hasOwn(args,k)){f.push(["presence:"+k+":omitted",4]);continue}
  const v=args[k];
  if(p.type==="array"){
   f.push(["length:"+k+":"+v.length,5]);
   v.forEach((item,i)=>{f.push(["item:"+k+":"+i+":"+key(item),2]);});
  }else{
   f.push(["value:"+k+":"+key(v),p.enum||p.type==="boolean"||p.type==="object"?5:2]);
   if(typeof v==="number"&&!p.enum){
    if(v===p.minimum)f.push(["boundary:"+k+":min",6]);
    if(v===p.maximum)f.push(["boundary:"+k+":max",6]);
    if(v===p.minimum+(p.maximum-p.minimum)/2)f.push(["boundary:"+k+":mid",5]);
   }
  }
 }
 f.push(["label:"+key(args),2]);
 return f;
}
function context(split,profiles){
 const seen=split.rows.filter(r=>r.partition==="seen");
 assert(seen.length===69,"expected frozen 69 seen tools");
 const names=new Set(seen.map(r=>r.name));
 assert(names.size===seen.length,"duplicate seen name");
 const byProfile=Object.fromEntries(Object.entries(profiles).map(([id,list])=>[id,new Map(list.filter(t=>names.has(t.function.name)).map(t=>[t.function.name,t.function]))]));
 for(const row of seen){
  const actual=Object.keys(byProfile).filter(p=>byProfile[p].has(row.name)).sort();
  assert(key(actual)===key([...row.available_profiles].sort()),"profile mismatch "+row.name);
 }
 return {seen:[...seen].sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0),names,byProfile};
}
function validatePlanRow(row,ctx){
 assert(row.category==="positive"&&row.tool_calls.length===1,"positive only");
 assert(LANGS.includes(row.language)&&STYLES.includes(row.style),"invalid language/style");
 const available=ctx.byProfile[row.profile];assert(available,"unknown profile");
 const c=row.tool_calls[0],fn=available.get(c.name);
 assert(ctx.names.has(c.name)&&fn,"held-out/unknown/unavailable tool "+c.name);
 assert(validSchema(fn.parameters,c.arguments)&&coherent(c.name,c.arguments),"invalid arguments "+c.name);
 assert(key(row.candidate_names)===key([...available.keys()].sort()),"candidate exposure/order mismatch");
 return fn;
}
function teacherRecord(row,ctx){
 const fn=validatePlanRow(row,ctx),args=row.tool_calls[0].arguments;
 // Only this one seen intent and supplied values; never include candidate names,
 // split metadata, evaluation cases, or other tool definitions.
 return {request_id:row.request_id,language:row.language,style:row.style,intent_description:fn.description,
  arguments:Object.fromEntries(Object.entries(args).map(([k,v])=>[k,{value:v,meaning:fn.parameters.properties[k].description||({end_pose:"Explicit fictional map x/y coordinates",way_point:"Ordered fictional map waypoint coordinates"}[k]||k)}]))};
}
function makeLegacyPlan(split,profiles,policy,tier,seed=20261201){
 assert(Number.isSafeInteger(seed)&&seed>=0,"invalid seed");
 assert(policy.track==="expanded"&&key(policy.positive_styles)===key(STYLES)&&policy.language_weights.ko===0.5&&policy.language_weights.en===0.5,"policy mismatch");
 const rounds=policy.tiers.find(t=>t.id===tier)?.slots_per_tool_language_style;
 assert(Number.isInteger(rounds)&&rounds>0&&rounds<=12,"invalid tier");
 const ctx=context(split,profiles),rows=[],familyIds=new Map(),pools=new Map(),counts=new Map(),featuresByTool=new Map();
 const nextId=()=>String(rows.length+1).padStart(6,"0");
 for(const r of ctx.seen){
  const possible=new Set();
  for(const lang of LANGS){
   const candidates=[];
   for(const [profile,list] of Object.entries(ctx.byProfile)){
    const fn=list.get(r.name);if(!fn)continue;
    for(const args of domain(fn.parameters,lang).filter(a=>coherent(r.name,a))){
     const fs=features(profile,args,fn.parameters);
     fs.forEach(([f])=>possible.add(f));
     candidates.push({profile,args,fs,tie:hash(seed+"|"+r.name+"|"+lang+"|"+profile+"|"+key(args))});
    }
   }
   assert(candidates.length>0,"no pool "+r.name);
   pools.set(r.name+"|"+lang,candidates);
  }
  featuresByTool.set(r.name,possible);counts.set(r.name,new Map());
 }
 for(let round=0;round<rounds;round++)for(const r of ctx.seen)for(const lang of LANGS)for(const style of STYLES){
  const pool=pools.get(r.name+"|"+lang),hits=counts.get(r.name);
  let best=null,bestScore=-Infinity,bestTie=Infinity;
  for(const c of pool){
   let score=0;
   for(const [f,w] of c.fs)score+=w/(1+(hits.get(f)||0))+w/(1+(hits.get(lang+"|"+f)||0));
   const tie=hash(c.tie+"|"+round+"|"+style);
   if(score>bestScore+1e-10||Math.abs(score-bestScore)<=1e-10&&tie<bestTie){best=c;bestScore=score;bestTie=tie}
  }
  for(const [f] of best.fs){hits.set(f,(hits.get(f)||0)+1);const k=lang+"|"+f;hits.set(k,(hits.get(k)||0)+1)}
  const sig=r.name+"|"+key(best.args);
  if(!familyIds.has(sig))familyIds.set(sig,"train-family-"+String(familyIds.size+1).padStart(6,"0"));
  const row={request_id:"train-"+seed+"-"+nextId(),family_id:familyIds.get(sig),language:lang,style,profile:best.profile,category:"positive",tool_calls:[{name:r.name,arguments:best.args}],candidate_names:[...ctx.byProfile[best.profile].keys()].sort(),sampling_tags:best.fs.map(([f])=>f)};
  validatePlanRow(row,ctx);rows.push(row);
 }
 const count=(xs,fn)=>xs.reduce((a,x)=>{const k=fn(x);a[k]=(a[k]||0)+1;return a},Object.create(null));
 const byTool=count(rows,r=>r.tool_calls[0].name);
 const cells=count(rows,r=>r.tool_calls[0].name+"|"+r.language+"|"+r.style);
 assert(Object.keys(cells).length===69*2*4&&Object.values(cells).every(n=>n===rounds),"allocation mismatch");
 const coverage=ctx.seen.map(r=>{
  const possible=featuresByTool.get(r.name),hits=counts.get(r.name);
  const missing=[...possible].filter(f=>!hits.has(f));
  const metric=prefix=>({available:[...possible].filter(f=>f.startsWith(prefix)).length,covered:[...possible].filter(f=>f.startsWith(prefix)&&hits.has(f)).length});
  return {tool:r.name,positive:byTool[r.name],profiles:metric("profile:"),sampled_labels:metric("label:"),argument_values:metric("value:"),boundaries:metric("boundary:"),optional_presence:metric("presence:"),array_lengths:metric("length:"),missing_features:missing};
 });
 const summary={tier,seed,status:"positive_plan_only",positive:rows.length,no_call_planned:Math.round(rows.length*policy.no_call_fraction/(1-policy.no_call_fraction)),teacher_utterances:0,by_language:count(rows,r=>r.language),by_style:count(rows,r=>r.style),by_tool:byTool,by_profile:count(rows,r=>r.profile),unique_label_families:familyIds.size,coverage};
 return {rows,summary,ctx};
}
function legacyPolicy(policy){return {...policy,language_weights:{ko:0.5,en:0.5},teacher:{...policy.teacher,request_source:"frozen_requests_v1"}}}
function makePlan(split,profiles,policy,tier,seed=20261201){
 if(policy.language_weights.ko===0.5&&policy.language_weights.en===0.5)return makeLegacyPlan(split,profiles,policy,tier,seed);
 assert(key(policy.language_weights)===key({en:1}),"English-only policy required");
 // Project the deterministic historical plan rather than regenerate existing IDs
 // or alter their arguments. The legacy plan is never exported by the active CLI.
 const legacy=makeLegacyPlan(split,profiles,legacyPolicy(policy),tier,seed);
 const rows=legacy.rows.filter(r=>r.language==="en");
 const count=(fn)=>rows.reduce((o,r)=>(o[fn(r)]=(o[fn(r)]||0)+1,o),{});
 const rounds=policy.tiers.find(t=>t.id===tier).slots_per_tool_language_style;
 const byTool=count(r=>r.tool_calls[0].name),cells=count(r=>r.tool_calls[0].name+"|"+r.style);
 assert(rows.length===69*4*rounds&&Object.keys(cells).length===69*4&&Object.values(cells).every(n=>n===rounds),"English allocation");
 const coverage=legacy.ctx.seen.map(r=>{
  const possible=new Set(),hits=new Set();
  for(const [profile,list] of Object.entries(legacy.ctx.byProfile)){const fn=list.get(r.name);if(!fn)continue;for(const args of domain(fn.parameters,"en").filter(a=>coherent(r.name,a)))for(const [f] of features(profile,args,fn.parameters))possible.add(f);}
  for(const row of rows.filter(x=>x.tool_calls[0].name===r.name))for(const f of row.sampling_tags)hits.add(f);
  const metric=prefix=>({available:[...possible].filter(f=>f.startsWith(prefix)).length,covered:[...possible].filter(f=>f.startsWith(prefix)&&hits.has(f)).length});
  return {tool:r.name,positive:byTool[r.name],profiles:metric("profile:"),sampled_labels:metric("label:"),argument_values:metric("value:"),boundaries:metric("boundary:"),optional_presence:metric("presence:"),array_lengths:metric("length:"),missing_features:[...possible].filter(f=>!hits.has(f))};
 });
 return {rows,ctx:legacy.ctx,legacy,summary:{tier,seed,status:"positive_plan_only",positive:rows.length,no_call_planned:Math.round(rows.length*policy.no_call_fraction/(1-policy.no_call_fraction)),teacher_utterances:0,by_language:{en:rows.length},by_style:count(r=>r.style),by_tool:byTool,by_profile:count(r=>r.profile),unique_label_families:new Set(rows.map(r=>r.family_id)).size,coverage}};
}
function makePackets(plan,batchSize=32){
 assert(Number.isInteger(batchSize)&&batchSize>=1&&batchSize<=128,"batch size out of bounds");
 const out=[];
 for(let i=0;i<plan.rows.length;i+=batchSize){
  const records=plan.rows.slice(i,i+batchSize).map(r=>teacherRecord(r,plan.ctx));
  out.push({batch_id:"positive-"+String(out.length+1).padStart(4,"0"),records});
 }
 return out;
}
function legacySelfTest(split,profiles,policy){
 const pilot=makePlan(split,profiles,policy,"pilot"),main=makePlan(split,profiles,policy,"main");
 assert(pilot.rows.length===1656&&main.rows.length===6624,"unexpected tier size");
 assert(key(main.rows.slice(0,pilot.rows.length))===key(pilot.rows),"main is not nested");
 assert(key(makePlan(split,profiles,policy,"pilot").rows)===key(pilot.rows),"nondeterministic plan");
 assert(pilot.summary.by_language.ko===828&&pilot.summary.by_language.en===828,"language mismatch");
 assert(pilot.summary.coverage.every(c=>c.profiles.covered===c.profiles.available),"pilot profile coverage incomplete");
 assert(new Set(main.rows.map(r=>r.request_id)).size===main.rows.length,"duplicate request id");
 const packets=makePackets(pilot);assert(packets.length===52,"batch count");
 const packetRows=packets.flatMap(p=>p.records);assert(packetRows.length===pilot.rows.length&&packetRows.every((p,i)=>p.request_id===pilot.rows[i].request_id),"packet coverage");
 assert(packetRows.every(p=>key(Object.keys(p).sort())===key(["arguments","intent_description","language","request_id","style"])),"teacher fields not allowlisted");
 const held=split.rows.find(r=>r.partition!=="seen").name;
 const row=pilot.rows[0],bad=[
  {...row,tool_calls:[{name:held,arguments:{}}]},
  {...row,candidate_names:[...row.candidate_names,held]},
  {...row,tool_calls:[{name:row.tool_calls[0].name,arguments:{unexpected:true}}]},
  {...row,profile:"invalid_profile"}
 ];
 const unavailable=pilot.rows.find(r=>Object.values(pilot.ctx.byProfile).some(p=>!p.has(r.tool_calls[0].name)));
 assert(unavailable,"missing unavailable test fixture");
 const absentProfile=Object.keys(pilot.ctx.byProfile).find(p=>!pilot.ctx.byProfile[p].has(unavailable.tool_calls[0].name));
 bad.push({...unavailable,profile:absentProfile,candidate_names:[...pilot.ctx.byProfile[absentProfile].keys()].sort()});
 for(const b of bad){let rejected=false;try{teacherRecord(b,pilot.ctx)}catch{rejected=true}assert(rejected,"negative fixture accepted")}
 let rejected=false;try{domain({type:"string"},"ko","unexpected")}catch{rejected=true}assert(rejected,"unbounded strings accepted");
 return {pilot:pilot.summary,main:main.summary,packets:packets.length};
}

function selfTest(split,profiles,policy){
 if(policy.language_weights.ko===0.5)return legacySelfTest(split,profiles,policy);
 const pilot=makePlan(split,profiles,policy,"pilot"),main=makePlan(split,profiles,policy,"main");
 assert(pilot.rows.length===828&&main.rows.length===3312,"English tier sizes");
 assert(key(main.rows.slice(0,pilot.rows.length))===key(pilot.rows),"English nested prefix");
 assert(pilot.rows.every(r=>r.language==="en")&&main.rows.every(r=>r.language==="en"),"English only");
 assert(key(pilot.rows)===key(makePlan(split,profiles,policy,"pilot").rows),"English deterministic");
 const packets=makePackets(pilot,policy.teacher.batch_size_suggested);
 assert(packets.flatMap(p=>p.records).length===828&&packets.every(p=>p.records.every(r=>r.language==="en")),"English teacher packets");
 legacySelfTest(split,profiles,legacyPolicy(policy));
 return {pilot:pilot.summary,main:main.summary,packets:packets.length};
}
export {makePlan,makeLegacyPlan,legacyPolicy,makePackets,selfTest,validatePlanRow,teacherRecord,domain};
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const digest=b=>createHash("sha256").update(b).digest("hex");
const json=v=>JSON.stringify(v,null,2)+"\n";
function main(){
 const [tier,out,seedArg]=process.argv.slice(2);
 const {split,profiles,policy:benchmarkPolicy}=load();
 const specPath=resolve(root,"training/phase1.5/policy.json"),specBytes=readFileSync(specPath);
 const spec=JSON.parse(specBytes);
 if(tier==="self-test"){const t=selfTest(split,profiles,spec);console.log(JSON.stringify({status:"PASS",pilot:t.pilot.positive,main:t.main.positive,pilot_batches:t.packets}));return}
 assert(["pilot","main"].includes(tier)&&out,"Usage: node scripts/plan_phase1_training.mjs pilot|main NEW_OUTSIDE_REPO_DIR [seed] | self-test");
 const target=resolve(out),parent=realpathSync(dirname(target)),dest=resolve(parent,target.split(sep).at(-1)),repo=realpathSync(root);
 const rel=relative(repo,dest);assert(rel===".."||rel.startsWith(".."+sep)||isAbsolute(rel),"output must be outside repository");
 assert(!existsSync(dest),"output directory already exists");
 assert(!execFileSync("git",["status","--porcelain","--untracked-files=no"],{cwd:root,encoding:"utf8"}).trim(),"tracked files modified; commit before planning");
 const plan=makePlan(split,profiles,spec,tier,seedArg===undefined?20261201:Number(seedArg));
 const packets=makePackets(plan,spec.teacher.batch_size_suggested);
 mkdirSync(dest);mkdirSync(resolve(dest,"teacher_batches"));
 const hashes={};
 const save=(name,body)=>{writeFileSync(resolve(dest,name),body,{flag:"wx"});hashes[name]=digest(body)};
 save("plan.jsonl",plan.rows.map(r=>JSON.stringify(r)).join("\n")+"\n");
 save("summary.json",json(plan.summary));
 for(const p of packets)save("teacher_batches/"+p.batch_id+".json",json(p));
 save("teacher-prompt.md",readFileSync(resolve(root,"training/phase1.5/teacher-prompt.md"),"utf8"));
 const manifest={status:"positive_plan_only",repository_commit:execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8"}).trim(),policy_sha256:digest(specBytes),benchmark_policy_sha256:digest(readFileSync(resolve(root,"benchmarks/phase1.3/policy.json"))),source_files:benchmarkPolicy.source_files,seed:plan.summary.seed,tier,teacher_batches:packets.length,positive:plan.rows.length,no_call_planned:plan.summary.no_call_planned,teacher_utterances:0,files_sha256:hashes};
 writeFileSync(resolve(dest,"manifest.json"),json(manifest),{flag:"wx"});
 console.log(JSON.stringify({out:dest,positive:plan.rows.length,batches:packets.length,teacher_utterances:0}));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main();
