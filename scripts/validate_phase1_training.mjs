import {readFileSync,writeFileSync,mkdirSync,realpathSync,existsSync} from "node:fs";
import {resolve,dirname,relative,sep,isAbsolute} from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
import {load,validSchema} from "./phase1_benchmark.mjs";
import {makePlan,legacyPolicy,domain,validatePlanRow,teacherRecord} from "./plan_phase1_training.mjs";
const STYLES=["direct","conversational","short","indirect"];
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const key=x=>JSON.stringify(canonical(x));
const uniq=xs=>[...new Map(xs.map(x=>[key(x),x])).values()];
function hash(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return h>>>0}
function coherent(name,args){
 if(name==="request_ad_lane_follow")return !(args.way_point||[]).some(p=>key(p)===key(args.end_pose));
 if(name==="request_ad_destination")return !(args.waypoints||[]).includes(args.destination);
 return true;
}

const NEG=["unavailable_tool","unsupported_argument","needs_clarification","out_of_scope","multi_call_out_of_scope"];
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const stable=x=>JSON.stringify(canonical(x));
const tally=(rows,fn)=>rows.reduce((o,r)=>{const k=fn(r);o[k]=(o[k]||0)+1;return o},Object.create(null));
const normalized=s=>s.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\s]+/gu,"");
const schemaFor=(ctx,profile,name)=>ctx.byProfile[profile]?.get(name);
function scenarioKey(s){return stable(s)}
function negValidate(row,ctx){
 check(NEG.includes(row.category)&&Array.isArray(row.tool_calls)&&row.tool_calls.length===0,"negative gold/category");
 check(["ko","en"].includes(row.language)&&STYLES.includes(row.style),"negative language/style");
 const available=ctx.byProfile[row.profile];check(available,"negative profile");
 check(stable(row.candidate_names)===stable([...available.keys()].sort()),"negative candidate exposure");
 const s=row.scenario;check(s&&typeof s==="object","missing scenario");
 const seenCall=c=>c&&ctx.names.has(c.name)&&c.arguments&&typeof c.arguments==="object";
 const validCall=(p,c)=>seenCall(c)&&schemaFor(ctx,p,c.name)&&validSchema(schemaFor(ctx,p,c.name).parameters,c.arguments)&&coherent(c.name,c.arguments);
 if(row.category==="out_of_scope"){check(typeof s.topic==="string"&&typeof s.task==="string"&&!s.calls,"bad OOS");return}
 if(row.category==="multi_call_out_of_scope"){
  check(Array.isArray(s.calls)&&s.calls.length===2&&s.calls[0].name!==s.calls[1].name&&s.calls.every(c=>validCall(row.profile,c)),"invalid multi-call");
  const domains=s.calls.map(c=>ctx.seen.find(r=>r.name===c.name).domain);
  check(domains[0]!==domains[1],"multi-call domains must differ");return
 }
 const c=s.call;check(seenCall(c),"non-seen scenario");
 if(row.category==="unavailable_tool"){check(!available.has(c.name)&&validCall(s.origin_profile,c),"not unavailable or origin invalid");return}
 const fn=available.get(c.name);check(fn,"negative target absent");
 check(s.original&&s.original.name===c.name&&validCall(row.profile,s.original),"invalid original positive");
 check(!validSchema(fn.parameters,c.arguments),"negative args unexpectedly valid");
 const diff=Object.keys({...s.original.arguments,...c.arguments}).filter(k=>stable(s.original.arguments[k])!==stable(c.arguments[k]));
 check(diff.length===1&&diff[0]===s.field,"negative must change exactly one field");
 if(row.category==="needs_clarification"){
  check(fn.parameters.required.includes(s.field)&&!Object.hasOwn(c.arguments,s.field),"required field not missing");
  const variants=domain(fn.parameters.properties[s.field],row.language,s.field).filter(v=>validSchema(fn.parameters,{...c.arguments,[s.field]:v})&&coherent(c.name,{...c.arguments,[s.field]:v}));
  check(variants.length>=2,"missing field has no alternatives");
 }else{
  const prop=fn.parameters.properties[s.field];
  check(typeof c.arguments[s.field]==="number"&&Number.isFinite(c.arguments[s.field])&&Number.isFinite(prop.minimum)&&Number.isFinite(prop.maximum)&&(c.arguments[s.field]<prop.minimum||c.arguments[s.field]>prop.maximum),"not explicit out-of-range numeric");
 }
}
function buildLegacyNegatives(positive,bank,policy){
 const ctx=positive.ctx,seed=positive.summary.seed,tier=positive.summary.tier;
 const total=positive.summary.no_call_planned;
 check(total%2===0,"negative language balance impossible");
 const profiles=Object.keys(ctx.byProfile).sort(),all=[];
 const tasks=["define a word or concept","explain how something works","give a short example","translate a generic term","suggest a mnemonic","compare two general concepts","ask a trivia question","tell a short fictional story"];
 const topics=["volcanoes","rainbows","butterflies","fractions","paper folding","ocean tides","photosynthesis","chess rules","musical scales","cloud formation","origami","the alphabet","prime numbers","geometry","fables","painting techniques","the water cycle","plant roots","constellations","puzzles","the seasons","grammar","word origins","rhyming words","animal habitats"];
 for(const lang of ["ko","en"]){
  const pools=Object.fromEntries(NEG.map(c=>[c,new Map()]));
  function put(category,profile,scenario){const r={category,profile,scenario};pools[category].set(scenarioKey(r),r)}
  const positives=bank.rows.filter(r=>r.language===lang);
  for(const r of positives){
   const c=r.tool_calls[0],fn=schemaFor(ctx,r.profile,c.name);
   for(const profile of profiles)if(!schemaFor(ctx,profile,c.name))put("unavailable_tool",profile,{call:c,origin_profile:r.profile});
   for(const [field,prop] of Object.entries(fn.parameters.properties)){
    if(Number.isFinite(prop.minimum)&&Number.isFinite(prop.maximum)&&typeof c.arguments[field]==="number"){
     const delta=prop.multipleOf||1;
     for(const v of [prop.minimum-delta,prop.maximum+delta])put("unsupported_argument",r.profile,{call:{name:c.name,arguments:{...c.arguments,[field]:v}},original:c,field});
    }
    if(fn.parameters.required.includes(field)){
     const args={...c.arguments};delete args[field];
     const variants=domain(prop,lang,field).filter(v=>validSchema(fn.parameters,{...args,[field]:v})&&coherent(c.name,{...args,[field]:v}));
     if(variants.length>=2)put("needs_clarification",r.profile,{call:{name:c.name,arguments:args},original:c,field});
    }
   }
  }
  for(const profile of profiles){
   const unique=[...new Map(positives.filter(r=>r.profile===profile).map(r=>[stable(r.tool_calls[0]),r.tool_calls[0]])).values()];
   for(let i=0;i<unique.length;i++){
    const a=unique[i],ad=ctx.seen.find(r=>r.name===a.name).domain;
    for(let j=i+1;j<unique.length&&j<i+35;j++){
     const b=unique[j],bd=ctx.seen.find(r=>r.name===b.name).domain;
     if(ad!==bd)put("multi_call_out_of_scope",profile,{calls:[a,b]});
    }
   }
  }
  for(let i=0;i<topics.length;i++)for(let j=0;j<tasks.length;j++)put("out_of_scope",profiles[(i+j)%profiles.length],{topic:topics[i],task:tasks[j]});
  const arrays=Object.fromEntries(NEG.map(c=>[c,[...pools[c].values()].sort((a,b)=>hash(seed+"|"+lang+"|"+scenarioKey(a))-hash(seed+"|"+lang+"|"+scenarioKey(b)))]));
  const used=new Map();const family=new Map();
  // Each language has the same category round-robin, stable across tier size.
  for(let i=0;i<total/2;i++){
   const category=NEG[i%NEG.length],idx=used.get(category)||0,chosen=arrays[category][idx];
   check(chosen,"insufficient unique scenarios "+lang+" "+category);
   used.set(category,idx+1);
   const sig=category+"|"+scenarioKey(chosen.scenario);
   if(!family.has(sig))family.set(sig,"neg-family-"+lang+"-"+String(family.size+1).padStart(5,"0"));
   const row={request_id:"neg-"+seed+"-"+lang+"-"+String(i+1).padStart(5,"0"),family_id:family.get(sig),language:lang,style:STYLES[Math.floor(i/NEG.length)%STYLES.length],profile:chosen.profile,category,tool_calls:[],candidate_names:[...ctx.byProfile[chosen.profile].keys()].sort(),scenario:chosen.scenario};
   negValidate(row,ctx);all.push(row);
  }
 }
 // Interleave languages to preserve a nested prefix.
 const rows=[];for(let i=0;i<total/2;i++)rows.push(all[i],all[total/2+i]);
 return {rows,summary:{tier,negative:rows.length,by_language:tally(rows,r=>r.language),by_category:tally(rows,r=>r.category),by_style:tally(rows,r=>r.style),scenario_semantics:"not independently adjudicated"}};
}
function buildNegatives(positive,bank,policy){
 if(!positive.legacy)return buildLegacyNegatives(positive,bank,policy);
 const legacy=buildLegacyNegatives(positive.legacy,bank.legacy,legacyPolicy(policy));
 const rows=legacy.rows.filter(r=>r.language==="en");
 check(rows.length===positive.summary.no_call_planned&&rows.every(r=>r.language==="en"),"English negative quota");
 return {rows,legacy,summary:{tier:positive.summary.tier,negative:rows.length,by_language:{en:rows.length},by_category:tally(rows,r=>r.category),by_style:tally(rows,r=>r.style),scenario_semantics:"not independently adjudicated"}};
}
function describeCall(ctx,profile,c){
 const fn=schemaFor(ctx,profile,c.name);check(fn,"missing scenario definition");
 return {intent_description:fn.description,arguments:c.arguments,argument_meanings:Object.fromEntries(Object.keys(c.arguments).map(k=>[k,fn.parameters.properties[k]?.description||k]))};
}
function negativePacket(row,ctx){
 negValidate(row,ctx);const s=row.scenario;
 let scenario;
 if(row.category==="out_of_scope")scenario={task:s.task,topic:s.topic};
 else if(row.category==="multi_call_out_of_scope")scenario={requests:s.calls.map(c=>describeCall(ctx,row.profile,c))};
 else if(row.category==="unavailable_tool")scenario={request:describeCall(ctx,s.origin_profile,s.call),condition:"The requested function is absent from the selected capability profile. Express the request without mentioning the absence."};
 else{
  scenario={request:describeCall(ctx,row.profile,s.call),condition:row.category==="needs_clarification"?"Do not supply the omitted required field or imply its value.":"Preserve the explicit out-of-range value. Do not repair it.",field:s.field};
 }
 return {request_id:row.request_id,language:row.language,style:row.style,category:row.category,scenario};
}
// Strict flat string-only JSON object parser. Reject duplicate keys before JSON.parse
// can silently overwrite them. No external parser or evaluation-data dependency.
function parseRawLine(line){
 const str=String.raw`"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"`;
 const pair=new RegExp("^\\s*("+str+")\\s*:\\s*("+str+")\\s*");
 let rest=line.trim();check(rest.startsWith("{")&&rest.endsWith("}"),"expected object");
 rest=rest.slice(1,-1).trim();const obj=Object.create(null);
 while(rest){
  const m=pair.exec(rest);check(m,"invalid string pair");
  const k=JSON.parse(m[1]),v=JSON.parse(m[2]);check(!Object.hasOwn(obj,k),"duplicate JSON key");
  obj[k]=v;rest=rest.slice(m[0].length);
  if(!rest)break;
  check(rest.startsWith(","),"expected comma");rest=rest.slice(1).trim();check(rest.length>0,"trailing comma");
 }
 check(Object.keys(obj).sort().join(",")==="request_id,utterance","unexpected response keys");
 check(obj.request_id&&obj.utterance.trim()&&normalized(obj.utterance),"empty ID or utterance");
 check(!/[\r\n\u0000-\u001f]/u.test(obj.utterance),"utterance contains control characters");
 return obj;
}
function parseRaw(text){
 check(typeof text==="string"&&text.length>0,"empty batch");
 const lines=text.replace(/\r\n/g,"\n").replace(/\n$/,"").split("\n");
 return lines.map((line,i)=>{try{return parseRawLine(line)}catch(e){throw Error("line "+(i+1)+": "+e.message)}});
}
function validateResponses(plan,negative,inputs){
 const expected=new Map([...plan.rows,...negative.rows].map(r=>[r.request_id,r]));
 const seenIds=new Set(),texts=new Set(),joined=[];
 for(const {batch_id,text,expected_ids} of inputs){
  const raw=parseRaw(text);
  check(Array.isArray(expected_ids)&&new Set(expected_ids).size===expected_ids.length&&raw.length===expected_ids.length,"batch count mismatch "+batch_id);
  const allowed=new Set(expected_ids);
  for(const r of raw){
   check(allowed.has(r.request_id)&&!seenIds.has(r.request_id)&&expected.has(r.request_id),"unknown/duplicate/out-of-batch ID "+r.request_id);
   const slot=expected.get(r.request_id);
   check(slot.language==="ko"?/\p{Script=Hangul}/u.test(r.utterance):!/\p{Script=Hangul}/u.test(r.utterance)&&/[A-Za-z]/.test(r.utterance),"language heuristic "+r.request_id);
   const norm=normalized(r.utterance);check(!texts.has(norm),"normalized duplicate "+r.request_id);
   if(slot.category==="positive")validatePlanRow(slot,plan.ctx);else negValidate(slot,plan.ctx);
   seenIds.add(r.request_id);texts.add(norm);
   joined.push({id:r.request_id,family_id:slot.family_id,utterance:r.utterance,language:slot.language,style:slot.style,profile:slot.profile,category:slot.category,tool_calls:slot.tool_calls,batch_id,status:"structural_pass_only"});
  }
 }
 return {joined,summary:{status:"structural_pass_only",rows:joined.length,positive:joined.filter(r=>r.category==="positive").length,negative:joined.filter(r=>r.category!=="positive").length,by_language:tally(joined,r=>r.language),by_category:tally(joined,r=>r.category),final_accepted:0,semantic_review:"separate_required",holdout_leakage:"not_run"}};
}
function negativeSelfTest(split,profiles,policy,inputs){
 const pilot=makePlan(split,profiles,policy,"pilot"),main=makePlan(split,profiles,policy,"main");
 const neg=buildNegatives(pilot,main,policy),negMain=buildNegatives(main,main,policy);
 check(neg.rows.length===414&&negMain.rows.length===1656,"negative allocation");
 check(stable(neg.rows)===stable(negMain.rows.slice(0,neg.rows.length)),"negative prefix mismatch");
 check(neg.summary.by_language.ko===207&&neg.summary.by_language.en===207,"negative language");
 const count=Object.values(neg.summary.by_category);check(Math.max(...count)-Math.min(...count)<=2,"category imbalance");
 const packet=neg.rows.slice(0,10).map(r=>negativePacket(r,pilot.ctx));
 check(packet.every(p=>!Object.hasOwn(p,"candidate_names")&&!Object.hasOwn(p,"tool_calls")),"negative packet leaks candidate list");
 const validated=validateResponses(pilot,neg,inputs);
 const first=inputs[0],r=parseRaw(first.text)[0];
 for(const bad of [
  '{"request_id":"x","request_id":"y","utterance":"z"}',
  '{"request_id":"x","utterance":"z","extra":"x"}',
  '{"request_id":"x","utterance":""}',
  '{"request_id":"x","utterance":"z",}',
  '{"request_id":"x","utterance":123}'
 ]){let fail=false;try{parseRaw(bad)}catch{fail=true}check(fail,"accepted malformed JSONL")}
 for(const bad of [{...first,expected_ids:["wrong"]},{...first,text:first.text+JSON.stringify(r)+"\n"}]){
  let fail=false;try{validateResponses(pilot,neg,[bad])}catch{fail=true}check(fail,"accepted bad batch")
 }
 const mutated={...neg.rows[0],tool_calls:[{name:"fake",arguments:{}}]};let rejected=false;try{negValidate(mutated,pilot.ctx)}catch{rejected=true}check(rejected,"invalid negative gold accepted");
 return {pilot:neg.summary,main:negMain.summary,validated:validated.summary,first_packet:packet};
}

