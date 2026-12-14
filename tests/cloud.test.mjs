import {test} from 'node:test';
import assert from 'node:assert/strict';
import {repository} from '../sync/cloud.mjs';
const owner='00000000-0000-4000-8000-000000000001';
const getToken=async()=>({data:{session:{access_token:'test-token',user:{id:owner}}}});
test('no requests as a different account',async()=>{
  let calls=0; const db=repository(getToken,async()=>{calls++});
  await assert.rejects(db.read('other')); await assert.rejects(db.save('other',0,{})); assert.equal(calls,0);
});
test('CAS uses previous revision and reads back exact committed value',async()=>{
  const calls=[];const doc={attempts:{},sets:{},marks:{learned:{},selected:{}},receipts:{}};
  const db=repository(getToken,async(url,options)=>{
    calls.push(url);assert.equal(options.headers.Authorization,'Bearer test-token');
    if(url.endsWith('rpc/gplx_save_v1')){assert.deepEqual(JSON.parse(options.body),{expected_revision:8,payload:doc});return Response.json(9)}
    return Response.json([{user_id:owner,doc,revision:9}]);
  });assert.equal(await db.save(owner,8,doc),9);assert.equal(calls.length,2);
});
test('stale and unverified writes never count as successful',async()=>{
  assert.equal(await repository(getToken,async()=>Response.json(0)).save(owner,1,{}),0);
  await assert.rejects(repository(getToken,async(url)=>Response.json(url.includes('rpc/')?2:[{user_id:owner,doc:{wrong:true},revision:2}])).save(owner,1,{}));
  await assert.rejects(repository(getToken,async()=>new Response('',{status:403})).read(owner));
});
