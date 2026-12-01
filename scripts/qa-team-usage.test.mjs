import test from 'node:test';
import assert from 'node:assert/strict';
import { compareTeamPairs } from './qa-team-usage.mjs';
const model = (name, overrides = {}) => ({model:name, uncachedInput:100, cacheRead:200, cacheWrite:50, output:25, calls:2, ...overrides});
const pairs = () => [1,2,3].map(id => ({id:String(id), leadModel:'sonnet-test', sameConditions:true, completeUsage:true,
  baseline:{qaPassed:true, elapsedMs:1000, models:[model('sonnet-test')]},
  pilot:{qaPassed:true, elapsedMs:800, models:[model('sonnet-test',{uncachedInput:20,cacheRead:40,cacheWrite:10,output:10,calls:1}),model('haiku-test',{uncachedInput:10,cacheRead:0,cacheWrite:0,output:10,calls:1})]}}));
test('counts lead and workers with separate cache buckets and wall time',()=>{
  const r=compareTeamPairs(pairs());assert.equal(r.baseline.totalTokens,1125);assert.equal(r.pilot.totalTokens,300);assert.equal(r.reductionPct.totalTokens,73.33);assert.equal(r.pilot.elapsedMs,2400);assert.equal(r.pilot.models.find(m=>m.model==='haiku-test').totalTokens,60);assert.equal(r.eligible,true);
});
test('failed QA in either arm disqualifies savings',()=>{for(const key of ['baseline','pilot']){const p=pairs();p[0][key].qaPassed=false;assert.equal(compareTeamPairs(p).eligible,false);}});
test('rejects incomplete telemetry and duplicate model entries',()=>{for(const mutate of [p=>delete p[0].pilot.models[0].cacheWrite,p=>p[0].pilot.models.push(model('haiku-test')),p=>p[0].completeUsage=false,p=>p[0].pilot.models[1].calls=0]){const p=pairs();mutate(p);assert.throws(()=>compareTeamPairs(p));}});
test('requires matched tasks, same lead model, and single-model baseline',()=>{for(const mutate of [p=>p.pop(),p=>p[1].id=p[0].id,p=>p[0].sameConditions=false,p=>p[0].baseline.models.push(model('opus-test')),p=>p[0].pilot.models.shift(),p=>p[0].leadModel='other']){const p=pairs();mutate(p);assert.throws(()=>compareTeamPairs(p));}});
test('rejects negative fractional and unsafe aggregate counters',()=>{for(const n of [-1,0.2,Number.MAX_SAFE_INTEGER]){const p=pairs();p[0].pilot.models[0].output=n;assert.throws(()=>compareTeamPairs(p));}});
test('reports null reduction where baseline bucket is zero',()=>{const p=pairs();p.forEach(x=>x.baseline.models[0].cacheWrite=0);assert.equal(compareTeamPairs(p).reductionPct.cacheWrite,null);});
