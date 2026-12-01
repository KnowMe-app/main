import test from 'node:test';
import assert from 'node:assert/strict';
import { indexText, selectText, run, MAX_BYTES } from './qa-context.mjs';

const doc = '# Title\nIntro\n## QA\nCheck roles\n\x60\x60\x60js\n## fake heading\n\x60\x60\x60\n## Design\nKeep current baseline';

test('indexes real headings outside fenced examples with 1-based line numbers',()=>{
  assert.equal(indexText(doc),'1: # Title\n3: ## QA\n8: ## Design');
  assert.equal(indexText(doc,'ROLES'),'4: Check roles');
});
test('sorts and merges overlapping ranges without duplicating context',()=>{
  assert.equal(selectText(doc,['3:4','1:3']),'[lines 1–4]\n# Title\nIntro\n## QA\nCheck roles');
});
test('rejects invalid or oversized ranges rather than dropping mandatory text',()=>{
  for(const ranges of [[],['0:2'],['4:3'],['1:10'],['1'],['1:2;cat .env']]){
    assert.throws(()=>selectText(doc,ranges));
  }
  assert.throws(()=>selectText('я'.repeat(MAX_BYTES),['1:1']),/exceeds/);
});
test('rejects arbitrary paths and prototype keys without invoking loader',()=>{
  for(const key of ['../.env','__proto__','constructor','toString']){
    assert.throws(()=>run(['read',key,'1:1'],()=>assert.fail('must not read')));
  }
});
test('reports real UTF-8 byte sizes, not invented token counts',()=>{
  const r=run(['read','contract','1:1'],()=> 'Привіт\nSecond line');
  assert.equal(r.source,'docs/knowme-contract.md');
  assert.equal(run(['read','root','1:1'],()=> 'root').source,'CLAUDE.md');
  assert.equal(run(['read','team','1:1'],()=> 'team').source,'docs/knowme-agent-workflow.md');
  assert.equal(r.outputBytes,Buffer.byteLength(r.output));
  assert.equal(r.sourceBytes,Buffer.byteLength('Привіт\nSecond line'));
});
test('caps index output and makes clipping explicit',()=>{
  const indexed=indexText(Array.from({length:70},(_,i)=>'## '+i).join('\n'));
  assert.match(indexed,/More matches/);
  assert.equal(indexed.split('\n').length,61);
});