export {buildNegatives,negativePacket,negValidate,parseRaw,validateResponses};
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const read=p=>readFileSync(resolve(root,p),"utf8");
const parse=p=>JSON.parse(read(p));
function knownInputs(){
 const dir="training/phase1.5/teacher_responses/";
 const manifest=parse(dir+"batch-index.json");
 return manifest.batches.map(b=>({batch_id:b.batch_id,text:read(dir+b.raw_path),expected_ids:b.expected_ids}));
}

// Operational snapshot contains only the allowlisted teacher projections of slots
// missing at the checkpoint. This check uses the original frozen plan in CI.
function verifyFrozenRequests(plan,negative){
 const dir="training/phase1.5/frozen_requests/";
 const manifest=parse(dir+"manifest.json"), index=parse("training/phase1.5/teacher_responses/batch-index.json");
 check(manifest.version===1&&manifest.seed===plan.summary.seed&&manifest.tier==="pilot","frozen request manifest");
 check(Number.isInteger(manifest.base_batch_count)&&manifest.base_batch_count>0&&manifest.base_batch_count<=index.batches.length,"frozen base batch count");
 const baseIds=index.batches.slice(0,manifest.base_batch_count).flatMap(b=>b.expected_ids);
 const used=new Set(baseIds),all=[...plan.rows,...negative.rows],allIds=new Set(all.map(r=>r.request_id));
 check(used.size===baseIds.length&&used.size===manifest.base_completed&&baseIds.every(id=>allIds.has(id)),"frozen base IDs");
 const remaining=all.filter(r=>!used.has(r.request_id));
 const expected=new Map(remaining.map(r=>[r.request_id,r]));
 const counts={positive:remaining.filter(r=>r.category==="positive").length,negative:remaining.filter(r=>r.category!=="positive").length,ko:remaining.filter(r=>r.language==="ko").length,en:remaining.filter(r=>r.language==="en").length};
 check(stable(counts)===stable(manifest.remaining),"frozen quota mismatch");
 const found=new Set(),files=new Set();
 for(const p of manifest.packets){
  check(/^(positive|negative)-frozen-\d{3}\.json$/.test(p.file)&&!files.has(p.file),"invalid frozen packet path");files.add(p.file);
  const packet=parse(dir+p.file);
  check(packet.packet_id===p.file.slice(0,-5)&&Array.isArray(packet.records)&&packet.records.length===p.count&&p.count>0&&p.count<=32,"frozen packet metadata");
  for(const record of packet.records){
   const row=expected.get(record.request_id);
   check(row&&!found.has(record.request_id),"unknown or duplicate frozen request "+record.request_id);
   check(p.kind===(row.category==="positive"?"positive":"negative"),"wrong frozen packet kind");
   const projection=row.category==="positive"?teacherRecord(row,plan.ctx):negativePacket(row,plan.ctx);
   check(stable(record)===stable(projection),"frozen request projection mismatch "+record.request_id);
   found.add(record.request_id);
  }
 }
 check(found.size===expected.size,"incomplete frozen request coverage");
 console.log("Frozen request snapshot verified: "+found.size+" records.");
}

