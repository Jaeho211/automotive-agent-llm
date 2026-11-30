// Phase 1.1 source-backed selection verification. Node.js 20+; no npm dependencies.
import {readFileSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";

function validate({operations,review,policy,audio,summary,lock,manifest,selection,catalog,system}){
 const fail=m=>{throw Error(m)};
 const check=(c,m)=>{if(!c)fail(m)};
 const sorted=x=>[...x].sort();
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const count=a=>Object.fromEntries([...new Set(a)].sort().map(k=>[k,a.filter(v=>v===k).length]));
 const unique=(a,label)=>{check(new Set(a).size===a.length,`duplicate ${label}`);return new Set(a)};
 const common=new Set(selection.default_research_candidate_ids),blocked=new Set(selection.quarantined_ids);
 const byId=new Map(catalog.properties.map(p=>[p.id,p]));
 unique(catalog.properties.map(p=>p.id),"catalog ID");
 check([operations,review,audio].every(x=>x.source_commit===lock.commit),"source commit mismatch");
 check(manifest.catalog_version===lock.tag.slice(1),"manifest version mismatch");
 for(const a of lock.artifacts){
  const entry=manifest.sources.find(s=>s.path===a.path);
  check(a.sha256===(entry?.sha256??null),`manifest checksum mismatch ${a.path}`);
 }
 check(selection.inventory_count===byId.size,"catalog inventory mismatch");
 check(common.size===selection.default_research_candidate_count,"candidate count mismatch");
 const chosen=new Map();
 for(const g of policy.groups)for(const s of g.symbols){
  check(!chosen.has(s),`duplicate policy symbol ${s}`);
  check(["r","rw"].includes(g.mode),"invalid selection mode");
  chosen.set(s,g);
 }
 unique(review.records.map(r=>r.id),"review ID");
 check(review.records.length===byId.size,"review coverage mismatch");
 unique(operations.operations.map(o=>o.id),"operation ID");
 const reviewed=new Map(review.records.map(r=>[r.id,r]));
 const byOp=new Map(operations.operations.map(o=>[o.id,o]));
 const expected=[];
 function disposition(p){
  const s=p.symbol;
  if(blocked.has(p.id))return ["excluded","quarantined_source_conflict"];
  if(!common.has(p.id))return ["deferred","source_only_definition"];
  if(p.java.some(j=>j.deprecated))return ["excluded","deprecated_source"];
  if(!p.java.some(j=>j.permission_status==="resolved_annotation"))return ["deferred","permission_evidence_missing_or_internal"];
  if(/^(ADAS_|AUTOMATIC_EMERGENCY|FORWARD_COLLISION|BLIND_SPOT|LANE_|EMERGENCY_LANE|CRUISE_|ADAPTIVE_CRUISE|HANDS_ON|DRIVER_DROWSINESS|DRIVER_DISTRACTION|LOW_SPEED_|CROSS_TRAFFIC|ELECTRONIC_STABILITY|ABS_|TRACTION_CONTROL|VEHICLE_DRIVING_AUTOMATION)/.test(s))return ["deferred","driving_safety_or_perception_context"];
  if(/^(SEAT_(?!FOOTWELL)|STEERING_WHEEL_|MIRROR_[ZY]_|WINDOW_MOVE|DOOR_MOVE|GLOVE_BOX_|WINDSHIELD_WIPERS_SWITCH|TURN_SIGNAL_SWITCH|VEHICLE_HORN|PARKING_BRAKE|EV_BRAKE_REGENERATION|EV_STOPPING_MODE)/.test(s))return ["deferred","motion_safety_or_context_dependent"];
  if(/^(HW_|VHAL_|WATCHDOG_|CLUSTER_|AP_POWER_|POWER_POLICY|CURRENT_POWER_POLICY|INITIAL_USER|SWITCH_USER|CREATE_USER|REMOVE_USER|USER_IDENTIFICATION|STORAGE_|CAMERA_SERVICE|SUPPORTED_PROPERTY|DISABLED_OPTIONAL|SUPPORT_CUSTOMIZE|EVS_)/.test(s))return ["excluded","system_protocol_or_internal_control"];
  if(/^(INFO_VIN|LOCATION_CHARACTERIZATION|ANDROID_EPOCH_TIME|EXTERNAL_CAR_TIME)/.test(s))return ["deferred","privacy_or_system_metadata"];
  if(/^(HEADLIGHTS_SWITCH|HIGH_BEAM_LIGHTS_SWITCH|FOG_LIGHTS_SWITCH|FRONT_FOG_LIGHTS_SWITCH|REAR_FOG_LIGHTS_SWITCH|HAZARD_LIGHTS_SWITCH)/.test(s))return ["deferred","exterior_light_safety_control"];
  return ["deferred","outside_initial_task_coverage"];
 }
 for(const p of catalog.properties){
  const r=reviewed.get(p.id),g=chosen.get(p.symbol);
  check(r?.symbol===p.symbol,`review source mismatch ${p.id}`);
  if(!g){check(equal([r.decision,r.reason_code],disposition(p)),`incorrect disposition ${p.id}`);continue}
  check(common.has(p.id)&&!blocked.has(p.id)&&!p.java.some(j=>j.deprecated)&&p.java.some(j=>j.permission_status==="resolved_annotation"),`ineligible property ${p.id}`);
  const modes=g.mode==="rw"?["read","write"]:["read"];
  check(r.decision==="selected"&&r.reason_code===g.domain&&equal(r.selected_operations,modes)&&r.reason===g.reason,`review selection mismatch ${p.id}`);
  const canWrite=p.access_modes.some(a=>["WRITE","READ_WRITE"].includes(a));
  check(equal(r.unselected_operations,canWrite&&!modes.includes("write")?["write"]:[]),`unselected operations mismatch ${p.id}`);
  for(const mode of modes){
   const id=`${p.id}.${mode}`,o=byOp.get(id);expected.push(id);
   check(!!o,`missing operation ${id}`);
   const access=p.access_modes.some(a=>mode==="read"?["READ","READ_WRITE"].includes(a):["WRITE","READ_WRITE"].includes(a));
   check(access,`unsupported access ${id}`);
   for(const k of ["symbol","numeric_id","data_type","area_type","area_enum_ref","value_enum_refs","unit_refs","access_modes","standard_constraints"])check(equal(o[k],p[k]),`source field mismatch ${id}:${k}`);
   const permissions=p.java.map(j=>({symbol:j.symbol,annotations:j.permission_annotations,flagged_api:j.flagged_api,system_api:j.system_api,hidden_documented:j.hidden_documented}));
   check(equal(o.java_permissions,permissions),`permission mismatch ${id}`);
   check(o.source_id===p.id&&o.operation===mode&&o.domain===g.domain&&o.source_kind==="aaos_property"&&o.reason===g.reason,`identity mismatch ${id}`);
   check(o.availability==="profile_required"&&o.execution==="simulation_only",`execution scope mismatch ${id}`);
   check(o.write_policy===(mode==="write"?(g.domain==="body"?"simulated_parked_profile_only":"simulated_profile_validation_required"):null),`write policy mismatch ${id}`);
  }
 }
 check(equal(sorted(expected),sorted([...byOp.keys()])),"operation set mismatch");
 check(review.records.filter(r=>r.decision==="selected").length===chosen.size,"policy coverage mismatch");
 unique(audio.operations.map(o=>o.id),"audio ID");
 check(audio.operations.length===policy.audio.length,"audio count mismatch");
 for(const [symbol,suffix,mode] of policy.audio){
  const matches=system.members.filter(m=>m.owner==="android.car.media.CarAudioManager"&&m.kind==="method"&&m.signature.endsWith(suffix));
  check(matches.length===1,`audio source match ${symbol}`);
  const m=matches[0],o=audio.operations.find(o=>o.symbol===symbol);
  const id=`aaos.service.CarAudioManager.${symbol}.${suffix.slice(suffix.indexOf("(")+1,suffix.indexOf(")")).replaceAll(", ","_")}`;
  check(o&&o.id===id&&o.owner===m.owner&&o.signature===m.signature&&o.source_line===m.line&&o.operation===mode&&o.surface==="system"&&o.source_kind==="car_service_method"&&o.decision==="extension_candidate"&&o.execution==="simulation_only",`audio reference mismatch ${symbol}`);
 }
 const actual={property_inventory:review.records.length,selected_properties:chosen.size,selected_operations:operations.operations.length,operation_counts:count(operations.operations.map(o=>o.operation)),domain_counts:count(operations.operations.map(o=>o.domain)),property_disposition:count(review.records.map(r=>r.decision)),excluded_deferred_reasons:count(review.records.filter(r=>r.decision!=="selected").map(r=>r.reason_code)),audio_extension_candidates:audio.operations.length,flagged_property_count:new Set(operations.operations.filter(o=>o.java_permissions.some(j=>j.flagged_api)).map(o=>o.source_id)).size};
 check(equal(actual,summary)&&equal(actual,operations.summary)&&equal(actual,review.summary),"summary mismatch");
 return actual;
}

const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const dir=resolve(root,"selection/phase1.1");
const read=p=>JSON.parse(readFileSync(p,"utf8"));
const catalogRoot=process.argv[2];
if(!catalogRoot)throw Error("Usage: node scripts/verify_phase1_selection.mjs /path/to/automotive-api-catalog");
const lock=read(resolve(root,"sources/catalog-lock.json"));
const sources=lock.artifacts.map(a=>{
 const bytes=readFileSync(resolve(catalogRoot,a.path));
  const blob=createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
 const sha=createHash("sha256").update(bytes).digest("hex");
 if(blob!==a.git_blob_sha||(a.sha256!==null&&sha!==a.sha256))throw Error("source hash mismatch "+a.path);
 return JSON.parse(bytes.toString("utf8"));
});
const [manifest,selection,catalog,system]=sources;
const input={operations:read(resolve(dir,"operations.json")),review:read(resolve(dir,"property-review.json")),policy:read(resolve(dir,"policy.json")),audio:read(resolve(dir,"audio-extension.json")),summary:read(resolve(dir,"summary.json")),lock,manifest,selection,catalog,system};
console.log(JSON.stringify(validate(input),null,2));
const negativeTests=[
 ["missing_review",x=>x.review.records.pop()],
 ["duplicate_operation",x=>x.operations.operations.push(x.operations.operations[0])],
 ["bad_source_value",x=>x.operations.operations[0].numeric_id=-1],
 ["quarantine_bypass",x=>x.selection.default_research_candidate_ids.pop()],
 ["unsafe_execution",x=>x.operations.operations[0].execution="live"],
 ["audio_signature_mismatch",x=>x.audio.operations[0].signature="invalid"],
 ["bad_summary",x=>x.summary.selected_operations=0],
 ["bad_manifest_hash",x=>x.lock.artifacts[1].sha256="wrong"]
];
for(const [name,mutate] of negativeTests){const x=JSON.parse(JSON.stringify(input));mutate(x);let rejected=false;try{validate(x)}catch(e){rejected=true;}if(!rejected)throw Error("negative test failed: "+name);}
console.log("PASS: source hashes, selection, summary and "+negativeTests.length+" negative tests.");
