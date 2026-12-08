import test from 'node:test';
import assert from 'node:assert/strict';
import { comparePairs } from './qa-usage.mjs';
const run = (overrides={}) => ({uncachedInput:100,cacheRead:200,cacheWrite:50,output:25,calls:2,elapsedMs:1000,qaPassed:true,...overrides});
const pairs = () => [1,2,3].map(id=>({id:String(id),model:'test-model',sameConditions:true,baseline:run(),pilot:run({uncachedInput:50,cacheRead:100,cacheWrite:25})}));
test('includes each cache bucket once and computes weighted reduction',()=>{
  const r=comparePairs(pairs());assert.equal(r.baseline.totalInput,1050);assert.equal(r.pilot.totalInput,525);assert.equal(r.reductionPct.totalInput,50);assert.equal(r.reductionPct.totalTokens,46.67);assert.equal(r.eligible,true);
});
test('failed QA cannot count as successful savings',()=>{const p=pairs();p[1].pilot.qaPassed=false;assert.equal(comparePairs(p).eligible,false);});
test('missing telemetry is rejected instead of treated as zero',()=>{const p=pairs();delete p[0].pilot.cacheRead;assert.throws(()=>comparePairs(p),/Missing/);});
test('rejects duplicate tasks, different models, unmatched conditions and insufficient pairs',()=>{
  for(const mutate of [p=>p[1].id=p[0].id,p=>p[1].model='other',p=>p[1].sameConditions=false,p=>p.pop()]){const p=pairs();mutate(p);assert.throws(()=>comparePairs(p));}
});
test('zero baseline returns null instead of infinite reduction',()=>{const p=pairs();p.forEach(x=>{x.baseline.cacheWrite=0;});assert.equal(comparePairs(p).reductionPct.cacheWrite,null);});
test('negative or fractional telemetry rejected',()=>{for(const n of [-1,0.5]){const p=pairs();p[0].pilot.output=n;assert.throws(()=>comparePairs(p));}});
