import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {questionPoints} from '../sync/points.mjs';
const db = new PGlite();
await db.exec('create role anon; create role authenticated;');
const sql=readFileSync(new URL('../supabase/migrations/202612140002_personal.sql',import.meta.url),'utf8');
const validation=readFileSync(new URL('../supabase/migrations/202612140003_validate_personal.sql',import.meta.url),'utf8');
const install=async()=> (await db.exec(sql)).at(-1).rows[0].private_link.split('#personal=')[1];
const key=await install();assert.match(key,/^[a-f0-9]{64}$/);
await db.exec(validation);
await db.exec(readFileSync(new URL('../supabase/migrations/202612150001_profiles.sql',import.meta.url),'utf8'));
const call=async(k,r=null,d=null)=>(await db.query('select public.gplx_personal_v1($1,$2,$3::jsonb) as result',[k,r,d?JSON.stringify(d):null])).rows[0].result;
const doc={attempts:{},marks:{learned:{1:true},selected:{}},sets:{},receipts:{}};
await db.exec('set role anon');
await assert.rejects(db.query('select * from gplx_private.profile'),/permission denied/);
for(const invalid of [null,'','abc','0'.repeat(64)]){
  await assert.rejects(call(invalid),/permission denied/);
  await assert.rejects(call(invalid,0,doc),/permission denied/);
}
assert.deepEqual(await call(key),{revision:0,doc:null});
await assert.rejects(call(key,0,{}));
const validAttempt={id:'a',mode:'full',order:[1],answers:{'1':2},idx:0,submitted:false,retry:false,parentId:null,device:'test',updatedAt:'2026-12-14T00:00:00.000Z',startedAt:'2026-12-14T00:00:00.000Z'};
const valid={attempts:{a:validAttempt},marks:{learned:{'1':true},selected:{}},sets:{},receipts:{}};
const profiles=async(code,revision=null,data=null)=>(await db.query('select public.gplx_profiles_v2($1,$2,$3::jsonb) as result',[code,revision,data?JSON.stringify(data):null])).rows[0].result;
const first='gplx-'+'a'.repeat(32), second='gplx-'+'b'.repeat(32);
await assert.rejects(db.query('select * from gplx_private.profiles_v2'),/permission denied/);
await assert.rejects(profiles(first));
await assert.rejects(profiles(first,0,{}));
assert.equal(await profiles(first,0,valid),1);
await assert.rejects(profiles(first,0,doc));
assert.equal(await profiles(second,0,doc),1);
assert.deepEqual(await profiles(first),{revision:1,doc:valid});
assert.equal(await profiles(first,1,doc),2);
assert.equal(await profiles(first,1,valid),0);
assert.deepEqual(await profiles(second),{revision:1,doc});
assert.deepEqual(await call(key),{revision:0,doc:null});
for(const invalid of [
  {...valid,attempts:{a:{...validAttempt,answers:[]}}},
  {...valid,attempts:{a:{...validAttempt,mode:'visual',order:[1]}}},
  {...valid,attempts:{a:{...validAttempt,answers:{'1':4}}}},
  {...valid,marks:{learned:{'1':'yes'},selected:{}}},
  {...valid,receipts:{r:false}},
  {...valid,attempts:{a:{...validAttempt,order:['1']}}},
  {...valid,attempts:{a:{...validAttempt,order:[1,null]}}},
  {...valid,sets:{s:{id:'s',label:'test',order:['1']}}},
  {...valid,receipts:{constructor:true}},
  {...valid,attempts:{a:{...validAttempt,startedAt:'infinity'}}},
  {...valid,attempts:{a:{...validAttempt,device:'🚗'.repeat(101)}}},
]) await assert.rejects(call(key,0,invalid));
assert.equal(await call(key,0,valid),1);assert.equal(await call(key,0,valid),0);
assert.deepEqual(await call(key),{revision:1,doc:valid});
await db.exec('reset role');const rotated=await install();assert.notEqual(key,rotated);
await db.exec('set role anon');await assert.rejects(call(key),/permission denied/);
assert.deepEqual(await call(rotated),{revision:1,doc:valid});
const retry={...validAttempt,id:'b',retry:true,parentId:'a',answers:{1:1}};
const retried={...valid,attempts:{a:{...validAttempt,submitted:true},b:retry}};
assert.equal(await call(rotated,1,retried),2);
const restored=await call(rotated);
assert.equal(questionPoints([{id:1,pdf_correct_option:1}],restored.doc.attempts).get(1),201);
await db.close();console.log('PASS: single private profile, no direct access, invalid key denied, atomic revisions, rotation retains data');
