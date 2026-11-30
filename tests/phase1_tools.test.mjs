import assert from "node:assert/strict";
import {test} from "node:test";
import {run,validateCall,resolveCall} from "../scripts/build_phase1_tools.mjs";
function exercise(built,validateCall,resolveCall){
 let positive=0,negative=0,checks=0;
 const assert=(ok,m)=>{if(!ok)throw Error(m);checks++};
 const sample=s=>s.enum?s.enum[0]:s.type==="boolean"?false:s.minimum??0;
 for(const [id,o] of Object.entries(built.outputs)){
  for(const t of o.tools){
   const name=t.function.name,params=t.function.parameters;
   const args=Object.fromEntries(Object.entries(params.properties).map(([k,s])=>[k,sample(s)]));
   assert(validateCall(o.tools,name,args),"valid example rejected "+id+"/"+name);
   const b=o.bindings[name],r=resolveCall(o,name,args,validateCall);
   assert(r.property_id===b.numeric_property_id&&r.area_id===b.area_ids[args.area??"GLOBAL"]&&r.operation===b.operation&&r.execution==="simulation_only","bad binding "+name);
   if(b.operation==="write")assert(r.value===(b.enum_value_map?b.enum_value_map[args.value]:args.value),"bad value binding "+name);
   positive++;
   const rejects=x=>{assert(!validateCall(o.tools,name,x),"invalid accepted "+name);negative++};
   rejects({...args,unexpected:true});
   for(const k of params.required){const x={...args};delete x[k];rejects(x);}
   for(const [k,s] of Object.entries(params.properties)){
    rejects({...args,[k]:null});
    if(s.enum)rejects({...args,[k]:s.type==="string"?"__invalid__":-999});
    if(s.minimum!==undefined)rejects({...args,[k]:s.minimum-1});
    if(s.maximum!==undefined)rejects({...args,[k]:s.maximum+1});
    if(s.multipleOf!==undefined)rejects({...args,[k]:s.minimum+s.multipleOf/2});
    if(s.type==="boolean")rejects({...args,[k]:"true"});
    if(s.type==="number"||s.type==="integer")rejects({...args,[k]:String(sample(s))});
   }
  }
  for(const u of o.profile.unavailable){assert(!validateCall(o.tools,u.name,{}),"unavailable accepted "+u.name);negative++;}
 }
 const a=built.outputs.synthetic_phev_v1,b=built.outputs.synthetic_ice_restricted_v1;
 const accept=(o,n,x)=>assert(validateCall(o.tools,n,x),"expected accept "+n);
 const reject=(o,n,x)=>{assert(!validateCall(o.tools,n,x),"expected reject "+n);negative++};
 accept(a,"set_hvac_temperature_set",{area:"ROW_1_LEFT",value:22.5});
 reject(b,"set_hvac_temperature_set",{area:"ROW_1_LEFT",value:22.5});
 reject(b,"set_hvac_fan_speed",{area:"ROW_1_LEFT",value:7});
 reject(b,"set_door_lock",{area:"ROW_1_LEFT",value:true});
 accept(b,"get_door_lock",{area:"ROW_1_LEFT"});
 reject(b,"get_ev_battery_level",{});
 reject(a,"set_hvac_dual_on",{area:"ROW_1_LEFT",value:true});
 const dual=resolveCall(a,"set_hvac_dual_on",{area:"ROW_1_LEFT|ROW_1_RIGHT",value:true},validateCall);
 assert(dual.area_id===5,"bad coupled seat mask");
 const fan=resolveCall(a,"set_hvac_fan_direction",{area:"ROW_1_LEFT",value:"FACE_AND_FLOOR"},validateCall);
 assert(fan.value===3,"bad raw fan enum");
 const units=resolveCall(a,"set_hvac_temperature_display_units",{value:"FAHRENHEIT"},validateCall);
 assert(units.value===49,"bad unit binding");
 reject(a,"get_ev_battery_level",{area:"GLOBAL"});
 reject(a,"get_hvac_temperature_set",{area:"ROW_1_LEFT",value:22});
 reject(a,"set_ev_charge_percent_limit",{value:75});
 reject(a,"set_hvac_temperature_set",{area:"ROW_2_LEFT",value:22});
 return {positive_examples:positive,negative_examples:negative,assertions:checks,regression_cases:"all passed"};
}
test("all generated schemas, bindings, boundaries and unavailable calls",()=>{
 const built=run(undefined,null,true);
 const report=exercise(built,validateCall,resolveCall);
 assert.equal(report.positive_examples,150);
 console.log(JSON.stringify(report));
});
