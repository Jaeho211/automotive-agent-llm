import {readFileSync} from "node:fs";
import {load,candidateTools,validSchema,score} from "./phase1_benchmark.mjs";
function makeCases(families){return families.flatMap(f=>["ko","en"].map(lang=>({id:f.family_id+(f.variant?"_"+f.variant:"")+"_"+lang,family_id:f.family_id,split:f.split,profile:f.profile,language:lang,category:f.category,target:f.target,intended_arguments:f.intended_arguments,masked_tools:f.masked_tools,tracks:f.tracks,utterance:f.utterances[lang],gold:{tool_calls:["seen","unseen"].includes(f.category)?[{name:f.target,arguments:f.intended_arguments}]:[]}})));}
function verifyCases(cases,split,profiles,candidateTools,validSchema,score){
 const fail=m=>{throw Error(m)},check=(x,m)=>{if(!x)fail(m)},byName=new Map(split.rows.map(t=>[t.name,t])),ids=new Set(),fmap=new Map();let trackChecks=0;
 for(const c of cases){
  check(!ids.has(c.id),"duplicate case "+c.id);ids.add(c.id);
  check(["dev","test"].includes(c.split)&&["ko","en"].includes(c.language)&&typeof c.utterance==="string"&&c.utterance.trim(),"invalid case "+c.id);
  const fam=fmap.get(c.family_id)||{split:c.split,targets:new Set(),languages:new Set()};check(fam.split===c.split,"family leakage "+c.family_id);fam.targets.add(c.target);fam.languages.add(c.language);fmap.set(c.family_id,fam);
  const t=c.target?byName.get(c.target):null;
  if(t){check(t.partition==="seen"||t.partition===c.split+"_unseen","target partition leakage "+c.id);check(t.kind!=="derived"||!c.tracks.includes("source_only"),"derived track leakage");}
  check(c.tracks.length>0&&new Set(c.tracks).size===c.tracks.length,"bad tracks");
  for(const track of c.tracks){
   const list=candidateTools(split,profiles,c,track),target=list.find(t=>t.function.name===c.target);
   if(c.category==="seen"||c.category==="unseen"){check(t&&(c.category==="seen")===(t.partition==="seen")&&!!target&&validSchema(target.function.parameters,c.intended_arguments),"invalid positive "+c.id);}
   else if(c.category==="unavailable_tool")check(t&&!target,"available negative "+c.id);
   else if(c.category==="unsupported_argument")check(t&&!!target&&!validSchema(target.function.parameters,c.intended_arguments),"valid unsupported arg "+c.id);
   else check(!t&&["out_of_scope","needs_clarification","multi_call_out_of_scope"].includes(c.category),"bad negative category");
   check(score(c.gold,list,c.gold).exact,"gold scoring failed "+c.id);
   if(c.gold.tool_calls.length)check(!score({tool_calls:[]},list,c.gold).exact,"false rejection counted as correct");
   trackChecks++;
  }
 }
 check([...fmap.values()].every(f=>f.targets.size===1&&f.languages.size===2),"family mismatch");
 const coverage=new Set(cases.filter(c=>c.gold.tool_calls.length).map(c=>c.target));check(coverage.size===split.rows.length,"incomplete positive coverage");
 const normalized=new Map();for(const c of cases){const key=c.language+"|"+c.utterance.trim().toLowerCase().replace(/\s+/g," ");const prev=normalized.get(key);check(!prev||prev===c.family_id,"duplicate utterance across family "+c.id);normalized.set(key,c.family_id);}
 const summary={cases:cases.length,semantic_families:fmap.size,track_case_checks:trackChecks,positive_tool_coverage:coverage.size,tracks:{}};
 for(const track of ["source_only","expanded"]){const a=cases.filter(c=>c.tracks.includes(track)),count=(arr,k)=>Object.fromEntries([...new Set(arr.map(x=>x[k]))].sort().map(v=>[v,arr.filter(x=>x[k]===v).length]));summary.tracks[track]={cases:a.length,by_split:count(a,"split"),by_category:count(a,"category"),by_language:count(a,"language"),positive:a.filter(c=>c.gold.tool_calls.length).length,negative:a.filter(c=>!c.gold.tool_calls.length).length,split_categories:Object.fromEntries(["dev","test"].map(s=>[s,count(a.filter(c=>c.split===s),"category")]))};}
 return summary;
}
const {split,profiles}=load();const dir="benchmarks/phase1.3/";const cases=makeCases(JSON.parse(readFileSync(dir+"pilot-families.json","utf8")));const summary=verifyCases(cases,split,profiles,candidateTools,validSchema,score);if(cases.map(c=>JSON.stringify(c)).join("\n")+"\n"!==readFileSync(dir+"pilot-cases.jsonl","utf8"))throw Error("pilot case regeneration mismatch");if(JSON.stringify(summary,null,2)+"\n"!==readFileSync(dir+"pilot-summary.json","utf8"))throw Error("summary mismatch");console.log(JSON.stringify(summary,null,2));
