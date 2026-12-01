import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";
export function buildSplit(aaos,ad,mission,profiles,policy){
 const check=(c,m)=>{if(!c)throw Error(m)};
 const tools=[...aaos.operations.map(o=>({name:o.name,symbol:o.symbol,domain:o.domain,kind:"source_backed",source:o.operation_id})),...ad.definitions.map(d=>({name:d.name,symbol:d.name,domain:"autonomous_driving",kind:d.kind==="source_backed_request"?"source_backed":"derived",source:d.source})),...mission.definitions.map(d=>({name:d.name,symbol:d.name,domain:"driving_mission",kind:d.kind==="source_backed_request"?"source_backed":"derived",source:d.source}))];
 check(tools.length===mission.total&&new Set(tools.map(t=>t.name)).size===tools.length,"registry coverage");
 const lookup=new Map();for(const g of policy.groups){check(["seen","dev_unseen","test_unseen"].includes(g.partition),"bad partition");for(const s of g.symbols){check(!lookup.has(s),"duplicate group symbol "+s);lookup.set(s,g);}}
 check(new Set(tools.map(t=>t.symbol)).size===lookup.size&&tools.every(t=>lookup.has(t.symbol)),"group coverage");
 const pmap=Object.fromEntries(policy.profiles.map((p,i)=>[p.id,profiles[i]]));
 const rows=tools.map(t=>{const g=lookup.get(t.symbol);return{...t,group:g.id,partition:g.partition,available_profiles:Object.entries(pmap).filter(([k,p])=>p.some(x=>x.function.name===t.name)).map(([k])=>k)}});
 check(rows.every(t=>t.available_profiles.length>0),"unavailable across all profiles");
 for(const [p,list] of Object.entries(pmap)){check(new Set(list.map(t=>t.function.name)).size===list.length&&list.every(t=>rows.some(r=>r.name===t.function.name)),"bad profile "+p);}
 const count=(arr,key)=>Object.fromEntries([...new Set(arr.map(x=>x[key]))].sort().map(k=>[k,arr.filter(x=>x[key]===k).length]));
 const summary={total:rows.length,groups:policy.groups.length,partitions:count(rows,"partition"),tracks:Object.fromEntries(policy.tracks.map(track=>{const a=rows.filter(t=>track==="expanded"||t.kind==="source_backed");return[track,{total:a.length,partitions:count(a,"partition"),domains:count(a,"domain")}]})),by_domain:Object.fromEntries([...new Set(rows.map(t=>t.domain))].sort().map(d=>[d,count(rows.filter(t=>t.domain===d),"partition")]))};
 return {schema_version:policy.schema_version,source_commit:policy.source_commit,rows,summary};
}
export function candidateTools(split,profiles,caseInfo,track){
 const phase=caseInfo.split,allowed=phase==="train"?["seen"]:phase==="dev"?["seen","dev_unseen"]:phase==="test"?["seen","test_unseen"]:null;
 if(!allowed||!["source_only","expanded"].includes(track)||!Object.hasOwn(profiles,caseInfo.profile))throw Error("invalid candidate config");
 const byName=new Map(split.rows.map(r=>[r.name,r])),masked=new Set(caseInfo.masked_tools||[]);
 for(const n of masked){const r=byName.get(n);if(!r||!allowed.includes(r.partition)||!profiles[caseInfo.profile].some(t=>t.function.name===n))throw Error("invalid masked tool "+n);}
 const list=profiles[caseInfo.profile].filter(t=>{const r=byName.get(t.function.name);return r&&allowed.includes(r.partition)&&(track==="expanded"||r.kind==="source_backed")&&!masked.has(r.name);});
 // FNV-1a hash ordering: fixed per case, independent of gold.
 const hash=s=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;};
 const seed=caseInfo.order_seed??caseInfo.family_id??caseInfo.id;
 return [...list].sort((a,b)=>hash(seed+"|"+a.function.name)-hash(seed+"|"+b.function.name)||a.function.name.localeCompare(b.function.name,"en"));
}
export function validSchema(s,v){
 if(s.type==="object"){if(!v||typeof v!=="object"||Array.isArray(v))return false;const p=s.properties||{};if((s.required||[]).some(k=>!Object.hasOwn(v,k))||s.additionalProperties===false&&Object.keys(v).some(k=>!Object.hasOwn(p,k))||Object.keys(v).some(k=>Object.hasOwn(p,k)&&!validSchema(p[k],v[k])))return false;}
 else if(s.type==="array"){if(!Array.isArray(v)||s.maxItems!==undefined&&v.length>s.maxItems||s.items&&v.some(x=>!validSchema(s.items,x)))return false;}
 else if(s.type==="string"){if(typeof v!=="string"||!v.trim()||s.minLength!==undefined&&[...v].length<s.minLength||s.maxLength!==undefined&&[...v].length>s.maxLength)return false;}
 else if(s.type==="boolean"&&typeof v!=="boolean"||s.type==="number"&&(typeof v!=="number"||!Number.isFinite(v))||s.type==="integer"&&!Number.isInteger(v))return false;
 if(s.enum&&!s.enum.includes(v)||Object.hasOwn(s,"const")&&s.const!==v||s.minimum!==undefined&&v<s.minimum||s.maximum!==undefined&&v>s.maximum)return false;
 if(s.multipleOf!==undefined&&Math.abs(v/s.multipleOf-Math.round(v/s.multipleOf))>1e-9)return false;
 if(s.oneOf&&s.oneOf.filter(x=>validSchema(x,v)).length!==1)return false;
 return true;
}
function canonical(v){if(Array.isArray(v))return v.map(canonical);if(v&&typeof v==="object")return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));return v;}
export function score(response,candidates,gold){
 const result={exact:false,format_valid:false,schema_valid:false,tool_name_correct:false,arguments_correct:false,no_call:false,unavailable_call:false};
 let x;try{x=typeof response==="string"?JSON.parse(response):response;}catch{return result;}
 if(!x||typeof x!=="object"||Array.isArray(x)||Object.keys(x).length!==1||!Array.isArray(x.tool_calls)||x.tool_calls.length>1)return result;
 if(x.tool_calls.length===0){result.format_valid=true;result.schema_valid=true;result.no_call=true;result.exact=gold.tool_calls.length===0;return result;}
 const c=x.tool_calls[0];if(!c||typeof c!=="object"||Array.isArray(c)||Object.keys(c).length!==2||typeof c.name!=="string"||!c.arguments||typeof c.arguments!=="object"||Array.isArray(c.arguments))return result;
 result.format_valid=true;const t=candidates.find(t=>t.function.name===c.name);if(!t){result.unavailable_call=true;return result;}
 result.schema_valid=validSchema(t.function.parameters,c.arguments);
 const g=gold.tool_calls[0];result.tool_name_correct=!!g&&g.name===c.name;
 result.arguments_correct=result.tool_name_correct&&JSON.stringify(canonical(c.arguments))===JSON.stringify(canonical(g.arguments));
 result.exact=result.schema_valid&&result.tool_name_correct&&result.arguments_correct;return result;
}
const root=resolve(dirname(fileURLToPath(import.meta.url)),".."),dir="benchmarks/phase1.3/";
export function load(){const read=p=>JSON.parse(readFileSync(resolve(root,p),"utf8"));const policy=read(dir+"policy.json");const inputs=policy.source_files.map(f=>{const b=readFileSync(resolve(root,f.path));if(createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex")!==f.git_blob_sha)throw Error("source hash mismatch "+f.path);return JSON.parse(b.toString("utf8"));});const split=buildSplit(inputs[0],inputs[1],inputs[2],inputs.slice(3),policy);const profiles=Object.fromEntries(policy.profiles.map((p,i)=>[p.id,inputs[i+3]]));return{policy,split,profiles};}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){const {split}=load();const p=resolve(root,dir+"tool-split.json"),s=JSON.stringify(split,null,2)+"\n";if(process.argv.includes("--verify")){if(readFileSync(p,"utf8")!==s)throw Error("split regeneration mismatch");}else writeFileSync(p,s);console.log(JSON.stringify(split.summary,null,2));}