function verifyEnglishRequests(plan,negative,result,policy){
 const dir="training/phase1.5/english_requests/",manifest=parse(dir+"manifest.json"),index=parse("training/phase1.5/teacher_responses/batch-index.json");
 check(manifest.version===1&&manifest.language==="en"&&manifest.seed===plan.summary.seed&&manifest.base_batch_count===28&&manifest.base_completed===1728,"English snapshot metadata");
 const old=new Set(index.batches.slice(0,manifest.base_batch_count).flatMap(b=>b.expected_ids));
 const historical=result.joined.filter(r=>old.has(r.id)),fresh=result.joined.filter(r=>!old.has(r.id));
 check(old.size===1728&&historical.length===1728&&stable(tally(historical,r=>r.language))===stable({ko:864,en:864}),"historic corpus mismatch");
 check(fresh.every(r=>r.language==="en"),"Korean generation is deferred");
 const remaining=[...plan.rows,...negative.rows].filter(r=>!old.has(r.request_id)),expected=new Map(remaining.map(r=>[r.request_id,r])),found=new Set();
 check(remaining.length===171&&remaining.filter(r=>r.category==="positive").length===136&&stable(manifest.remaining)===stable({positive:136,negative:35,en:171}),"English snapshot quota");
 for(const p of manifest.packets){
  check(/^(positive|negative)-english-\d{3}\.json$/.test(p.file),"English snapshot path");
  const packet=parse(dir+p.file);check(packet.packet_id===p.file.slice(0,-5)&&packet.records.length===p.count&&p.count<=32,"English packet metadata");
  for(const rec of packet.records){const r=expected.get(rec.request_id);check(r&&!found.has(rec.request_id)&&rec.language==="en"&&p.kind===(r.category==="positive"?"positive":"negative"),"English snapshot ID/kind");check(stable(rec)===stable(r.category==="positive"?teacherRecord(r,plan.ctx):negativePacket(r,plan.ctx)),"English snapshot projection");found.add(rec.request_id);}
 }
 check(found.size===expected.size&&fresh.every(r=>found.has(r.id)),"English snapshot completeness");
 const en=result.joined.filter(r=>r.language==="en"),pos=en.filter(r=>r.category==="positive"),neg=en.filter(r=>r.category!=="positive");
 check(pos.length<=828&&neg.length<=207,"English pilot quota exceeded");
 return {language:"en",rows:en.length,positive:pos.length,negative:neg.length,target:1035,deferred_ko:historical.filter(r=>r.language==="ko").length,positive_tool_coverage:{covered:new Set(pos.map(r=>r.tool_calls[0].name)).size,total:69},by_category:tally(en,r=>r.category)};
}

 // Revision overlay is a candidate view only; immutable raw responses remain the audit source.
