import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";
function build(reg,base,evidence,policy){
 const check=(v,m)=>{if(!v)throw Error(m)};
 const baseNames=new Set(base.map(t=>t.function.name)),registryNames=new Set(reg.operations.map(o=>o.name));
 check(baseNames.size===base.length&&baseNames.size===registryNames.size&&[...baseNames].every(n=>registryNames.has(n)),"baseline mismatch");
 const em=new Map(evidence.action_members.map(m=>[m.symbol,m.value])),fields=new Map(evidence.speed_fields.map(f=>[f.name,f]));
 check(em.size===evidence.action_members.length&&new Set(policy.actions).size===policy.actions.length&&policy.actions.every(x=>em.has(x)),"enum evidence mismatch");
 check(fields.get("target_speed_factor")?.type==="double"&&fields.get("is_restore_target_speed")?.type==="bool","speed field evidence mismatch");
 check(policy.factor_values.length>0&&new Set(policy.factor_values).size===policy.factor_values.length&&policy.factor_values.every(x=>typeof x==="number"&&x>0&&x<1),"bad factor subset");
 check(policy.derived_speed.unit==="km/h"&&policy.derived_speed.minimum>0&&policy.derived_speed.maximum>=policy.derived_speed.minimum,"bad derived bounds");
 const defs=[
 {name:"request_ad_maneuver",kind:"source_backed_request",source:"apollo.external_command.ActionCommand",description:"Request current-lane preference (FOLLOW), left/right lane change (CHANGE_LEFT/CHANGE_RIGHT), or safe roadside stop (PULL_OVER) in simulation. A request is not approval or completed motion."},
 {name:"request_ad_speed_command",kind:"source_backed_request",source:"apollo.external_command.SpeedCommand",description:"Express exactly one simulated speed-command variant: target_speed_factor (fraction of previous requested target, less than one), or is_restore_target_speed=true (restore original target). Not actual acceleration or a safety override."},
 {name:"request_ad_speed_preference",kind:"derived_simulation_request",source:null,description:"Express exactly one occupant speed preference: direction FASTER/SLOWER when no number is given, or explicit absolute preferred speed target_speed_kph in km/h. An abstract simulated preference, not an upstream API payload or guaranteed speed."}];
 check(defs.every(d=>!baseNames.has(d.name)),"name collision");
 const obj=(properties,required=Object.keys(properties))=>({type:"object",properties,required,additionalProperties:false});
 const choice=(properties)=>({...obj(properties,[]),oneOf:Object.keys(properties).map(k=>obj({[k]:properties[k]}))});
 const fn=(d,parameters)=>({type:"function",function:{name:d.name,description:d.description,parameters}});
 const profiles={};
 for(const p of policy.profiles){
  check(!Object.hasOwn(profiles,p.id)&&p.actions.every(x=>policy.actions.includes(x))&&new Set(p.actions).size===p.actions.length,"bad profile actions");
  check(!p.parked||(!p.actions.length&&!p.raw_speed&&!p.derived_speed),"parked AD exposure");
  check(Number.isInteger(p.maximum)&&p.maximum>=policy.derived_speed.minimum&&p.maximum<=policy.derived_speed.maximum,"bad profile maximum");
  const cabin=base.filter(t=>p.parked||reg.operations.find(o=>o.name===t.function.name).write_policy!=="simulated_parked_profile_only"),ad=[],metadata={};
  if(p.actions.length){ad.push(fn(defs[0],obj({command:{type:"string",enum:p.actions}})));metadata[defs[0].name]={kind:defs[0].kind,source:defs[0].source,enum_map:Object.fromEntries(p.actions.map(x=>[x,em.get(x)])),execution:"schema_only_no_actuation"};}
  if(p.raw_speed){ad.push(fn(defs[1],choice({target_speed_factor:{type:"number",enum:policy.factor_values},is_restore_target_speed:{type:"boolean",const:true}})));metadata[defs[1].name]={kind:defs[1].kind,source:defs[1].source,oneof:"linear_speed",execution:"schema_only_no_actuation"};}
  if(p.derived_speed){ad.push(fn(defs[2],choice({direction:{type:"string",enum:policy.derived_speed.directions},target_speed_kph:{type:"integer",minimum:policy.derived_speed.minimum,maximum:p.maximum}})));metadata[defs[2].name]={kind:defs[2].kind,source:null,reference_evidence:["apollo.speed.planner_dispatch","autoware.speed.limit_contract"],execution:"schema_only_no_actuation"};}
  const tools=[...cabin,...ad],available=new Set(tools.map(t=>t.function.name)),unavailable=[...base.filter(t=>!available.has(t.function.name)).map(t=>({name:t.function.name,reason:"parked_only_cabin_write"})),...defs.filter(d=>!available.has(d.name)).map(d=>({name:d.name,reason:"ad_request_not_supported"}))];
  check(available.size===tools.length&&tools.length+unavailable.length===base.length+defs.length,"profile coverage");
  profiles[p.id]={profile:{...p,assumption:policy.assumptions,unavailable},tools,source_only_tools:tools.filter(t=>t.function.name!==defs[2].name),ad_tools:ad,metadata};
 }
 return {registry:{baseline_count:base.length,source_backed_extension_count:2,derived_extension_count:1,total:base.length+3,definitions:defs,source_evidence:evidence.catalog},profiles,summary:{baseline:base.length,source_backed_total:base.length+2,expanded_total:base.length+3,profiles:Object.fromEntries(Object.entries(profiles).map(([k,p])=>[k,{available:p.tools.length,source_only:p.source_only_tools.length,ad:p.ad_tools.length,unavailable:p.profile.unavailable.length}]))}};
}
function matches(s,v){
 if(s.type==="object"){
  if(v===null||typeof v!=="object"||Array.isArray(v))return false;
  const props=s.properties||{};
  if((s.required||[]).some(k=>!Object.hasOwn(v,k)))return false;
  if(s.additionalProperties===false&&Object.keys(v).some(k=>!Object.hasOwn(props,k)))return false;
  if(Object.keys(v).some(k=>Object.hasOwn(props,k)&&!matches(props[k],v[k])))return false;
 }else if(s.type==="string"&&typeof v!=="string"||s.type==="boolean"&&typeof v!=="boolean"||s.type==="integer"&&!Number.isInteger(v)||s.type==="number"&&(typeof v!=="number"||!Number.isFinite(v)))return false;
 if(s.enum&&!s.enum.includes(v)||Object.hasOwn(s,"const")&&v!==s.const||s.minimum!==undefined&&v<s.minimum||s.maximum!==undefined&&v>s.maximum)return false;
 if(s.oneOf&&s.oneOf.filter(b=>matches(b,v)).length!==1)return false;
 return true;
}
function classify(profile,name,args){
 const t=profile.ad_tools.find(t=>t.function.name===name);
 if(!t||!matches(t.function.parameters,args))return {valid:false,reason:"invalid_or_unavailable_request"};
 const m=profile.metadata[name];
 return {valid:true,kind:m.kind,source:m.source,request:JSON.parse(JSON.stringify(args)),execution:"schema_only_no_actuation",planner_acceptance:"not_evaluated",maneuver_completion:"not_evaluated"};
}
function exercise(b){
 const a=b.profiles.ad_active_v1,r=b.profiles.ad_restricted_v1,p=b.profiles.ad_parked_v1;
 let positive=0,negative=0;
 const test=(profile,name,args,want)=>{const x=classify(profile,name,args);if(x.valid!==want||want&&(x.execution!=="schema_only_no_actuation"||x.planner_acceptance!=="not_evaluated"))throw Error("bad request "+name+JSON.stringify(args));want?positive++:negative++;};
 for(const command of ["FOLLOW","CHANGE_LEFT","CHANGE_RIGHT","PULL_OVER"])test(a,"request_ad_maneuver",{command},true);
 for(const target_speed_factor of [0.5,0.6,0.7,0.8,0.9])test(a,"request_ad_speed_command",{target_speed_factor},true);
 test(a,"request_ad_speed_command",{is_restore_target_speed:true},true);
 for(const direction of ["FASTER","SLOWER"])test(a,"request_ad_speed_preference",{direction},true);
 for(const target_speed_kph of [10,80,100])test(a,"request_ad_speed_preference",{target_speed_kph},true);
 for(const command of ["STOP","START","CLEAR_PLANNING","SWITCH_TO_AUTO","CHANGE_LEFT_NOW",1])test(a,"request_ad_maneuver",{command},false);
 for(const x of [{},{target_speed_factor:1.2},{target_speed_factor:0},{target_speed_factor:0.55},{is_restore_target_speed:false},{target_speed_factor:0.8,is_restore_target_speed:true},{target_speed:20},{target_speed_factor:"0.8"}])test(a,"request_ad_speed_command",x,false);
 for(const x of [{},{direction:"FASTER",target_speed_kph:80},{direction:"OVERRIDE_LIMIT"},{target_speed_kph:101},{target_speed_kph:0},{target_speed_kph:80.5},{target_speed_kph:"80"},{direction:"FASTER",throttle:1}])test(a,"request_ad_speed_preference",x,false);
 test(r,"request_ad_maneuver",{command:"PULL_OVER"},true);test(r,"request_ad_maneuver",{command:"CHANGE_LEFT"},false);test(r,"request_ad_speed_command",{target_speed_factor:0.8},false);test(r,"request_ad_speed_preference",{target_speed_kph:60},true);test(r,"request_ad_speed_preference",{target_speed_kph:80},false);
 for(const n of ["request_ad_maneuver","request_ad_speed_command","request_ad_speed_preference"])test(p,n,{},false);
 if(a.tools.some(t=>t.function.name==="set_door_lock")||!p.tools.some(t=>t.function.name==="set_door_lock")||a.source_only_tools.some(t=>t.function.name==="request_ad_speed_preference"))throw Error("profile isolation failure");
 return {positive,negative,profile_accounting:"pass",parked_policy:"pass",source_only_isolation:"pass"};
}
function exportsOf(b){
 const out={"registry.json":b.registry,"summary.json":b.summary};
 for(const [id,p] of Object.entries(b.profiles)){out["profiles/"+id+".json"]=p.profile;out["exports/"+id+".tools.json"]=p.tools;out["exports/"+id+".source-only.tools.json"]=p.source_only_tools;out["exports/"+id+".ad-metadata.json"]=p.metadata;}
 return out;
}
const root=resolve(dirname(fileURLToPath(import.meta.url)),".."),dir="tools/autonomous-driving/";
const read=p=>JSON.parse(readFileSync(resolve(root,p),"utf8"));
const b=build(read("tools/phase1.2/registry.json"),read("tools/phase1.2/exports/synthetic_phev_v1.tools.json"),read(dir+"source-evidence.json"),read(dir+"policy.json"));
for(const [name,data] of Object.entries(exportsOf(b))){const p=resolve(root,dir+name),s=JSON.stringify(data,null,2)+"\n";if(process.argv.includes("--verify")){if(readFileSync(p,"utf8")!==s)throw Error("regeneration mismatch "+name);}else{mkdirSync(dirname(p),{recursive:true});writeFileSync(p,s);}}
console.log(JSON.stringify({summary:b.summary,tests:exercise(b)},null,2));
