// Deterministically build profile-specific function schemas from reviewed operations.
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
export function extractEvidence(ops,prop,enums){
 const ids=new Set(ops.operations.map(o=>o.source_id)),props=prop.properties.filter(p=>ids.has(p.id));
 const refs=new Set(props.flatMap(p=>[...p.value_enum_refs,...(p.area_enum_ref?[p.area_enum_ref]:[]),...p.unit_refs.map(r=>r.split(".")[0])]));
 return {properties:props.map(p=>({id:p.id,symbol:p.symbol,description:p.description,numeric_id:p.numeric_id,data_type:p.data_type,area_type:p.area_type,area_enum_ref:p.area_enum_ref,value_enum_refs:p.value_enum_refs,value_enum_bit_flags:p.value_enum_bit_flags,unit_refs:p.unit_refs,access_modes:p.access_modes,standard_constraints:p.standard_constraints,aidl:p.aidl.map(a=>({symbol:a.symbol,line:a.line}))})),enums:enums.enums.filter(e=>refs.has(e.name)).map(e=>({name:e.name,source_path:e.path,source_blob_sha:e.blob_sha,members:e.members.map(m=>({symbol:m.symbol,value:m.value,line:m.line}))}))};
}
export function buildSchemas(ops,evidence,policy){
 const fail=m=>{throw Error(m)},check=(c,m)=>{if(!c)fail(m)};
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const em=new Map(evidence.enums.map(e=>[e.name,new Map(e.members.map(m=>[m.symbol,m.value]))]));
 const pm=new Map(evidence.properties.map(p=>[p.id,p]));
 check(pm.size===evidence.properties.length&&em.size===evidence.enums.length,"duplicate evidence");
 const expected=new Set(ops.operations.map(o=>o.id)),properties=new Set(ops.operations.map(o=>o.source_id));
 check(expected.size===ops.operations.length&&properties.size===pm.size,"operation/evidence mismatch");
 const selectedNames=new Set(evidence.properties.map(p=>p.symbol));
 for(const key of Object.keys(policy.settings))check(selectedNames.has(key),"unknown setting "+key);
 const registry=ops.operations.map(o=>{
  const p=pm.get(o.source_id);check(p,"missing evidence "+o.id);
  for(const k of ["symbol","numeric_id","data_type","area_type","area_enum_ref","value_enum_refs","unit_refs","access_modes","standard_constraints"])check(eq(p[k],o[k]),"evidence mismatch "+o.id+" "+k);
  check(o.execution==="simulation_only"&&["read","write"].includes(o.operation),"unsafe or unknown operation "+o.id);
  check(o.access_modes.some(a=>o.operation==="read"?["READ","READ_WRITE"].includes(a):["WRITE","READ_WRITE"].includes(a)),"unsupported access "+o.id);
  const s=policy.settings[o.symbol],description=policy.descriptions[o.symbol]||s?.meaning||p.description;
  check(typeof description==="string"&&description.length>0,"missing description "+o.id);
  const name=(o.operation==="read"?"get_":"set_")+o.symbol.toLowerCase();check(/^[a-z][a-z0-9_]{0,63}$/.test(name),"bad tool name "+name);
  let valueKind=null;
  if(o.operation==="write"){
   valueKind=o.data_type==="BOOLEAN"?"boolean":s?.kind;
   check(["boolean","range","enum","numeric_enum"].includes(valueKind),"missing write constraints "+o.id);
   if(o.standard_constraints.requires_min_max_supported_value)check(valueKind==="range","range missing "+o.id);
   if(o.standard_constraints.requires_supported_values_list)check(["enum","numeric_enum"].includes(valueKind),"values missing "+o.id);
   if(valueKind==="enum")check(o.value_enum_refs.length===1&&em.has(o.value_enum_refs[0]),"enum evidence missing "+o.id);
  }
  return {name,operation_id:o.id,property_id:o.source_id,numeric_id:o.numeric_id,symbol:o.symbol,operation:o.operation,domain:o.domain,description:(o.operation==="read"?"Read ":"Set ")+description,source_description:p.description,data_type:o.data_type,area_type:o.area_type,area_enum_ref:o.area_enum_ref,value_enum_refs:o.value_enum_refs,unit_refs:o.unit_refs,flagged_api:o.java_permissions.some(j=>j.flagged_api),value_kind:valueKind,permissions:o.java_permissions,execution:"simulation_only",write_policy:o.write_policy};
 });
 check(new Set(registry.map(r=>r.name)).size===registry.length,"duplicate name");
 const outputs={};
 for(const profile of policy.profiles){
  check(!outputs[profile.id],"duplicate profile");
  for(const s of [...profile.disabled_properties,...profile.read_only_properties,...Object.keys(profile.range_overrides),...Object.keys(profile.enum_overrides)])check(selectedNames.has(s),"unknown profile property "+s);
  const capabilities={},tools=[],bindings={},unavailable=[];
  for(const r of registry){
   const p=pm.get(r.property_id),s=policy.settings[r.symbol];
   const off=profile.disabled_properties.includes(r.symbol)||(profile.disable_flagged&&r.flagged_api);
   const readOnly=profile.read_only_properties.includes(r.symbol);
   if(off||(r.operation==="write"&&(readOnly||(r.write_policy==="simulated_parked_profile_only"&&!profile.parked)))){
    unavailable.push({name:r.name,operation_id:r.operation_id,reason:off?"profile_property_unavailable":readOnly?"profile_read_only":"profile_not_parked"});continue;
   }
   const areas=policy.area_overrides[r.symbol]||policy.area_defaults[r.area_type];check(areas?.length&&new Set(areas).size===areas.length,"bad areas "+r.symbol);
   const areaMap={};
   for(const a of areas){
    if(r.area_type==="GLOBAL"){check(a==="GLOBAL","global area mismatch");areaMap[a]=0;continue;}
    const values=em.get(r.area_enum_ref);check(values,"area enum missing "+r.symbol);
    const parts=a.split("|");check(new Set(parts).size===parts.length&&parts.every(k=>values.has(k)&&values.get(k)>0),"invalid area "+a);
    areaMap[a]=parts.reduce((n,k)=>n|values.get(k),0);
   }
   check(new Set(Object.values(areaMap)).size===areas.length,"duplicate numeric area");
   const props={},required=[];
   if(r.area_type!=="GLOBAL"){props.area={type:"string",enum:areas,description:"Exact vehicle area in this synthetic profile. ROW_1_LEFT is driver; ROW_1_RIGHT is front passenger. A combined area is one raw Area ID, not multiple calls."};required.push("area");}
   let valueMap=null;
   if(r.operation==="write"){
    const meaning=s?.meaning||policy.descriptions[r.symbol]||p.description;
    if(r.value_kind==="boolean")props.value={type:"boolean",description:meaning};
    else if(r.value_kind==="range"){
     const q={...s,...profile.range_overrides[r.symbol]};
     check(Number.isFinite(q.min)&&Number.isFinite(q.max)&&q.min<=q.max&&q.step>0&&Number.isInteger((q.max-q.min)/q.step),"invalid range "+r.symbol);
     const type=r.data_type==="INT32"?"integer":"number";check(type==="number"||[q.min,q.max,q.step].every(Number.isInteger),"noninteger range");
     props.value={type,minimum:q.min,maximum:q.max,multipleOf:q.step,description:meaning.replace(/ in this profile, not RPM or a percentage/," in the available profile, not RPM or a percentage").replace(/1 is lowest, 7 is highest/,"1 is lowest, maximum is the highest").replace(/1 to 3 increasing/g,"positive levels indicate increasing").replace(/1 to 3 increasing/g,"positive levels indicate increasing")};
    }else if(r.value_kind==="numeric_enum"){
     check(s.values.length&&new Set(s.values).size===s.values.length&&s.values.every(v=>Number.isFinite(v)&&v>=0&&v<=100),"bad percent enum");
     props.value={type:"number",enum:s.values,description:meaning};
    }else{
     const values=profile.enum_overrides[r.symbol]||s.values,source=em.get(r.value_enum_refs[0]);
     check(values.length&&new Set(values).size===values.length&&values.every(v=>source.has(v)&&s.values.includes(v)),"invalid enum subset "+r.symbol);
     valueMap=Object.fromEntries(values.map(v=>[v,source.get(v)]));
     check(new Set(Object.values(valueMap)).size===values.length,"ambiguous enum aliases "+r.symbol);
     props.value={type:"string",enum:values,description:meaning};
    }
    required.push("value");
   }
   const parameters={type:"object",properties:props,required,additionalProperties:false};
   tools.push({type:"function",function:{name:r.name,description:r.description.replace(/1 is lowest, 7 is highest/,"1 is lowest, maximum is the highest").replace(/1 to 3 increasing/g,"positive levels indicate increasing"),parameters}});
   bindings[r.name]={operation_id:r.operation_id,property_id:r.property_id,numeric_property_id:r.numeric_id,operation:r.operation,area_ids:areaMap,enum_value_map:valueMap,execution:"simulation_only"};
   const c=capabilities[r.property_id]??={symbol:r.symbol,area_ids:areaMap,operations:[],write_value_schema:null,write_enum_value_map:null,source:"synthetic_profile_assumption"};
   check(eq(c.area_ids,areaMap),"inconsistent property areas");
   c.operations.push(r.operation);
   if(r.operation==="write"){c.write_value_schema=props.value;c.write_enum_value_map=valueMap;}
  }
  check(tools.length+unavailable.length===registry.length,"profile coverage");
  const find=s=>Object.values(capabilities).find(c=>c.symbol===s);
  const temp=find("HVAC_TEMPERATURE_SET"),dual=find("HVAC_DUAL_ON"),power=find("HVAC_POWER_ON"),fan=find("HVAC_FAN_DIRECTION"),available=find("HVAC_FAN_DIRECTION_AVAILABLE");
  check(temp&&dual&&power&&fan&&available,"missing HVAC dependency");
  const union=Object.values(temp.area_ids).reduce((n,v)=>n|v,0);
  check(Object.values(dual.area_ids).every(v=>v===union)&&Object.values(power.area_ids).some(v=>v===union),"HVAC coupling mismatch");
  check(eq(fan.area_ids,available.area_ids),"fan direction area mismatch");
  available.synthetic_reported_supported_directions=fan.write_enum_value_map;
  outputs[profile.id]={profile:{schema_version:"1.0",...profile,assumption:"Illustrative synthetic capabilities only; no actual vehicle support, permission or runtime verification. HVAC starts powered on; no side-effect simulation.",capabilities,unavailable},tools,bindings};
 }
 return {registry:{schema_version:"1.0",source_commit:ops.source_commit,selection_operation_count:registry.length,operations:registry},outputs,summary:{operations:registry.length,read:registry.filter(r=>r.operation==="read").length,write:registry.filter(r=>r.operation==="write").length,profiles:Object.fromEntries(Object.entries(outputs).map(([id,o])=>[id,{available_tools:o.tools.length,unavailable_tools:o.profile.unavailable.length,read:o.tools.filter(t=>t.function.name.startsWith("get_")).length,write:o.tools.filter(t=>t.function.name.startsWith("set_")).length}]))}};
}
export function validateCall(tools,name,args){
 const t=tools.find(t=>t.function.name===name);if(!t||!args||typeof args!=="object"||Array.isArray(args))return false;
 const p=t.function.parameters;
 if(Object.keys(args).some(k=>!Object.hasOwn(p.properties,k))||p.required.some(k=>!Object.hasOwn(args,k)))return false;
 for(const [k,v] of Object.entries(args)){
  const s=p.properties[k];
  if(s.type==="string"&&typeof v!=="string"||s.type==="boolean"&&typeof v!=="boolean"||s.type==="integer"&&!Number.isInteger(v)||s.type==="number"&&(typeof v!=="number"||!Number.isFinite(v)))return false;
  if(s.enum&&!s.enum.includes(v))return false;
  if(s.minimum!==undefined&&v<s.minimum||s.maximum!==undefined&&v>s.maximum)return false;
  if(s.multipleOf!==undefined&&Math.abs(v/s.multipleOf-Math.round(v/s.multipleOf))>1e-9)return false;
 }
 return true;
}
export function resolveCall(output,name,args,validateCall){
 if(!validateCall(output.tools,name,args))throw Error("invalid or unavailable call");
 const b=output.bindings[name];if(!b||b.execution!=="simulation_only")throw Error("invalid simulation binding");
 const area=Object.hasOwn(args,"area")?args.area:"GLOBAL";
 if(!Object.hasOwn(b.area_ids,area))throw Error("unknown area binding");
 const result={operation:b.operation,property_id:b.numeric_property_id,area_id:b.area_ids[area],execution:"simulation_only"};
 if(b.operation==="write"){
  if(b.enum_value_map&&!Object.hasOwn(b.enum_value_map,args.value))throw Error("unknown enum binding");
  result.value=b.enum_value_map?b.enum_value_map[args.value]:args.value;
 }
 return result;
}
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const dir=resolve(root,"tools/phase1.2");
const read=p=>JSON.parse(readFileSync(p,"utf8"));
const json=x=>JSON.stringify(x,null,2)+"\n";
export function run(rootDir=root,catalogRoot=null,verify=false){
 const d=resolve(rootDir,"tools/phase1.2");
 const ops=read(resolve(rootDir,"selection/phase1.1/operations.json"));
 const evidence=read(resolve(d,"source-evidence.json")),policy=read(resolve(d,"profile-policy.json"));
 if(evidence.source_commit!==ops.source_commit)throw Error("source commit mismatch");
 if(catalogRoot){
  const docs=evidence.source_artifacts.map(a=>{const b=readFileSync(resolve(catalogRoot,a.path));if(createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex")!==a.git_blob_sha||createHash("sha256").update(b).digest("hex")!==a.sha256)throw Error("source checksum mismatch "+a.path);return JSON.parse(b.toString("utf8"));});
  const actual=extractEvidence(ops,...docs);if(json(actual)!==json({properties:evidence.properties,enums:evidence.enums}))throw Error("evidence mismatch");
 }
 const b=buildSchemas(ops,evidence,policy);
 const out={"registry.json":b.registry,"summary.json":b.summary};
 for(const [id,o] of Object.entries(b.outputs)){out["profiles/"+id+".json"]=o.profile;out["exports/"+id+".tools.json"]=o.tools;out["exports/"+id+".bindings.json"]=o.bindings;}
 for(const [name,data] of Object.entries(out)){const p=resolve(d,name),content=json(data);if(verify){if(readFileSync(p,"utf8")!==content)throw Error("regeneration mismatch "+name);}else{mkdirSync(dirname(p),{recursive:true});writeFileSync(p,content);}}
 return b;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){const args=process.argv.slice(2);const catalogRoot=args.find(a=>a!=="--verify")||null;console.log(JSON.stringify(run(root,catalogRoot,args.includes("--verify")).summary,null,2));}
