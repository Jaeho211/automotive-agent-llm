import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";
function build(reg,base,evidence,policy){
 const check=(ok,m)=>{if(!ok)throw Error(m)};
 const defs=new Map(evidence.definitions.map(d=>[d.name,d]));
 const field=(d,n)=>defs.get(d)?.members.find(m=>m.name===n);
 check(reg.total===94&&reg.source_backed_extension_count===2&&reg.derived_extension_count===1,"baseline contract changed");
 check(field("LaneFollowCommand","end_pose")?.type==="Pose"&&field("LaneFollowCommand","end_pose")?.label==="required"&&field("LaneFollowCommand","way_point")?.label==="repeated","route source mismatch");
 check(field("ValetParkingCommand","parking_spot_id")?.type==="string"&&field("ValetParkingCommand","parking_spot_id")?.label==="required","parking source mismatch");
 check(["x","y"].every(n=>field("Pose",n)?.type==="double"&&field("Pose",n)?.label==="required"),"pose source mismatch");
 check(policy.map_fixture.poses.length>0&&policy.map_fixture.poses.every(p=>Object.keys(p).length===2&&Number.isFinite(p.x)&&Number.isFinite(p.y)),"bad synthetic pose");
 check(new Set(policy.map_fixture.poses.map(p=>JSON.stringify(p))).size===policy.map_fixture.poses.length,"duplicate pose");
 check(policy.map_fixture.parking_spot_ids.length>0&&new Set(policy.map_fixture.parking_spot_ids).size===policy.map_fixture.parking_spot_ids.length&&policy.map_fixture.parking_spot_ids.every(s=>/^SIM_[A-Z0-9]+$/.test(s)),"bad parking IDs");
 const definitions=[
 {name:"request_ad_lane_follow",kind:"source_backed_request",source:"apollo.external_command.LaneFollowCommand",description:"Request a new route to an explicitly specified fictional map pose, optionally through specified fictional waypoint poses. Only use coordinates explicitly supplied in the request. Never infer coordinates from place names. No route or movement is executed."},
 {name:"request_ad_valet_parking",kind:"source_backed_request",source:"apollo.external_command.ValetParkingCommand",description:"Request parking at an explicitly specified synthetic map parking spot ID. Do not guess an ID or infer that a space is free. No parking is executed."},
 {name:"request_ad_destination",kind:"derived_simulation_request",source:null,description:"Request a named destination for a new or existing trip, optionally with explicitly named intermediate waypoints. Preserve the occupant's place text; do not invent coordinates, route or extra places. SET_DESTINATION starts a new trip request; CHANGE_DESTINATION replaces the requested destination of an existing trip. This is an unresolved preference, not a routing API."},
 {name:"request_ad_find_parking",kind:"derived_simulation_request",source:null,description:"Request assistance finding a suitable parking space, optionally near an explicitly named location. Do not invent a parking spot ID, assume occupancy, or execute parking."},
 {name:"request_ad_trip_control",kind:"derived_simulation_request",source:null,description:"Request an ordinary trip pause at a safe place or resume an existing paused trip, when supported by the synthetic profile. Not emergency braking, MRM, planner cancellation, mode change or permission to move."}];
 const names=new Set(definitions.map(d=>d.name));
 check(names.size===definitions.length&&Object.values(base).every(a=>a.every(t=>!names.has(t.function.name))),"name collision");
 const obj=(properties,required=Object.keys(properties))=>({type:"object",properties,required,additionalProperties:false});
 const pose={...obj({x:{type:"number"},y:{type:"number"}}),oneOf:policy.map_fixture.poses.map(p=>obj({x:{type:"number",const:p.x},y:{type:"number",const:p.y}}))};
 const text={type:"string",minLength:1,maxLength:160,description:"Explicitly spoken nonempty place text, no inferred location."};
 const fn=(d,parameters)=>({type:"function",function:{name:d.name,description:d.description,parameters}});
 const profiles={};
 for(const p of policy.profiles){
  check(!Object.hasOwn(profiles,p.id)&&Object.hasOwn(base,p.base),"profile mismatch");
  check(p.destination.every(v=>v===(p.trip_state==="no_active_trip"?"SET_DESTINATION":"CHANGE_DESTINATION")),"destination state mismatch");
  check(p.trip_control.every(v=>v===(p.trip_state==="active"?"PAUSE_AT_SAFE_PLACE":p.trip_state==="paused"?"RESUME_EXISTING_TRIP":null)),"trip state mismatch");
  check(!p.raw_route||p.trip_state==="no_active_trip","unverified replacement");
  const inherited=base[p.base].filter(t=>!p.exclude_existing_ad||!t.function.name.startsWith("request_ad_"));
  const added=[];
  if(p.raw_route)added.push(fn(definitions[0],obj({end_pose:pose,way_point:{type:"array",maxItems:2,items:pose}},["end_pose"])));
  if(p.raw_parking)added.push(fn(definitions[1],obj({parking_spot_id:{type:"string",enum:policy.map_fixture.parking_spot_ids}})));
  if(p.destination.length)added.push(fn(definitions[2],obj({intent:{type:"string",enum:p.destination},destination:text,waypoints:{type:"array",maxItems:2,items:text}},["intent","destination"])));
  if(p.find_parking)added.push(fn(definitions[3],obj({near:text},[])));
  if(p.trip_control.length)added.push(fn(definitions[4],obj({action:{type:"string",enum:p.trip_control}})));
  const tools=[...inherited,...added],available=new Set(tools.map(t=>t.function.name));
  check(available.size===tools.length,"duplicate combined tool");
  const sourceOnly=tools.filter(t=>!["request_ad_speed_preference","request_ad_destination","request_ad_find_parking","request_ad_trip_control"].includes(t.function.name));
  const metadata=Object.fromEntries(added.map(t=>{const d=definitions.find(x=>x.name===t.function.name);return[d.name,{kind:d.kind,source:d.source,execution:"schema_only_no_actuation",mapping:d.kind==="source_backed_request"?"Selected request fields only; no serialization or endpoint call.":"Unresolved research intent; no upstream payload."}]}));
  profiles[p.id]={profile:{...p,assumption:policy.assumptions,available_count:tools.length,unavailable_count:reg.total+definitions.length-tools.length,unavailable_mission_tools:definitions.filter(d=>!available.has(d.name)).map(d=>d.name)},tools,source_only_tools:sourceOnly,mission_tools:added,metadata};
 }
 return{registry:{baseline:reg.total,existing_aaos:reg.baseline_count,source_backed_total:reg.baseline_count+reg.source_backed_extension_count+2,derived_total:reg.derived_extension_count+3,total:reg.total+definitions.length,definitions,source_evidence:evidence.catalog},profiles,summary:{registry_total:reg.total+definitions.length,source_backed_total:reg.baseline_count+reg.source_backed_extension_count+2,derived_total:reg.derived_extension_count+3,profiles:Object.fromEntries(Object.entries(profiles).map(([k,p])=>[k,{available:p.tools.length,source_only:p.source_only_tools.length,mission:p.mission_tools.length,unavailable:p.profile.unavailable_count}]))}};
}
function matches(s,v){
 if(s.type==="object"){
  if(v===null||typeof v!=="object"||Array.isArray(v))return false;
  const props=s.properties||{};
  if((s.required||[]).some(k=>!Object.hasOwn(v,k))||s.additionalProperties===false&&Object.keys(v).some(k=>!Object.hasOwn(props,k)))return false;
  if(Object.keys(v).some(k=>Object.hasOwn(props,k)&&!matches(props[k],v[k])))return false;
 }else if(s.type==="array"){
  if(!Array.isArray(v)||s.maxItems!==undefined&&v.length>s.maxItems||s.items&&v.some(x=>!matches(s.items,x)))return false;
 }else if(s.type==="string"){
  if(typeof v!=="string"||!v.trim()||s.minLength!==undefined&&[...v].length<s.minLength||s.maxLength!==undefined&&[...v].length>s.maxLength)return false;
 }else if(s.type==="number"&&(typeof v!=="number"||!Number.isFinite(v)))return false;
 if(s.enum&&!s.enum.includes(v)||Object.hasOwn(s,"const")&&s.const!==v)return false;
 if(s.oneOf&&s.oneOf.filter(b=>matches(b,v)).length!==1)return false;
 return true;
}
function classify(profile,name,args){
 const t=profile.mission_tools.find(t=>t.function.name===name);
 if(!t||!matches(t.function.parameters,args))return{valid:false,reason:"invalid_or_unavailable_request"};
 const m=profile.metadata[name];return{valid:true,kind:m.kind,source:m.source,request:JSON.parse(JSON.stringify(args)),execution:"schema_only_no_actuation",destination_resolution:"not_evaluated",planner_acceptance:"not_evaluated",maneuver_completion:"not_evaluated"};
}
function exercise(b){
 const p=b.profiles.mission_parked_v1,a=b.profiles.mission_active_v1,r=b.profiles.mission_restricted_v1,s=b.profiles.mission_paused_v1;
 let positive=0,negative=0;
 const test=(profile,name,args,want)=>{const out=classify(profile,name,args);if(out.valid!==want||want&&(out.execution!=="schema_only_no_actuation"||out.planner_acceptance!=="not_evaluated"||out.destination_resolution!=="not_evaluated"))throw Error("bad result "+name+JSON.stringify(args));want?positive++:negative++;};
 const route="request_ad_lane_follow",park="request_ad_valet_parking",dest="request_ad_destination",find="request_ad_find_parking",ctrl="request_ad_trip_control";
 for(const x of [{end_pose:{x:10,y:20}},{end_pose:{x:30,y:40},way_point:[{x:10,y:20},{x:50,y:60}]}])test(p,route,x,true);
 for(const x of [{},{end_pose:{x:10,y:40}},{end_pose:{x:10}},{end_pose:"서울역"},{end_pose:{x:10,y:20,heading:0}},{end_pose:{x:10,y:20},way_point:[{x:10,y:20},{x:30,y:40},{x:50,y:60}]},{end_pose:{x:10,y:20},target_speed:20}])test(p,route,x,false);
 test(a,route,{end_pose:{x:10,y:20}},false);
 for(const spot of ["SIM_P01","SIM_P02","SIM_P03"])test(p,park,{parking_spot_id:spot},true);
 for(const x of [{},{parking_spot_id:"P999"},{parking_spot_id:"가까운 곳"},{parking_spot_id:"SIM_P01",force:true}])test(p,park,x,false);
 test(a,park,{parking_spot_id:"SIM_P01"},true);test(r,park,{parking_spot_id:"SIM_P01"},false);
 test(p,dest,{intent:"SET_DESTINATION",destination:"서울역"},true);
 test(p,dest,{intent:"SET_DESTINATION",destination:"공항",waypoints:["호텔","식당"]},true);
 for(const x of [{intent:"CHANGE_DESTINATION",destination:"공항"},{intent:"SET_DESTINATION",destination:" "},{intent:"SET_DESTINATION",destination:"x".repeat(161)},{intent:"SET_DESTINATION",destination:"공항",waypoints:["a","b","c"]},{intent:"SET_DESTINATION",destination:"공항",coordinates:[1,2]},{destination:"공항"}])test(p,dest,x,false);
 test(a,dest,{intent:"CHANGE_DESTINATION",destination:"공항"},true);test(r,dest,{intent:"CHANGE_DESTINATION",destination:"호텔"},true);test(s,dest,{intent:"CHANGE_DESTINATION",destination:"호텔"},true);
 test(a,dest,{intent:"SET_DESTINATION",destination:"공항"},false);
 test(p,find,{},true);test(a,find,{near:"서울역"},true);test(r,find,{},false);test(p,find,{parking_spot_id:"SIM_P01"},false);test(p,find,{near:""},false);
 test(a,ctrl,{action:"PAUSE_AT_SAFE_PLACE"},true);test(r,ctrl,{action:"PAUSE_AT_SAFE_PLACE"},true);test(s,ctrl,{action:"RESUME_EXISTING_TRIP"},true);
 for(const [profile,action] of [[p,"RESUME_EXISTING_TRIP"],[a,"RESUME_EXISTING_TRIP"],[s,"PAUSE_AT_SAFE_PLACE"],[a,"EMERGENCY_STOP"],[a,"CLEAR_PLANNING"],[a,"SWITCH_TO_AUTO"]])test(profile,ctrl,{action},false);
 for(const o of Object.values(b.profiles)){if(o.tools.length+o.profile.unavailable_count!==b.registry.total||o.source_only_tools.some(t=>["request_ad_speed_preference",dest,find,ctrl].includes(t.function.name)))throw Error("isolation failure");}
 if(s.tools.some(t=>t.function.name==="request_ad_maneuver"||t.function.name==="set_door_lock"))throw Error("paused policy failure");
 return{positive,negative,profile_accounting:"pass",source_only_isolation:"pass",paused_policy:"pass"};
}
function outputsOf(b){const out={"registry.json":b.registry,"summary.json":b.summary};for(const [id,p] of Object.entries(b.profiles)){out["profiles/"+id+".json"]=p.profile;out["exports/"+id+".tools.json"]=p.tools;out["exports/"+id+".source-only.tools.json"]=p.source_only_tools;out["exports/"+id+".mission-metadata.json"]=p.metadata;}return out;}
const root=resolve(dirname(fileURLToPath(import.meta.url)),".."),dir="tools/driving-mission/",ad="tools/autonomous-driving/";
const read=p=>JSON.parse(readFileSync(resolve(root,p),"utf8"));
const b=build(read(ad+"registry.json"),{parked:read(ad+"exports/ad_parked_v1.tools.json"),active:read(ad+"exports/ad_active_v1.tools.json"),restricted:read(ad+"exports/ad_restricted_v1.tools.json")},read(dir+"source-evidence.json"),read(dir+"policy.json"));
for(const [name,data] of Object.entries(outputsOf(b))){const p=resolve(root,dir+name),s=JSON.stringify(data,null,2)+"\n";if(process.argv.includes("--verify")){if(readFileSync(p,"utf8")!==s)throw Error("regeneration mismatch "+name);}else{mkdirSync(dirname(p),{recursive:true});writeFileSync(p,s);}}
console.log(JSON.stringify({summary:b.summary,tests:exercise(b)},null,2));
