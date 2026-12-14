import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {emptyDoc} from '../sync/merge.mjs';

test('profile codes isolate devices, preserve guest work and retry pending answers', async () => {
  const rows = new Map(), remote = new Map(), storage = new Map();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key,value) => storage.set(key,value),
    removeItem: key => storage.delete(key),
  };
  globalThis.sessionStorage = {removeItem(){}};
  globalThis.window = globalThis.document = new EventTarget();
  globalThis.location = {hash:''};
  globalThis.history = {replaceState(){ location.hash=''; }};
  Object.defineProperty(navigator,'onLine',{value:true,writable:true});
  globalThis.accessRow = async (id,edit) => {
    const row = structuredClone(rows.get(id) ?? {doc:emptyDoc(),base:emptyDoc(),revision:0,serial:0});
    if(edit && edit(row)!==false){ row.serial++; rows.set(id,structuredClone(row)); }
    return row;
  };
  registerHooks({load(url,context,next){
    if(url.endsWith('/sync/store.mjs')) return {format:'module',shortCircuit:true,source:'export const access=globalThis.accessRow'};
    if(url.endsWith('/sync/vendor/auth.mjs')) return {format:'module',shortCircuit:true,source:'export default class {async getSession(){return {data:{session:null}}}}'};
    return next(url,context);
  }});
  globalThis.fetch = async (url,options) => {
    const {access_key:key,expected_revision:revision,payload} = JSON.parse(options.body);
    assert.ok(url.endsWith(key.startsWith('gplx-')?'gplx_profiles_v2':'gplx_personal_v1'));
    const row = remote.get(key);
    if(revision===null) return row ? Response.json(row) : new Response(null,{status:403});
    if((row?.revision??0)!==revision) return Response.json(0);
    remote.set(key,{revision:revision+1,doc:payload});
    return Response.json(revision+1);
  };
  const {app} = await import('../sync/engine.mjs');
  await app.ready;
  await app.mark('selected',1,true);
  await app.connect('',true);
  const first = app.profileCode();
  assert.ok(/^gplx-[a-f0-9]{32}$/.test(first));
  assert.ok(!JSON.stringify(app.state()).includes(first));
  assert.ok(remote.get(first).doc.marks.selected[1]);
  navigator.onLine=false;
  const time = new Date().toISOString();
  await app.record({id:'attempt',mode:'full',order:[1],answers:{1:2},idx:0,submitted:false,retry:false,parentId:null,updatedAt:time,startedAt:time});
  await assert.rejects(app.logout(),/đồng bộ/);
  navigator.onLine=true;
  await app.sync();
  assert.equal(remote.get(first).doc.attempts.attempt.answers[1],2);
  await app.logout();
  await assert.rejects(app.connect('gplx-'+'0'.repeat(32)),/Mã hồ sơ/);
  assert.equal(app.state().user,null);
  await app.connect('',true);
  assert.ok(!app.state().doc.attempts.attempt);
  await app.mark('learned',2,true);
  await app.sync();
  await app.logout();
  rows.clear(); storage.clear();
  await app.mark('selected',3,true);
  await app.connect(first);
  assert.equal(app.state().doc.attempts.attempt.answers[1],2);
  assert.ok(!app.state().doc.marks.learned[2] && !app.state().doc.marks.selected[3]);
  assert.ok(app.state().guestDoc.marks.selected[3]);
  const {openPersonal} = await import('../sync/personal.mjs');
  assert.ok((await openPersonal()).id===app.state().user.id);
  await app.logout();
  const legacy='a'.repeat(64);
  remote.set(legacy,{revision:0,doc:null});
  location.hash='#personal='+legacy;
  assert.equal((await openPersonal()).id,'personal');
  assert.equal(location.hash,'');
});
