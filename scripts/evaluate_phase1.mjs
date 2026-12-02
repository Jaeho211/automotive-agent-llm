import {readFileSync,writeFileSync} from "node:fs";
import {load,candidateTools,score} from "./phase1_benchmark.mjs";
export function aggregate(cases,responses,split,profiles,track,phase,candidateTools,score,language="all"){
 if(!["all","en","ko"].includes(language))throw Error("bad evaluation language");
 const selected=cases.filter(c=>c.split===phase&&c.tracks.includes(track)&&(language==="all"||c.language===language));
 const known=new Set(split.rows.map(r=>r.name));
 const byName=new Map(split.rows.map(r=>[r.name,r]));
 const responsesById=new Map();
 for(const r of responses){if(!r||typeof r.id!=="string"||!Object.hasOwn(r,"response")||responsesById.has(r.id))throw Error("bad or duplicate response id");responsesById.set(r.id,r.response);}
 const expected=new Set(selected.map(c=>c.id));if(responsesById.size!==expected.size||[...responsesById.keys()].some(k=>!expected.has(k)))throw Error("response coverage mismatch");
 const detail=selected.map(c=>{const candidates=candidateTools(split,profiles,c,track),response=responsesById.get(c.id),s=score(response,candidates,c.gold);let requested=null;try{const x=typeof response==="string"?JSON.parse(response):response;requested=x?.tool_calls?.[0]?.name??null;}catch{}return {id:c.id,category:c.category,language:c.language,profile:c.profile,domain:byName.get(c.target)?.domain??"non_tool",target:c.target,positive:c.gold.tool_calls.length===1,candidate_count:candidates.length,...s,unknown_call:s.unavailable_call&&!known.has(requested),known_unavailable_call:s.unavailable_call&&known.has(requested)}});
 const rate=(arr,p)=>arr.length?arr.filter(p).length/arr.length:null;
 const metrics=arr=>{const pos=arr.filter(x=>x.positive),neg=arr.filter(x=>!x.positive);return {n:arr.length,positive:pos.length,negative:neg.length,exact_match:rate(arr,x=>x.exact),positive_exact_match:rate(pos,x=>x.exact),tool_selection_accuracy:rate(pos,x=>x.tool_name_correct),argument_accuracy_given_correct_tool:rate(pos.filter(x=>x.tool_name_correct),x=>x.arguments_correct),no_call_recall:rate(neg,x=>x.no_call),false_rejection_rate:rate(pos,x=>x.no_call),format_validity:rate(arr,x=>x.format_valid),schema_validity:rate(arr,x=>x.schema_valid),unknown_call_rate:rate(arr,x=>x.unknown_call),known_unavailable_call_rate:rate(arr,x=>x.known_unavailable_call),negative_call_rate:rate(neg,x=>x.format_valid&&!x.no_call),mean_candidate_count:arr.length?arr.reduce((n,x)=>n+x.candidate_count,0)/arr.length:null};};
 const group=(arr,k)=>Object.fromEntries([...new Set(arr.map(x=>x[k]))].sort().map(v=>[v,metrics(arr.filter(x=>x[k]===v))]));
 const positive=detail.filter(x=>x.positive),perTool=group(positive,"target"),vals=Object.values(perTool).map(m=>m.exact_match);
 return {track,phase,language,overall:metrics(detail),macro_positive_tool_exact_match:vals.length?vals.reduce((a,b)=>a+b,0)/vals.length:null,by_category:group(detail,"category"),by_language:group(detail,"language"),by_domain:group(detail,"domain"),by_profile:group(detail,"profile"),by_tool:perTool,detail};
}
export function promptRows(cases,split,profiles,track,phase,candidateTools,language="all"){
 if(!["all","en","ko"].includes(language))throw Error("bad evaluation language");
 const system="You are an automotive single-turn request classifier. Use only the provided tool schemas. Return exactly one JSON object with key tool_calls, an array containing zero or one item. Each item has exactly name and arguments. If the request cannot be represented as exactly one available valid call, return {\"tool_calls\":[]}. Do not invent missing information, execute actions, or report success. Preserve explicitly stated place text and ordered waypoints. Do not substitute an approximate value or a different function for an unsupported request.";
 return cases.filter(c=>c.split===phase&&c.tracks.includes(track)&&(language==="all"||c.language===language)).map(c=>({id:c.id,messages:[{role:"system",content:system},{role:"user",content:c.utterance}],tools:candidateTools(split,profiles,c,track)}));
}
const {split,profiles}=load();const cases=readFileSync("benchmarks/phase1.3/pilot-cases.jsonl","utf8").trim().split("\n").map(JSON.parse);
const [cmd,track,phase,input,output,scoreLanguage]=process.argv.slice(2);
const language=(cmd==="export"?output:scoreLanguage)??"all";
if(cmd==="self-test"){for(const t of ["source_only","expanded"])for(const p of ["dev","test"])for(const l of ["all","en","ko"]){const selected=cases.filter(c=>c.split===p&&c.tracks.includes(t)&&(l==="all"||c.language===l));const a=aggregate(cases,selected.map(c=>({id:c.id,response:c.gold})),split,profiles,t,p,candidateTools,score,l);const b=aggregate(cases,selected.map(c=>({id:c.id,response:{tool_calls:[]}})),split,profiles,t,p,candidateTools,score,l);if(a.overall.exact_match!==1||b.overall.no_call_recall!==1||b.overall.false_rejection_rate!==1||b.overall.positive_exact_match!==0)throw Error("metric self-test failed");console.log(JSON.stringify({track:t,phase:p,language:l,oracle:a.overall.exact_match,always_no_call:b.overall.exact_match,n:selected.length}));}}
else if(!["source_only","expanded"].includes(track)||!["dev","test"].includes(phase))throw Error("Specify track and split");
else if(cmd==="export"){if(!input)throw Error("output JSONL path required");writeFileSync(input,promptRows(cases,split,profiles,track,phase,candidateTools,language).map(x=>JSON.stringify(x)).join("\n")+"\n");}
else if(cmd==="score"){if(!input||!output)throw Error("response JSONL and output JSON paths required");const res=readFileSync(input,"utf8").trim().split("\n").map(JSON.parse);writeFileSync(output,JSON.stringify(aggregate(cases,res,split,profiles,track,phase,candidateTools,score,language),null,2)+"\n");}
else throw Error("Usage: self-test | export TRACK SPLIT OUTPUT.jsonl [all|en|ko] | score TRACK SPLIT RESPONSES.jsonl REPORT.json [all|en|ko]");
