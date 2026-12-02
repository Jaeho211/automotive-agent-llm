"use strict";
const data=JSON.parse(document.getElementById("research-data").textContent);
const $=id=>document.getElementById(id), root=$("content");
const menus=[["overview","연구 요약"],["api","API 선정"],["tools","Tool 목록"],["pipeline","데이터 구축"],["dataset","Dataset 탐색"],["analytics","데이터 통계"],["evaluation","모델 평가"],["handover","H200 이관"]];
const state={page:"overview",track:"expanded",samples:[],file:null,selectedTool:null};
const toolsByName=new Map(data.tools.map(t=>[t.name,t]));
const fmt=v=>v===null||v===undefined?"—":typeof v==="number"?v.toLocaleString():String(v);
function el(tag,cls,text){const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=String(text);return x}
function add(parent,...children){children.forEach(x=>parent.append(x));return parent}
function title(eyebrow,name,desc){add(root,el("div","eyebrow",eyebrow),el("h1","",name),el("p","intro",desc))}
function panel(name){return add(el("section","panel"),el("h2","",name))}
function card(name,value,sub){return add(el("div","card"),el("small","",name),el("span","metric",fmt(value)),el("small","",sub))}
function notice(text,warning=false){return el("p","notice"+(warning?" warning":""),text)}
function badge(text,cls=""){return el("span","tag "+cls,text)}
function pre(obj){return el("pre","",JSON.stringify(obj,null,2))}
function btn(label,fn,cls=""){const b=el("button",cls,label);b.type="button";b.addEventListener("click",fn);return b}
function field(label,values,onchange,initial){const l=el("label","field");l.append(el("span","",label));const s=el("select");for(const item of values){const [v,t]=Array.isArray(item)?item:[item,item];const o=el("option","",t);o.value=v;s.append(o)}s.value=initial??values[0]?.[0]??values[0];s.addEventListener("change",()=>onchange(s.value));l.append(s);return [l,s]}
function search(label,fn){const l=el("label","field search");const input=el("input");input.type="search";input.placeholder=label;input.addEventListener("input",()=>fn(input.value.toLowerCase()));l.append(el("span","",label),input);return l}
function table(headers,rows){const wrap=el("div","table-wrap"),t=el("table"),h=el("thead"),hr=el("tr"),body=el("tbody");headers.forEach(v=>hr.append(el("th","",v)));h.append(hr);for(const row of rows){const tr=el("tr");row.forEach(v=>{const td=el("td");td.append(v instanceof Node?v:document.createTextNode(fmt(v)));tr.append(td)});body.append(tr)}if(!rows.length){const tr=el("tr"),td=el("td","empty","조건에 맞는 데이터 없음");td.colSpan=headers.length;tr.append(td);body.append(tr)}t.append(h,body);wrap.append(t);return wrap}
function bars(values){const wrap=el("div"),max=Math.max(1,...Object.values(values));for(const [k,v] of Object.entries(values).sort((a,b)=>b[1]-a[1])){const fill=el("div","bar");fill.style.width=(v/max*100)+"%";const bg=add(el("div","bar-bg"),fill);wrap.append(add(el("div","bar-row"),el("span","bar-label",k),bg,el("span","num",fmt(v))))}return wrap}
function stack(values){const total=Object.values(values).reduce((a,b)=>a+b,0),b=el("div","stack"),legend=el("div","legend");const colors=["var(--seen)","var(--dev)","var(--test)"];Object.entries(values).forEach(([k,v],i)=>{const color=colors[i%3],s=el("span"),iEl=el("i");s.style.background=color;s.style.width=(total?v/total*100:0)+"%";s.title=k+": "+v;b.append(s);iEl.style.background=color;legend.append(add(el("span"),iEl,document.createTextNode(k+" "+fmt(v))))});return add(el("div"),b,legend)}
function trackSelector(){return field("Research track",[["expanded","Expanded · source + derived"],["source_only","Source-only"]],v=>{state.track=v;render()},state.track)[0]}
function count(rows,fn){const m=Object.create(null);for(const row of rows){const k=fn(row);m[k]=(m[k]||0)+1}return m}
function repoLink(label,path){const a=el("a","doc-link",label);a.href="https://github.com/Jaeho211/automotive-agent-llm/blob/main/"+path;a.target="_blank";a.rel="noopener noreferrer";return a}
function qualityPanel(){
  const q=data.training.specification.quality,p=panel("데이터 품질 · 잠정 검토 완료");
  p.append(add(el("div","cards"),card("의미 검토 기록",q.reviewed,"동일 Assistant · 독립 승인 아님"),card("발화 수정",q.revised,"원본 / Gold Label 보존"),card("최종 승인",q.final_accepted,"독립 Reviewer 및 Holdout 미검증")));
  p.append(table(["구분","검토","유지","수정"],[["Positive",q.positive.reviewed,q.positive.unchanged,q.positive.revised],["No-call",q.negative.reviewed,q.negative.unchanged,q.negative.revised],["합계",q.reviewed,q.unchanged,q.revised]]));
  p.append(stack({"원문 유지":q.unchanged,"발화 수정":q.revised}),el("p","muted","통합 Overlay 구조 검증 완료. 의미 검토는 잠정이며 실제 SFT 승인을 의미하지 않습니다."));
  return p;
}
function overview(){
  const t=data.tracks.expanded, s=data.apiSummary, spec=data.training.specification, g=spec.generation;
  const pilot=spec.tiers.find(x=>x.id==="pilot"), raw=g.raw_positive_slots+g.raw_negative_slots;
  const pct=(100*raw/pilot.total).toFixed(1);
  const adCount=t.domains.autonomous_driving, missionCount=t.domains.driving_mission;
  title("RESEARCH OVERVIEW · AUTONOMOUS VEHICLE","차량용 On-device Voice Agent","자율주행 차량에서 탑승자의 자연어 요청을 정확한 Tool Call로 변환하는 경량 LLM 연구");

  const goal=panel("01. 연구 목표");
  goal.append(el("p","","Qwen3.5-0.8B 기반 Non-thinking 모델로 차량 기능과 자율주행 요청을 이해하고, 학습하지 않은 Tool에도 일반화할 수 있는지 검증합니다."));
  goal.append(add(el("div","steps"),
    add(el("div","step"),el("div","step-no","1"),add(el("div"),el("h3","","현재 연구: Single-turn Tool Calling"),el("p","muted","사용자 발화 + 사용 가능한 Tool Schema → 정확한 Tool 및 Argument 또는 No-call."))),
    add(el("div","step"),el("div","step-no","2"),add(el("div"),el("h3","","최종 지향점: 차량용 음성 Agent"),el("p","muted","Context-aware · Multi-turn · Multi-step으로 확장하고 INT4 및 On-device 성능을 검증.")))));
  goal.append(el("small","","LLM은 고수준 요청만 생성합니다. 실제 차량 제어와 안전 판단은 별도 시스템의 책임이며 현재 연구는 시뮬레이션 전용입니다."));
  root.append(goal);

  const current=panel("02. 현재 연구 진행 현황");
  current.append(el("h3","","Phase 1.6–1.7 · H200 이관 준비 완료"));
  current.append(add(el("div","cards"),card("English pilot 발화",fmt(raw)+" / "+fmt(pilot.total),pct+"% 생성"),card("Seen Tool 커버리지",g.positive_tool_coverage.covered+" / "+g.positive_tool_coverage.total,"Positive 발화 기준"),card("최종 승인 SFT",g.final_accepted,"독립 검수 전")));
  const meter=el("progress");meter.max=pilot.total;meter.value=raw;meter.setAttribute("aria-label","Raw pilot utterance generation progress");meter.style.width="100%";meter.style.accentColor="var(--accent)";current.append(meter,el("p","muted","English Positive "+fmt(g.raw_positive_slots)+"개 · No-call "+fmt(g.raw_negative_slots)+"개 · 한국어 "+fmt(g.deferred_ko)+"개 별도 보존. 구조 검증과 최종 의미 검수는 별개이며 독립 검수·평가 데이터 누출 검사는 아직 완료되지 않았습니다."));
  current.append(table(["단계","상태"],[
    ["1.1 · API 선정","산출물 확보"],
    ["1.2 · Tool Schema 및 Profile","산출물 확보"],
    ["1.3 · 평가 Benchmark",fmt(t.pilot.by_language.en)+"개 English evaluation cases · Seen "+t.partitions.seen+" / Dev-unseen "+t.partitions.dev_unseen+" / Test-unseen "+t.partitions.test_unseen],
    ["1.4 · Base model 평가","Runner 구현 · 실제 측정 전"],
    ["1.5 · SFT Dataset","1,035개 후보 · 42개 수정 · 구조 검증 완료"],
    ["1.6 · Training platform","TRL / Trackio / Resume / Sweep 구현 · GPU 미검증"],
    ["1.7 · Checkpoint / IFEval","평가 코드 구현 · 실제 측정 전"],
    ["1.8 · On-device","예정 · H200 Pilot 결과 검토 후"]
  ]));
  current.append(el("p","muted","다음: H200 환경 설정 → 실제 Tokenizer 전수 검사 → Baseline / CUDA Smoke → 독립 승인 → Pilot SFT 및 평가."));
  current.append(add(el("div","toolbar"),btn("데이터 구축 상세 →",()=>navigate("pipeline")),btn("H200 이관 가이드 →",()=>navigate("handover")),btn("평가 계획 보기 →",()=>navigate("evaluation"))));
  root.append(current,qualityPanel());

  const selection=panel("03. 실험 대상 Tool");
  selection.append(el("p","",fmt(t.total)+"개 Tool: AAOS 기반 "+fmt(s.operations)+"개 차량 기능(Read "+fmt(s.operationCounts.read)+" / Write "+fmt(s.operationCounts.write)+"), 자율주행 "+adCount+"개, 주행 미션 "+missionCount+"개."));
  selection.append(el("p","muted","AAOS·Apollo·Autoware의 API 근거를 검토하여 Operation 단위로 선정했습니다. Source-backed "+fmt(data.tracks.source_only.total)+"개와 연구용 Derived "+fmt(t.total-data.tracks.source_only.total)+"개를 구분합니다."));
  selection.append(add(el("div","toolbar"),btn("API 선정 상세 →",()=>navigate("api")),btn("Tool 목록 →",()=>navigate("tools"))));
  root.append(selection);
}
function api(){title("SOURCE / API CATALOG","API Catalog","AAOS 원본 카탈로그의 Phase 1.1 선별 결과와 Tool 연결을 탐색합니다. AD 확장 출처는 Tool Registry에서 확인합니다.");
const s=data.apiSummary;root.append(add(el("div","cards"),card("Properties",s.inventory,"원본 리뷰 범위"),card("선정 Property",s.dispositions.selected,"차량 속성 종류"),card("Tool Operation",s.operations,"Read "+s.operationCounts.read+" + Write "+s.operationCounts.write)));root.append(el("p","muted",fmt(s.operationCounts.read-s.operationCounts.write)+"개 조회 전용 Property × 1 + "+fmt(s.operationCounts.write)+"개 조회·제어 겸용 Property × 2 = "+fmt(s.operations)+"개 Tool. 이번 연구의 선정 operation 기준입니다."));
const a=panel("Selection disposition");a.append(bars(s.dispositions));const b=panel("Selected operations by domain");b.append(bars(s.domains));root.append(add(el("div","grid"),a,b));
const p=panel("Property explorer"),toolbar=el("div","toolbar"),list=el("div"),detail=el("div"),status=el("p","status");let q="",decision="all";
function draw(){const rows=data.api.filter(r=>(decision==="all"||r.decision===decision)&&[r.symbol,r.id,r.reason_code].join(" ").toLowerCase().includes(q));status.textContent=rows.length+" / "+data.api.length+" properties";list.replaceChildren(table(["Property","Disposition","Reason","Operations"],rows.map(r=>[btn(r.symbol,()=>{detail.replaceChildren(el("h3","detail-title",r.symbol),pre(r));detail.scrollIntoView({block:"nearest"})},"table-link"),badge(r.decision),r.reason_code,r.operations.length])));}
toolbar.append(search("Property / ID / reason",v=>{q=v;draw()}),field("Disposition",[["all","All"],...Object.keys(s.dispositions)],v=>{decision=v;draw()},"all")[0]);p.append(toolbar,status,list,detail);root.append(p);draw();const src=panel("Pinned source");src.append(el("p","",data.catalog.repository+" · "+data.catalog.tag),pre(data.catalog));root.append(src)}
function toolView(){title("SCHEMA / CAPABILITY","Tool Registry","Tool별 API 근거, semantic family, Seen/Unseen 분할, 차량별 실제 schema를 확인합니다.");
const p=panel("Tool explorer"),toolbar=el("div","toolbar"),list=el("div"),detail=el("div"),status=el("p","status");
let q="",partition="all",domain="all",profile="all";const domains=[...new Set(data.tools.map(t=>t.domain))].sort();
function show(t){state.selectedTool=t.name;const profileIds=Object.keys(t.schemas),initial=profile!=="all"&&profileIds.includes(profile)?profile:profileIds[0];detail.replaceChildren(el("h3","detail-title",t.name),el("p","",t.description||""),el("p","muted",t.domain+" · "+t.group+" · "+t.partition),el("p","",t.source?"Source: "+t.source:"Derived simulation request · upstream API 없음"));const code=el("div");const [f]=field("Capability profile schema",profileIds,v=>code.replaceChildren(pre(t.schemas[v])),initial);detail.append(f,code);if(initial)code.append(pre(t.schemas[initial]));else code.append(notice("No available profile schema"));detail.scrollIntoView({block:"nearest"})}
function draw(){const rows=data.tools.filter(t=>(state.track==="expanded"||t.kind==="source_backed")&&(partition==="all"||t.partition===partition)&&(domain==="all"||t.domain===domain)&&(profile==="all"||Object.hasOwn(t.schemas,profile))&&[t.name,t.symbol,t.description,t.source,t.group].join(" ").toLowerCase().includes(q));status.textContent=rows.length+" tools · profile availability is not split-filtered";list.replaceChildren(table(["Tool","Domain","Split","Profiles"],rows.map(t=>[btn(t.name,()=>show(t),"table-link"),t.domain,badge(t.partition,t.partition),Object.keys(t.schemas).length])));detail.replaceChildren();if(state.selectedTool&&rows.some(t=>t.name===state.selectedTool))show(toolsByName.get(state.selectedTool))}
toolbar.append(trackSelector(),search("Tool / API / group",v=>{q=v;state.selectedTool=null;draw()}),field("Domain",[["all","All"],...domains],v=>{domain=v;state.selectedTool=null;draw()},"all")[0],field("Partition",[["all","All"],"seen","dev_unseen","test_unseen"],v=>{partition=v;state.selectedTool=null;draw()},"all")[0],field("Profile",[["all","All"],...data.profiles],v=>{profile=v;state.selectedTool=null;draw()},"all")[0]);p.append(toolbar,status,list,detail);root.append(p);draw()}
function pipeline(){title("METHOD / LABEL-FIRST","Data Pipeline","영어 Pilot 후보 데이터의 생성, 구조 검증, 수정 Overlay 및 승인 상태를 구분합니다.");
const spec=data.training.specification;
const cfg=panel("Phase 1.5.1 · Dataset specification");
cfg.append(table(["항목","정책"],[["Language","English 100% · Korean extension deferred"],["Positive styles",spec.positive_styles.join(" · ")],["Positive distribution","Uniform per seen tool / language / style"],["Teacher","Direct research assistant · v1.1"],["ASR noise","Separate experiment"],["No-call ratio","20% · proposed"]]));
cfg.append(table(["Tier","Positive","No-call","Total"],spec.tiers.map(t=>[t.id,t.positive,t.no_call,t.total])),el("small","","계획 수량이며 실제 생성된 데이터가 아닙니다. 생성 후 검증 결과와 분리해 표시합니다."));
root.append(cfg);
const pp=panel("Phase 1.5.2 · Positive label planner");
pp.append(table(["English tier","Positive slots","Label families","Styles"],Object.entries(spec.planner).map(([id,v])=>[id,v.positive,v.unique_label_families,Object.entries(v.by_style).map(([k,n])=>k+": "+n).join(" · ")])),el("small","","영어 전용 planner의 CI 검증 결과. 계획된 label 수이며 실제 발화 수가 아닙니다. Pilot teacher packet "+spec.pilot_teacher_batches+"개 기준 · 원본 생성 슬롯 "+spec.generation.raw_positive_slots+"개 · No-call label 계획 구현."));
root.append(pp);
const g=spec.generation,gp=panel("Phase 1.5.3 · Direct generation");
gp.append(table(["Metric","Count"],[["Raw positive slots",g.raw_positive_slots],["Raw no-call slots",g.raw_negative_slots],["Deferred Korean raw rows",g.deferred_ko],["Positive tool coverage",g.positive_tool_coverage.covered+"/"+g.positive_tool_coverage.total],["Latest batch provisional pass",g.latest_batch_provisional_pass],["Latest batch review needed",g.latest_batch_review_needed],["Stress provisional pass",g.stress_provisional_pass],["Stress review needed",g.stress_review_needed],["Final accepted",g.final_accepted]]),el("small","","동일 Assistant의 1차 자체 검수. 독립 검수 및 평가 데이터 누출 검사 미실시. 원본 발화는 배포 데이터에 포함하지 않습니다."));
root.append(gp,qualityPanel());
const neg=spec.negativePlan,np=panel("Phase 1.5.4–1.5.5 · No-call plan and structural validation");
np.append(table(["Category","Pilot","Main"],Object.keys(neg.pilot.by_category).map(c=>[c,neg.pilot.by_category[c],neg.main.by_category[c]])),el("p","muted","구조 검증 통과 "+neg.structural_pass+"개 · No-call 발화 생성 "+g.raw_negative_slots+"개 · 최종 승인 0개"),el("small","","No-call scenarios and raw utterances; independent semantic review and leakage checks remain pending."));
root.append(np);
const p=panel("Label-first generation design · Phase 1.5"),steps=el("div","steps");[
["API evidence","Pinned source catalog → property / operation review (완료)"],
["Tool schema","API와 1:1 중심, profile별 area / enum / range 제약 (완료)"],
["Train scope","Seen tool family만 선택; held-out schema는 distractor에도 노출 금지 (정책 정의)"],
["Intent & arguments","Seen-only label/argument planner 구현 · profile별 schema 검증 (in-session PASS)"],
["Utterance generation","Seen-only label packet → 연구 Assistant 직접 발화 생성 · ID 기반 결합 (완료)"],
["No-call generation","5개 No-call category scenario planner 및 영어 발화 생성 완료"],
["Quality gate","Strict JSONL/ID/schema/profile 검증 구현 · semantic/leakage 독립 검수 예정"],
["SFT serialization","SIP input + canonical tool_calls output; 후보 Exporter 구현 · 실제 Tokenizer 검증 전"]].forEach(([a,b],i)=>steps.append(add(el("div","step"),el("div","step-no",i+1),add(el("div"),el("h3","",a),el("p","muted",b)))));p.append(steps);root.append(p,notice("영어 Pilot 후보 1,035개 생성 및 구조 검증 완료. 독립 의미 검증과 Private Holdout 검사 후 학습 승인 필요."));
const example=panel("Illustrative record · 학습 데이터 아님"),t=toolsByName.get("set_hvac_temperature_set"),profile="synthetic_phev_v1";example.append(el("p","utterance","Set the driver temperature to 23 degrees Celsius."),el("p","muted","설명용 신규 가상 발화 · 실제 Seen Tool Schema 사용"),pre({profile,tool_calls:[{name:t.name,arguments:{area:"ROW_1_LEFT",value:23}}]}),el("h3","","Profile schema"),pre(t.schemas[profile]));root.append(example)}
function parseTraining(text){const rows=[],ids=new Set();for(const [i,line] of text.split(/\r?\n/).entries()){if(!line.trim())continue;let r;try{r=JSON.parse(line)}catch{throw Error("Line "+(i+1)+": JSON parse failed")}const fail=m=>{throw Error("Line "+(i+1)+": "+m)};if(!r||typeof r!=="object"||Array.isArray(r)||Object.keys(r).some(k=>!["id","family_id","utterance","language","profile","tool_calls","style","category","batch_id","status"].includes(k)))fail("invalid preview fields");if(typeof r.id!=="string"||!r.id||ids.has(r.id)||typeof r.utterance!=="string"||!r.utterance.trim()||!["ko","en"].includes(r.language)||!data.profiles.includes(r.profile)||!Array.isArray(r.tool_calls)||r.tool_calls.length>1||(r.family_id!==undefined&&typeof r.family_id!=="string"))fail("invalid sample structure / duplicate ID");for(const c of r.tool_calls){if(!c||Object.keys(c).length!==2||typeof c.name!=="string"||!c.arguments||typeof c.arguments!=="object"||Array.isArray(c.arguments))fail("invalid call structure");const t=toolsByName.get(c.name);if(!t||t.partition!=="seen"||!Object.hasOwn(t.schemas,r.profile))fail("unknown, held-out or unavailable positive tool");}ids.add(r.id);rows.push(r)}if(!rows.length)throw Error("Empty JSONL");return rows}
function dataset(){title("DATA / EXPLORER","Dataset Explorer","로컬에서 내보낸 후보 audit.jsonl을 불러와 발화, label, profile 및 tool schema를 비교합니다.");
root.append(notice("영어 후보 데이터 1,035개가 준비되었습니다. 최종 승인 SFT는 0개입니다. 파일 import는 브라우저 메모리에서만 이루어지며 네트워크 전송, 영구 저장 또는 학습 실행이 없습니다."));
const p=panel("Local training preview"),f=el("input"),status=el("p","status");f.type="file";f.accept=".jsonl,.ndjson,application/x-ndjson";status.textContent=state.file?state.file+" · "+state.samples.length+" rows":"학습 데이터 파일을 아직 선택하지 않았습니다.";
f.addEventListener("change",async()=>{const file=f.files[0];if(!file)return;try{if(file.size>25*1024*1024)throw Error("Preview limit: 25 MiB");const rows=parseTraining(await file.text());state.samples=rows;state.file=file.name;render()}catch(e){status.textContent="Import rejected: "+e.message;status.className="status warning"}});
p.append(f,status,btn("Clear local preview",()=>{state.samples=[];state.file=null;render()}),el("p","muted","형식·중복 ID·Seen positive Tool·profile 가용성만 검사합니다. argument 제약, 후보 schema, teacher provenance, 평가 발화 누출 여부는 별도 검증이 필요합니다."));root.append(p);
if(!state.samples.length){const z=panel("Import format · example only");z.append(pre({id:"example-001",family_id:"example-family",utterance:"Set the driver temperature to 23 degrees Celsius.",language:"en",profile:"synthetic_phev_v1",tool_calls:[{name:"set_hvac_temperature_set",arguments:{area:"ROW_1_LEFT",value:23}}]}),el("small","","후보 Exporter의 audit.jsonl 또는 이 예시의 최소 필드를 불러올 수 있습니다. candidate.jsonl은 모델 입력용이므로 이 탐색기에는 audit.jsonl을 사용합니다."));root.append(z);return}
const x=panel("Imported samples · not validated"),toolbar=el("div","toolbar"),result=el("div"),detail=el("div"),counts=el("p","status");let q="",language="all",type="all",profile="all",domain="all",tool="all",page=0;const pageSize=50;
function show(r){detail.replaceChildren(el("h3","","Selected sample · "+r.id),el("p","utterance",r.utterance),pre(r));for(const c of r.tool_calls)detail.append(el("h3","","Exact profile schema"),pre(toolsByName.get(c.name).schemas[r.profile]));detail.scrollIntoView({block:"nearest"})}
function draw(){const rows=state.samples.filter(r=>(language==="all"||r.language===language)&&(type==="all"||(r.tool_calls.length?"positive":"no_call")===type)&&(profile==="all"||r.profile===profile)&&(domain==="all"||r.tool_calls.some(c=>toolsByName.get(c.name).domain===domain))&&(tool==="all"||r.tool_calls.some(c=>c.name===tool))&&[r.id,r.utterance,...r.tool_calls.map(c=>c.name)].join(" ").toLowerCase().includes(q));const totalPages=Math.max(1,Math.ceil(rows.length/pageSize));page=Math.min(page,totalPages-1);counts.textContent=rows.length+" / "+state.samples.length+" · page "+(page+1)+" / "+totalPages;const prev=btn("Previous",()=>{page--;draw()}),next=btn("Next",()=>{page++;draw()});prev.disabled=page===0;next.disabled=page>=totalPages-1;result.replaceChildren(table(["Utterance","Language","Label","Profile"],rows.slice(page*pageSize,(page+1)*pageSize).map(r=>[btn(r.utterance,()=>show(r),"table-link"),r.language,r.tool_calls[0]?.name??"No-call",r.profile])),add(el("div","toolbar"),prev,next));detail.replaceChildren()}
const seen=data.tools.filter(t=>t.partition==="seen");toolbar.append(search("Utterance / Tool / ID",v=>{q=v;page=0;draw()}),field("Language",[["all","All"],"ko","en"],v=>{language=v;page=0;draw()},"all")[0],field("Type",[["all","All"],"positive","no_call"],v=>{type=v;page=0;draw()},"all")[0],field("Profile",[["all","All"],...data.profiles],v=>{profile=v;page=0;draw()},"all")[0],field("Domain",[["all","All"],...[...new Set(seen.map(t=>t.domain))].sort()],v=>{domain=v;page=0;draw()},"all")[0],field("Tool",[["all","All"],...seen.map(t=>t.name).sort()],v=>{tool=v;page=0;draw()},"all")[0]);x.append(toolbar,counts,result,detail);root.append(x);draw()}
function analytics(){title("DATA / DISTRIBUTION","Dataset Analytics","영어 평가 범위와 기존 이중언어 benchmark의 보존 통계를 구분합니다. 아래 historical distributions는 영어 성능 지표가 아닙니다.");root.append(trackSelector());const t=data.tracks[state.track],p=t.pilot;root.append(add(el("div","cards"),card("English evaluation cases",p.by_language.en,"Active language"),card("Archived bilingual cases",p.cases,"Historical benchmark"),card("Deferred Korean cases",p.by_language.ko,"Extension only")));
const items=[["Historical benchmark language",p.by_language],["Historical benchmark split",p.by_split],["Historical benchmark category",p.by_category],["Tool domain",t.domains]];const grid=el("div","grid");for(const [name,values] of items){const x=panel(name);x.append(bars(values));grid.append(x)}root.append(grid,qualityPanel());
const tr=panel("Training preview analytics");if(!state.file)tr.append(notice("공개 페이지에는 개별 발화가 포함되지 않습니다. Dataset Explorer에서 로컬 audit.jsonl을 불러오면 추가 통계가 나타납니다."));else{const rows=state.samples,pos=rows.filter(r=>r.tool_calls.length),covered=new Set(pos.map(r=>r.tool_calls[0].name)).size;const normalized=new Set(rows.map(r=>r.utterance.normalize("NFC").trim().replace(/\s+/g," ").toLowerCase()));tr.append(add(el("div","cards"),card("Imported rows",rows.length,"Unvalidated"),card("Seen tool coverage",covered+" / "+data.tracks.expanded.partitions.seen,"Positive target coverage"),card("Repeated normalized text",rows.length-normalized.size,"Not semantic duplication")));for(const [name,values] of [["Language",count(rows,r=>r.language)],["Type",count(rows,r=>r.tool_calls.length?"positive":"no_call")],["Profile",count(rows,r=>r.profile)],["Positive domain",count(pos,r=>toolsByName.get(r.tool_calls[0].name).domain)],["Positive target",count(pos,r=>r.tool_calls[0].name)]]){tr.append(el("h3","",name),bars(values))}tr.append(el("p","muted","Token 분포, argument 유효성 및 semantic leakage 분석은 실제 생성기 검증과 연동 후 추가합니다."))}root.append(tr)}
function evaluation(){
 title("MODEL / EVALUATION","모델 평가","차량 Tool Calling Dev로 Checkpoint를 선정하고 IFEval로 범용 능력 저하를 별도 진단합니다. 실제 측정값은 아직 없습니다.");
 const p=panel("Baseline / SFT configuration");
 p.append(table(["항목","Protocol"],[["Model","Qwen3.5-0.8B · pinned revision"],["Precision","BF16 inference / BF16 autocast training"],["Context","16,384 tokens"],["Decoding","Greedy · non-thinking"],["Automotive output budget","256 tokens · 0 or 1 canonical tool call"],["Checkpoint selection","English expanded dev · macro positive exact → no-call recall → exact → format"],["IFEval","541 cases · zero-shot · 2,048 output tokens · diagnostic only"]]));
 const m=panel("Automotive paired comparison · 미측정");
 m.append(table(["Metric","Baseline","SFT","Δ %p"],["Overall exact match","Positive exact match","Macro positive tool exact match","Tool selection accuracy","Argument accuracy (conditional)","Seen positive exact match","Dev-unseen positive exact match","No-call recall","False rejection rate","JSON format validity","Schema validity","Unknown / unavailable call rate"].map(v=>[v,"—","—","—"])));
 const i=panel("IFEval regression · 미측정");
 i.append(table(["Metric","Baseline","SFT","Δ %p"],["Prompt-level strict","Instruction-level strict","Prompt-level loose","Instruction-level loose","Strict mean (project diagnostic)"].map(v=>[v,"—","—","—"])));
 root.append(p,m,i,notice("평가 코드 및 CPU CI 검증 완료 여부와 실제 GPU 성능은 별개입니다. Baseline, Pilot SFT, IFEval 전체 평가 미실행. Private final holdout은 선정에 사용하지 않습니다."));
}
function handover(){
 title("PHASE 1.6–1.7 / HANDOVER","H200 이관","연구용 실행 코드와 승인 조건을 정리합니다. 현재 단계는 GPU 실험 준비이며 학습 성공을 의미하지 않습니다.");
 const p=panel("Training stack");
 p.append(table(["구성","설정"],[["Model","Qwen3.5-0.8B · Non-thinking"],["Training","PyTorch / Transformers / TRL · full text path · frozen vision"],["Precision","FP32 parameter storage · BF16 autocast"],["Initial config","LR 2e-5 · 3 epochs · effective batch 16 · no packing"],["Experiment","Trackio local only · one GPU per run"],["Sweep","1e-5 / 2e-5 / 5e-5 · independent GPU experiments"],["Evaluation","Automotive dev · lm-eval IFEval-541"]]));
 const status=panel("실행 준비 및 검증 상태");
 status.append(table(["항목","코드 / 문서","실제 실행"],[["Candidate exporter / 42 overlays","구현","CPU 구조 검증"],["Tokenizer / Loss mask preflight","구현","실제 Tokenizer 미실행"],["Baseline / TRL smoke","구현","H200 미실행"],["Independent review / private holdout","절차 작성","미실행"],["SFT / Checkpoint evaluator / comparison","구현","H200 미실행"],["Resume / Sweep / Trackio","구현","GPU 연속성·동시 실행 미검증"],["IFEval","구현","GPU 미실행"]]));
 const flow=panel("H200 실행 순서"),steps=el("div","steps");
 [["Environment","SLURM sbatch + Enroot create/start/remove · 오프라인 캐시 · 이미지 고정"],["Prepare","후보 Export → 1,035개 실제 Tokenizer → Baseline → CUDA smoke"],["Approval gate","독립 의미 검증 · Private Holdout audit · Baseline 승인. 미충족 시 중단."],["Pilot","승인 후 SFT → 모든 Checkpoint Dev 비교 → 잠정 순위"],["Regression","Dev 선정 모델의 IFEval-541 진단"],["Additional experiments","첫 Pilot 검토 후 승인된 Sweep / Resume 검증"]].forEach(([a,b],i)=>steps.append(add(el("div","step"),el("div","step-no",i+1),add(el("div"),el("h3","",a),el("p","muted",b)))));
 flow.append(steps);
 const d=panel("실행 문서");
 d.append(add(el("div","doc-links"),repoLink("H200 Handover Guide","docs/h200-handover.md"),repoLink("SLURM / Enroot","docs/h200-slurm-enroot.md"),repoLink("Docker / Enroot Image","docs/h200-training-image.md"),repoLink("Trackio Dashboard / SSH","docs/h200-trackio-dashboard.md"),repoLink("OMP Goal Prompt","docs/h200-omp-goal.md"),repoLink("Training Protocol","training/phase1.6/README.md"),repoLink("Independent Review","training/phase1.5/quality/independent-review.md")));
 d.append(el("h3","","OMP 시작 지시"),el("pre","","Read AGENTS.md, docs/h200-handover.md, and docs/h200-omp-goal.md.\nExecute the defined goal. Do not bypass validation or approval gates."));
 root.append(p,status,flow,d,notice("모든 실험 산출물 및 Private Holdout은 공개 저장소 밖에 보관합니다. 실제 환경의 라이브러리 호환성 검증 후 의존성을 고정합니다."));
}
const pages={overview,api,tools:toolView,pipeline,dataset,analytics,evaluation,handover};
function navigate(page){if(!Object.hasOwn(pages,page))page="overview";state.page=page;state.selectedTool=null;if(location.hash!=="#"+page)location.hash=page;render()}
function render(){root.replaceChildren();$("nav").replaceChildren(...menus.map(([key,label])=>{const b=btn(label,()=>navigate(key));if(key===state.page)b.setAttribute("aria-current","page");return b}));pages[state.page]();$("footer").textContent="Artifact revision: "+(data.revision||"local build")+" · Research dashboard · aggregate pilot only"}
window.addEventListener("hashchange",()=>{const p=location.hash.slice(1);if(p!==state.page){state.page=Object.hasOwn(pages,p)?p:"overview";render()}});
state.page=Object.hasOwn(pages,location.hash.slice(1))?location.hash.slice(1):"overview";render();
