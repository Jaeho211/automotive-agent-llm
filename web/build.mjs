import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";
export function makeData(read, validated) {
  const split=read("benchmarks/phase1.3/tool-split.json"), policy=read("benchmarks/phase1.3/policy.json");
  const pilot=read("benchmarks/phase1.3/pilot-summary.json");
  const review=read("selection/phase1.1/property-review.json");
  const ops=read("selection/phase1.1/operations.json");
  const aa=read("tools/phase1.2/registry.json"), ad=read("tools/autonomous-driving/registry.json"), mission=read("tools/driving-mission/registry.json");
  const lock=read("sources/catalog-lock.json");
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const count=(rows,key)=>rows.reduce((out,row)=>(out[row[key]]=(out[row[key]]||0)+1,out),Object.create(null));
  const byName=new Map([...aa.operations,...ad.definitions,...mission.definitions].map(r=>[r.name,r]));
  assert(byName.size===split.rows.length && new Set(split.rows.map(r=>r.name)).size===split.rows.length,"registry/split mismatch");
  const profileMap=Object.fromEntries(policy.profiles.map(p=>[p.id,read(p.path)]));
  const known=new Set(split.rows.map(r=>r.name));
  for(const [id,list] of Object.entries(profileMap)){
    const names=list.map(t=>t.function.name);
    assert(new Set(names).size===names.length&&names.every(n=>known.has(n)),"bad profile "+id);
  }
  const rows=split.rows.map(r=>{
    const def=byName.get(r.name);
    assert(def,"missing tool "+r.name);
    const schemas=Object.fromEntries(Object.entries(profileMap).flatMap(([id,list])=>{const schema=list.find(t=>t.function.name===r.name);return schema?[[id,schema]]:[]}));
    assert(Object.keys(schemas).sort().join("|")===[...r.available_profiles].sort().join("|"),"availability mismatch "+r.name);
    return {name:r.name,symbol:r.symbol,domain:r.domain,kind:r.kind,source:r.source,group:r.group,partition:r.partition,description:def.description,operation:def.operation??null,schemas};
  });
  const trackRows={expanded:rows,source_only:rows.filter(r=>r.kind==="source_backed")};
  const tracks=Object.fromEntries(Object.entries(trackRows).map(([id,list])=>{
    const partitions=count(list,"partition");
    assert(list.length===split.summary.tracks[id].total,"track total mismatch");
    for(const [k,v] of Object.entries(split.summary.tracks[id].partitions))assert(partitions[k]===v,"partition mismatch");
    const p=pilot.tracks[id];
    assert(p.positive+p.negative===p.cases && Object.values(p.by_language).reduce((a,b)=>a+b,0)===p.cases && Object.values(p.by_split).reduce((a,b)=>a+b,0)===p.cases && Object.values(p.by_category).reduce((a,b)=>a+b,0)===p.cases,"pilot summary inconsistent");
    // Strict allowlist: aggregate counts only, never pilot examples or labels.
    return [id,{total:list.length,partitions,domains:count(list,"domain"),profiles:Object.fromEntries(Object.keys(profileMap).map(p=>[p,list.filter(r=>Object.hasOwn(r.schemas,p)).length])),pilot:{cases:p.cases,positive:p.positive,negative:p.negative,by_split:p.by_split,by_language:p.by_language,by_category:p.by_category}}];
  }));
  assert(review.records.length===review.summary.property_inventory,"review inventory mismatch");
  assert(ops.operations.length===review.summary.selected_operations,"operation mismatch");
  const operationBySymbol=new Map();
  for(const op of ops.operations){if(!operationBySymbol.has(op.symbol))operationBySymbol.set(op.symbol,[]);operationBySymbol.get(op.symbol).push({id:op.id,operation:op.operation,domain:op.domain,area_type:op.area_type,data_type:op.data_type,reason:op.reason});}
  const api=review.records.map(r=>({id:r.id,symbol:r.symbol,decision:r.decision,reason_code:r.reason_code,operations:operationBySymbol.get(r.symbol)||[]}));
  const dispositions=count(api,"decision");
  for(const [k,v] of Object.entries(review.summary.property_disposition))assert(dispositions[k]===v,"disposition mismatch");
  const spec=read("training/phase1.5/policy.json");
  assert(spec.track==="expanded"&&spec.language_weights.en===1&&!Object.hasOwn(spec.language_weights,"ko"),"English training policy");
  const tiers=spec.tiers.map(t=>{const positive=tracks.expanded.partitions.seen*spec.positive_styles.length*t.slots_per_tool_language_style;const total=Math.round(positive/(1-spec.no_call_fraction));return {id:t.id,positive,no_call:total-positive,total,per_language:total};});
  const progress=read("training/phase1.5/generation-progress.json"),active=validated?.active,plans=validated?.active_plan;
  assert(validated?.status==="structural_pass_only"&&validated.rows===progress.raw_total_slots&&validated.positive===progress.raw_positive_slots&&validated.negative===progress.raw_negative_slots&&validated.final_accepted===0&&active?.language==="en"&&active.rows===validated.by_language.en&&active.deferred_ko===validated.by_language.ko,"current validation mismatch");
  const planner=Object.fromEntries(tiers.map(t=>{const a=plans[t.id];assert(a.positive.positive===t.positive&&a.negative.negative===t.no_call,"English plan mismatch");return [t.id,{positive:a.positive.positive,unique_label_families:a.positive.unique_label_families,by_style:a.positive.by_style}];}));
  const generation={raw_positive_slots:active.positive,raw_negative_slots:active.negative,positive_tool_coverage:active.positive_tool_coverage,latest_batch_provisional_pass:progress.latest_batch_provisional_pass,latest_batch_review_needed:progress.latest_batch_review_needed,stress_slots:progress.stress_slots,stress_provisional_pass:progress.stress_provisional_pass,stress_review_needed:progress.stress_review_needed,final_accepted:0,deferred_ko:active.deferred_ko,archived_total:validated.rows};
  const negativePlan={pilot:{count:plans.pilot.negative.negative,by_category:plans.pilot.negative.by_category,by_language:plans.pilot.negative.by_language},main:{count:plans.main.negative.negative,by_category:plans.main.negative.by_category,by_language:plans.main.negative.by_language},structural_pass:active.rows};
  // Publish aggregate counts only, not review ledgers, utterances, IDs or labels.
  const qualityDir="training/phase1.5/quality/";
  const posReviews=[1,2,3,4].flatMap(v=>read(qualityDir+"english-positive-review-partial-v"+v+".json").rows);
  const negReviews=read(qualityDir+"english-negative-review-v1.json").rows;
  const combined=validated.combined_revision_candidate;
  assert(combined?.status==="structural_pass_only"&&combined.final_accepted===0&&combined.semantic_review==="independent_required"&&combined.holdout_leakage==="not_run","combined revision validation missing");
  const qualityCounts=(list,expected,changed)=>{
    assert(list.length===expected&&new Set(list.map(r=>r.request_id)).size===expected&&list.every(r=>r.final_accepted===false),"review scope mismatch");
    const c=count(list,"disposition");
    assert(c.retain_provisional+c.rewrite_recommended===expected&&c.rewrite_recommended===changed,"review disposition mismatch");
    return {reviewed:expected,unchanged:c.retain_provisional,revised:c.rewrite_recommended};
  };
  const positive=qualityCounts(posReviews,active.positive,combined.rewritten_positive),negative=qualityCounts(negReviews,active.negative,combined.rewritten_negative);
  assert(positive.revised+negative.revised===combined.rewritten_total&&combined.archive_rows_checked===validated.rows,"revision total mismatch");
  const quality={positive,negative,reviewed:positive.reviewed+negative.reviewed,unchanged:positive.unchanged+negative.unchanged,revised:combined.rewritten_total,final_accepted:combined.final_accepted,positive_reasons:count(posReviews.filter(r=>r.disposition==="rewrite_recommended"),"reason_code"),negative_reasons:count(negReviews.filter(r=>r.disposition==="rewrite_recommended"),"reason_code"),status:"provisional_candidate",independent_review:"not_run",holdout_leakage:"not_run"};
  const trainingSpec={quality,language:"en",positive_styles:spec.positive_styles,tiers,planner,pilot_teacher_batches:Math.ceil(tiers[0].positive/spec.teacher.batch_size_suggested),generation,negativePlan};
  const result={version:1,tools:rows,groups:new Set(rows.map(r=>r.group)).size,profiles:Object.keys(profileMap),tracks,api,apiSummary:{inventory:api.length,dispositions,operations:ops.operations.length,operationCounts:count(ops.operations,"operation"),domains:count(ops.operations,"domain")},catalog:{repository:lock.repository,tag:lock.tag,commit:lock.commit},pilot:{families:pilot.semantic_families,coverage:pilot.positive_tool_coverage},training:{status:"structural_candidate_only",samples:[],specification:trainingSpec},evaluation:{status:"not_measured"}};
  assert(result.groups===split.summary.groups,"group mismatch");
  return result;
}
const web=dirname(fileURLToPath(import.meta.url)),root=resolve(web,"..");
export function build(){
  const read=p=>JSON.parse(readFileSync(resolve(root,p),"utf8"));
  const verification=execFileSync(process.execPath,["scripts/validate_phase1_training.mjs","verify-raw","pilot"],{cwd:root,encoding:"utf8"});
  // The frozen request check may print a status line before the JSON summary.
  const lines=verification.trim().split(/\r?\n/);
  const summaryStart=lines.findIndex(line=>line==="{");
  if(summaryStart<0)throw Error("missing current structural validation summary");
  const validated=JSON.parse(lines.slice(summaryStart).join("\n"));
  const data=makeData(read,validated);
  data.revision=execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8"}).trim();
  // Embed JSON safely inside an inert script element; no remote assets or fetch.
  const safe=JSON.stringify(data).replace(/</g,"\\u003c").replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029");
  const html=readFileSync(resolve(web,"index.template.html"),"utf8")
    .replace("/*__CSS__*/",()=>readFileSync(resolve(web,"style.css"),"utf8"))
    .replace("/*__DATA__*/",()=>safe)
    .replace("/*__APP__*/",()=>readFileSync(resolve(web,"app.js"),"utf8"));
  mkdirSync(resolve(web,"dist"),{recursive:true});
  writeFileSync(resolve(web,"dist/index.html"),html);
  console.log("Built web/dist/index.html; "+data.tools.length+" tools; "+data.api.length+" API records; aggregate-only pilot; no SFT samples.");
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))build();