function applyEnglishNegativeRevisions(inputs,negative){
 const dir="training/phase1.5/quality/", path=dir+"english-negative-revisions-v1.json";
 if(!existsSync(resolve(root,path)))return null;
 const ledger=parse(path),review=parse(dir+"english-negative-review-v1.json");
 check(ledger.version===1&&ledger.status==="provisional_revision_candidate"&&ledger.final_accepted===0,"unexpected revision status");
 check(review.rows.length===207&&new Set(review.rows.map(r=>r.request_id)).size===207,"invalid review scope");
 const englishNeg=new Set(negative.rows.filter(r=>r.language==="en").map(r=>r.request_id));
 check(englishNeg.size===207&&review.rows.every(r=>englishNeg.has(r.request_id)),"review IDs differ from pilot plan");
 const expected=new Map(review.rows.filter(r=>r.disposition==="rewrite_recommended").map(r=>[r.request_id,r]));
 check(expected.size===29&&ledger.rows.length===29&&new Set(ledger.rows.map(r=>r.request_id)).size===29,"revision count mismatch");
 const revisions=new Map(ledger.rows.map(r=>[r.request_id,r])),seen=new Set();
 for(const r of ledger.rows){
  check(Object.keys(r).sort().join(",")==="original_utterance,reason_code,request_id,utterance","unexpected revision fields");
  check(expected.has(r.request_id)&&r.reason_code===expected.get(r.request_id).reason_code,"unreviewed revision");
  parseRawLine(JSON.stringify({request_id:r.request_id,utterance:r.utterance}));
  check(typeof r.original_utterance==="string"&&normalized(r.original_utterance)!==normalized(r.utterance),"unchanged revision");
 }
 const revised=inputs.map(b=>({...b,text:parseRaw(b.text).map(r=>{
  const revision=revisions.get(r.request_id);
  if(!revision)return JSON.stringify(r);
  check(r.utterance===revision.original_utterance&&!seen.has(r.request_id),"raw provenance mismatch "+r.request_id);
  seen.add(r.request_id);
  return JSON.stringify({request_id:r.request_id,utterance:revision.utterance});
 }).join("\n")+"\n"}));
 check(seen.size===29,"missing revision source");
 return revised;
}


