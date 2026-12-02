import {readFileSync,existsSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";
import {load} from "./phase1_benchmark.mjs";
import {makePlan,teacherRecord} from "./plan_phase1_training.mjs";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const read=p=>readFileSync(resolve(root,p),"utf8"),json=p=>JSON.parse(read(p));
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const equal=(a,b,msg)=>assert.deepEqual(canonical(a),canonical(b),msg);
const base="training/phase1.5/",dir=base+"teacher_responses/";
const report=json(base+"quality/english-positive-review-v1.json");
const {split,profiles}=load(),policy=json(base+"policy.json"),plan=makePlan(split,profiles,policy,"pilot");
const english=plan.rows.filter(r=>r.language==="en"),byId=new Map(english.map(r=>[r.request_id,r]));
assert.equal(english.length,828);assert.equal(report.rows.length,828);
assert.equal(new Set(report.rows.map(r=>r.request_id)).size,828);
assert(report.rows.every(r=>byId.has(r.request_id)&&r.final_accepted===false));
const seen=new Set(),packetSeen=new Set(),firstSeen=[];
const initial=[
 [5,"Read Actual cabin illumination state, not switch position.",{}],[6,"Read Actual cabin illumination state, not switch position.",{}],[7,"Read Actual cabin illumination state, not switch position.",{}],[8,"Read Actual cabin illumination state, not switch position.",{}],
 [13,"Read Cabin light switch setting, not actual illumination state.",{}],[14,"Read Cabin light switch setting, not actual illumination state.",{}],[15,"Read Cabin light switch setting, not actual illumination state.",{}],[16,"Read Cabin light switch setting, not actual illumination state.",{}],
 [21,"Read Display distance unit only.",{}],[22,"Read Display distance unit only.",{}],[23,"Read Display distance unit only.",{}],[24,"Read Display distance unit only.",{}],
 [29,"Read Reported door child lock state; distinct from ordinary door lock and window child lock.",{area:"ROW_2_RIGHT"}],[30,"Read Reported door child lock state; distinct from ordinary door lock and window child lock.",{area:"ROW_2_LEFT"}],[31,"Read Reported door child lock state; distinct from ordinary door lock and window child lock.",{area:"ROW_2_RIGHT"}],[32,"Read Reported door child lock state; distinct from ordinary door lock and window child lock.",{area:"ROW_2_LEFT"}]
];
const firstMap=new Map(initial.map(([n,intent,args])=>["train-20261201-"+String(n).padStart(6,"0"),{intent,args}]));
for(const b of json(dir+"batch-index.json").batches.filter(b=>b.batch_id.startsWith("positive"))){
 const raw=read(dir+b.raw_path).trim().split("\n").map(JSON.parse),rawIds=new Set(raw.map(r=>r.request_id));
 equal([...rawIds].sort(),[...b.expected_ids].sort(),"batch ID mismatch "+b.batch_id);
 const path=dir+"requests/"+b.batch_id+".json";
 const records=existsSync(resolve(root,path))?json(path).records:null;
 const packets=records?new Map(records.map(r=>[r.request_id,r])):null;
 for(const r of raw.filter(r=>byId.has(r.request_id))){
  assert(!seen.has(r.request_id));seen.add(r.request_id);
  const planned=teacherRecord(byId.get(r.request_id),plan.ctx);
  if(packets){assert(packets.has(r.request_id));equal(packets.get(r.request_id),planned,"packet drift "+r.request_id);packetSeen.add(r.request_id);}
  else{assert.equal(b.batch_id,"positive-0001");const expected=firstMap.get(r.request_id);assert(expected);assert.equal(planned.intent_description,expected.intent,"initial intent "+r.request_id);equal(byId.get(r.request_id).tool_calls[0].arguments,expected.args,"initial arguments "+r.request_id);firstSeen.push(r.request_id);}
 }
}
assert.equal(seen.size,828);assert.equal(packetSeen.size,812);assert.equal(firstSeen.length,16);
equal(firstSeen.sort(),report.rows.filter(r=>r.disposition==="retain_pending_packet_replay").map(r=>r.request_id).sort(),"initial replay scope");
const stats=Object.fromEntries(["retain_provisional","retain_pending_packet_replay","rewrite_recommended"].map(k=>[k,report.rows.filter(r=>r.disposition===k).length]));
for(const [k,v] of Object.entries(stats))assert.equal(report.summary[k],v);
const rewrites=report.rows.filter(r=>r.disposition==="rewrite_recommended");
assert(rewrites.every(r=>typeof r.suggested_utterance==="string"&&r.suggested_utterance.trim()&&r.reason_code));
console.log(JSON.stringify({status:"packet_provenance_pass_only",english_positive:seen.size,stored_packets:packetSeen.size,initial_planner_replay:firstSeen.length,by_disposition:stats,independent_semantic_validation:"not_run",final_accepted:0},null,2));
