import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';

assert.deepEqual(readdirSync('web/dist'), ['index.html']);
const html=readFileSync('web/dist/index.html','utf8');
const match=html.match(/<script type="application\/json" id="research-data">([\s\S]*?)<\/script>/);
assert.ok(match,'embedded dataset missing');
const data=JSON.parse(match[1]);
assert.ok(data.tools.length && data.api.length);
assert.deepEqual(Object.keys(data.pilot).sort(),['coverage','families']);
for(const track of Object.values(data.tracks)){
  assert.deepEqual(Object.keys(track.pilot).sort(),['by_category','by_language','by_split','cases','negative','positive']);
  for(const name of ['by_category','by_language','by_split']){
    assert.ok(Object.values(track.pilot[name]).every(Number.isInteger));
  }
}
assert.deepEqual(data.training.samples,[]);
assert.equal(data.training.status,'structural_candidate_only');
assert.equal(data.evaluation.status,'not_measured');
const s=data.training.specification,q=s.quality;
assert.deepEqual(Object.keys(q).sort(),['final_accepted','holdout_leakage','independent_review','negative','negative_reasons','positive','positive_reasons','reviewed','revised','status','unchanged'].sort());
for(const [key,expected] of [['positive',s.generation.raw_positive_slots],['negative',s.generation.raw_negative_slots]]){
  const a=q[key],reasons=q[key+'_reasons'];
  assert.deepEqual(Object.keys(a).sort(),['reviewed','revised','unchanged']);
  assert.ok(Object.values(a).every(n=>Number.isInteger(n)&&n>=0));
  assert.equal(a.reviewed,expected);
  assert.equal(a.unchanged+a.revised,a.reviewed);
  assert.ok(Object.values(reasons).every(n=>Number.isInteger(n)&&n>0));
  assert.equal(Object.values(reasons).reduce((x,y)=>x+y,0),a.revised);
}
for(const k of ['reviewed','revised','unchanged'])assert.equal(q[k],q.positive[k]+q.negative[k]);
assert.equal(q.reviewed,1035);
assert.equal(q.revised,42);
assert.equal(q.final_accepted,0);
assert.equal(q.status,'provisional_candidate');
assert.equal(q.independent_review,'not_run');
assert.equal(q.holdout_leakage,'not_run');
assert.ok(!/"(?:request_id|original_utterance|utterance|expected_tool_calls|tool_calls)"\s*:/.test(match[1]),'row-level data in public payload');
assert.ok(!/(?:train-20261201-\d{6}|neg-20261201-en-\d{5})/.test(match[1]),'training IDs in public payload');
assert.ok(!html.includes('/*__DATA__*/'));
console.log('Public artifact checks passed: provisional candidate aggregates only, no accepted samples or measured scores.');