function applyEnglishPositiveRevisions(inputs,plan){
 const dir="training/phase1.5/quality/",ledger=parse(dir+"english-positive-revisions-v1.json");
 check(ledger.version===1&&ledger.status==="provisional_revision_candidate"&&ledger.final_accepted===0,"invalid positive revision status");
 const reviews=[1,2,3,4].flatMap(v=>parse(dir+"english-positive-review-partial-v"+v+".json").rows);
 const eligible=new Set(plan.rows.filter(r=>r.language==="en").map(r=>r.request_id));
 check(eligible.size===828&&reviews.length===828&&new Set(reviews.map(r=>r.request_id)).size===828&&reviews.every(r=>eligible.has(r.request_id)&&r.final_accepted===false),"positive review coverage");
 const expected=new Map(reviews.filter(r=>r.disposition==="rewrite_recommended").map(r=>[r.request_id,r]));
 check(expected.size===13&&ledger.rows.length===13&&new Set(ledger.rows.map(r=>r.request_id)).size===13,"positive revision coverage");
 const revisions=new Map(ledger.rows.map(r=>[r.request_id,r])),seen=new Set();
 for(const r of ledger.rows){
  check(Object.keys(r).sort().join(",")==="original_utterance,reason_code,request_id,utterance","unexpected positive revision fields");
  check(expected.has(r.request_id)&&r.reason_code===expected.get(r.request_id).reason_code,"unreviewed positive revision");
  if(Object.hasOwn(expected.get(r.request_id),"utterance"))check(expected.get(r.request_id).utterance===r.original_utterance,"review source mismatch");
  parseRawLine(JSON.stringify({request_id:r.request_id,utterance:r.utterance}));
  check(typeof r.original_utterance==="string"&&normalized(r.original_utterance)!==normalized(r.utterance),"unchanged positive revision");
 }
 const revised=inputs.map(b=>({...b,text:parseRaw(b.text).map(r=>{
  const revision=revisions.get(r.request_id);
  if(!revision)return JSON.stringify(r);
  check(r.utterance===revision.original_utterance&&!seen.has(r.request_id),"positive raw provenance mismatch "+r.request_id);
  seen.add(r.request_id);
  return JSON.stringify({request_id:r.request_id,utterance:revision.utterance});
 }).join("\n")+"\n"}));
 check(seen.size===13,"missing positive revision source");
 return revised;
}

