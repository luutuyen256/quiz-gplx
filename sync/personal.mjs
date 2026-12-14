import {url,publishable} from './config.mjs';
import {same} from './cloud.mjs';

const storageKey='gplx-v2-personal';
const valid=value=>typeof value==='string' && /^[0-9a-f]{64}$/.test(value);
const denied='Liên kết riêng không hợp lệ hoặc đã được đổi. Mở lại liên kết mới trên máy này.';

export function forgetPersonal(){localStorage.removeItem(storageKey);}

function repository(key){
  async function rpc(expected_revision=null,payload=null){
    const response=await fetch(`${url}/rest/v1/rpc/gplx_personal_v1`,{
      method:'POST',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
      signal:AbortSignal.timeout(15000),headers:{apikey:publishable,'Content-Type':'application/json'},
      body:JSON.stringify({access_key:key,expected_revision,payload})
    });
    if([401,403].includes(response.status))throw Error(denied);
    if(response.status===404)throw Error('Chưa cài hồ sơ cá nhân trên Supabase.');
    if(!response.ok)throw Error('Chưa đồng bộ được. Dữ liệu vẫn ở máy.');
    return response.json();
  }
  async function read(){
    const value=await rpc();
    if(!Number.isSafeInteger(value?.revision)||value.revision<0||
      (value.revision===0 ? value.doc!==null : !value.doc))throw Error('Hồ sơ máy chủ không hợp lệ.');
    return value;
  }
  async function save(owner,revision,doc){
    if(owner!=='personal'||localStorage.getItem(storageKey)!==key)throw Error(denied);
    const result=await rpc(revision,doc);
    if(result===0)return 0;
    const after=await read();
    if(result!==revision+1||after.revision!==result||!same(after.doc,doc))throw Error('Chưa xác minh bản lưu. Sẽ thử lại.');
    return result;
  }
  return {read,save};
}

export async function openPersonal(){
  const previous=localStorage.getItem(storageKey);
  if(location.hash.startsWith('#personal=')){
    const candidate=location.hash.slice('#personal='.length);
    history.replaceState(null,'',location.pathname+location.search);
    if(!valid(candidate))throw Error(denied);
    const cloud=repository(candidate);
    // Verify access first. Reconcile validates the snapshot before merging;
    // a damaged snapshot must not prevent opening or exporting the local copy.
    await cloud.read();
    localStorage.setItem(storageKey,candidate);
    return cloud;
  }
  return valid(previous)?repository(previous):null;
}
