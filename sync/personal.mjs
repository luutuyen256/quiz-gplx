import {url,publishable} from './config.mjs';
import {same} from './cloud.mjs';

const storageKey='gplx-v2-personal';
const valid=value=>typeof value==='string' && /^(?:[0-9a-f]{64}|gplx-[0-9a-f]{32})$/.test(value);
const denied='Mã hồ sơ không đúng hoặc đã thay đổi. Hãy kiểm tra lại mã.';

export function forgetPersonal(){localStorage.removeItem(storageKey);}

async function repository(key){
  const modern=key.startsWith('gplx-');
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
  const id=modern?'profile-'+Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join(''):'personal';
  const method=modern?'gplx_profiles_v2':'gplx_personal_v1';
  async function rpc(expected_revision=null,payload=null){
    const response=await fetch(`${url}/rest/v1/rpc/${method}`,{
      method:'POST',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
      signal:AbortSignal.timeout(15000),headers:{apikey:publishable,'Content-Type':'application/json'},
      body:JSON.stringify({access_key:key,expected_revision,payload})
    });
    if([401,403].includes(response.status))throw Error(denied);
    if(response.status===404)throw Error('Chưa cài hồ sơ cá nhân trên Supabase.');
    if(!response.ok){
      if((await response.json().catch(()=>null))?.message==='profile_limit')throw Error('Đã đủ 50 hồ sơ. Hãy mở lại bằng mã đã có.');
      throw Error('Chưa đồng bộ được. Dữ liệu vẫn ở máy.');
    }
    return response.json();
  }
  async function read(){
    const value=await rpc();
    if(!Number.isSafeInteger(value?.revision)||value.revision<0||
      (value.revision===0 ? value.doc!==null : !value.doc))throw Error('Hồ sơ máy chủ không hợp lệ.');
    return value;
  }
  async function save(owner,revision,doc){
    if(owner!==id||localStorage.getItem(storageKey)!==key)throw Error(denied);
    const result=await rpc(revision,doc);
    if(result===0)return 0;
    const after=await read();
    if(result!==revision+1||after.revision!==result||!same(after.doc,doc))throw Error('Chưa xác minh bản lưu. Sẽ thử lại.');
    return result;
  }
  return {id,read,save,create:doc=>rpc(0,doc),code:()=>localStorage.getItem(storageKey)===key?key:null};
}

export async function connectProfile(input,initialDoc){
  const previous=localStorage.getItem(storageKey);
  const candidate=initialDoc ? 'gplx-'+crypto.randomUUID().replaceAll('-','') : input.trim().split('#personal=').pop().toLowerCase();
  if(!valid(candidate))throw Error(denied);
  const profile=await repository(candidate);
  if(initialDoc){
    if(await profile.create(initialDoc)!==1)throw Error('Chưa tạo được hồ sơ. Bài trên máy vẫn được giữ.');
  }else await profile.read();
  if(localStorage.getItem(storageKey)!==previous)throw Error('Hồ sơ đã đổi ở cửa sổ khác. Hãy tải lại.');
  localStorage.setItem(storageKey,candidate);
  return profile;
}

export async function openPersonal(){
  const previous=localStorage.getItem(storageKey);
  if(location.hash.startsWith('#personal=')){
    const candidate=location.hash.slice('#personal='.length);
    history.replaceState(null,'',location.pathname+location.search);
    return connectProfile(candidate);
  }
  return valid(previous)?repository(previous):null;
}