function verifyCombinedRevisions(raw,revised){
 check(revised.joined.length===raw.joined.length&&revised.joined.every((x,i)=>stable({...x,utterance:raw.joined[i].utterance})===stable(raw.joined[i])),"revision changed fixed metadata");
 const changed=revised.joined.filter((x,i)=>x.utterance!==raw.joined[i].utterance);
 check(changed.length===42&&changed.every(r=>r.language==="en")&&changed.filter(r=>r.category==="positive").length===13&&changed.filter(r=>r.category!=="positive").length===29,"combined revision count mismatch");
 return {status:"structural_pass_only",english_positive:828,english_negative:207,rewritten_positive:13,rewritten_negative:29,rewritten_total:42,archive_rows_checked:raw.joined.length,final_accepted:0,semantic_review:"independent_required",holdout_leakage:"not_run"};
}

 // Read-only candidate export; never upgrades structural validation to acceptance.
export function englishPilotCandidate(){
 const {split,profiles}=load(),policy=parse("training/phase1.5/policy.json");
 check(stable(policy.language_weights)===stable({en:1}),"English-only policy required");
 const plan=makePlan(split,profiles,policy,"pilot"),bank=makePlan(split,profiles,policy,"main"),negative=buildNegatives(plan,bank,policy);
 const historic=plan.legacy??plan,oldNeg=negative.legacy??negative;
 verifyFrozenRequests(historic,oldNeg);
 const inputs=knownInputs(),raw=validateResponses(historic,oldNeg,inputs);
 verifyEnglishRequests(plan,negative,raw,policy);
 const overlay=applyEnglishNegativeRevisions(inputs,negative);
 check(overlay,"revision candidate missing");
 const revised=validateResponses(historic,oldNeg,applyEnglishPositiveRevisions(overlay,plan));
 verifyCombinedRevisions(raw,revised);
 const rows=revised.joined.filter(r=>r.language==="en").sort((a,b)=>a.id.localeCompare(b.id));
 const slots=new Map([...plan.rows,...negative.rows].map(r=>[r.request_id,r]));
 check(rows.length===1035&&slots.size===1035&&rows.filter(r=>r.category==="positive").length===828,"incomplete English pilot");
 return rows.map(r=>{
  const slot=slots.get(r.id);check(slot&&slot.profile===r.profile&&stable(slot.tool_calls)===stable(r.tool_calls),"slot mismatch "+r.id);
  const available=plan.ctx.byProfile[r.profile];
  const names=[...available.keys()].sort();
  check(stable(names)===stable(slot.candidate_names),"candidate exposure/order mismatch "+r.id);
  const tools=names.map(name=>({type:"function",function:available.get(name)}));
  return {...r,tools};
 });
}

function main(){
 const [cmd,tier="pilot",out]=process.argv.slice(2);
 const {split,profiles}=load(),policy=parse("training/phase1.5/policy.json");
 if(cmd==="self-test"){const r=negativeSelfTest(split,profiles,legacyPolicy(policy),knownInputs());delete r.first_packet;const pilot=makePlan(split,profiles,policy,"pilot"),main=makePlan(split,profiles,policy,"main"),a=buildNegatives(pilot,main,policy),b=buildNegatives(main,main,policy);check(a.rows.length===207&&b.rows.length===828&&stable(a.rows)===stable(b.rows.slice(0,207)),"English negative nested allocation");console.log(JSON.stringify({legacy:r,english:{pilot:a.summary,main:b.summary}},null,2));return}
 check(["pilot","main"].includes(tier),"bad tier");
 const plan=makePlan(split,profiles,policy,tier),bank=tier==="main"?plan:makePlan(split,profiles,policy,"main"),negative=buildNegatives(plan,bank,policy);
 if(cmd==="verify-raw"){const historic=plan.legacy??plan,oldNeg=negative.legacy??negative;if(tier==="pilot")verifyFrozenRequests(historic,oldNeg);const inputs=knownInputs(),r=validateResponses(historic,oldNeg,inputs);if(tier==="pilot"){const revised=applyEnglishNegativeRevisions(inputs,negative);if(revised){const candidate=validateResponses(historic,oldNeg,applyEnglishPositiveRevisions(revised,plan));r.summary.combined_revision_candidate=verifyCombinedRevisions(r,candidate);const en=candidate.joined.filter(x=>x.language==="en"&&x.category!=="positive");check(en.length===207&&en.every(x=>x.tool_calls.length===0),"revised English no-call contract");check(candidate.joined.length===r.joined.length&&candidate.joined.every((x,i)=>{const y=r.joined[i];return stable({...x,utterance:y.utterance})===stable(y)}),"revision changed fixed metadata");r.summary.revision_candidate={status:"structural_pass_only",english_negative:en.length,rewritten:29,retained:178,archive_rows_checked:candidate.joined.length,final_accepted:0,semantic_review:"independent_required",holdout_leakage:"not_run"};}}if(tier==="pilot"&&policy.teacher.request_source==="english_requests_v1"){r.summary.active=verifyEnglishRequests(plan,negative,r,policy);r.summary.active_plan={pilot:{positive:plan.summary,negative:negative.summary},main:{positive:bank.summary,negative:buildNegatives(bank,bank,policy).summary}};for(const x of Object.values(r.summary.active_plan))delete x.positive.coverage;}console.log(JSON.stringify(r.summary,null,2));return}
 check(cmd==="plan"&&out,"Usage: self-test | verify-raw [pilot|main] | plan pilot|main NEW_OUTSIDE_REPO_DIR");
 const dest=resolve(realpathSync(dirname(resolve(out))),resolve(out).split(sep).at(-1)),rel=relative(realpathSync(root),dest);
 check(rel===".."||rel.startsWith(".."+sep)||isAbsolute(rel),"output must be outside repository");
 check(!existsSync(dest),"output exists");mkdirSync(dest);mkdirSync(resolve(dest,"teacher_batches"));
 const hashes={};const save=(p,s)=>{writeFileSync(resolve(dest,p),s,{flag:"wx"});hashes[p]=createHash("sha256").update(s).digest("hex")};
 save("negative-plan.jsonl",negative.rows.map(r=>JSON.stringify(r)).join("\n")+"\n");
 save("summary.json",JSON.stringify(negative.summary,null,2)+"\n");
 for(let i=0;i<negative.rows.length;i+=32){const id="negative-"+String(i/32+1).padStart(4,"0");save("teacher_batches/"+id+".json",JSON.stringify({batch_id:id,records:negative.rows.slice(i,i+32).map(r=>negativePacket(r,plan.ctx))},null,2)+"\n")}
 save("manifest.json",JSON.stringify({seed:plan.summary.seed,tier,files_sha256:hashes,status:"negative_plan_only"},null,2)+"\n");
 console.log(JSON.stringify(negative.summary));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main();
