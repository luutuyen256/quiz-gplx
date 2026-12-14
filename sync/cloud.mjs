import {url,publishable} from './config.mjs';

// Postgres JSONB reorders object keys. Compare by value, not insertion order.
export function same(a,b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a)!==Array.isArray(b)) return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) && same(a[k],b[k]));
}
export function repository(session, request=fetch) {
  async function api(owner,path,body) {
    const {data,error}=await session();
    if (error || !owner || data?.session?.user.id!==owner) throw Error('Phiên đã đổi. Hãy đăng nhập lại đúng tài khoản.');
    const res=await request(`${url}/rest/v1/${path}`,{
      method:body?'POST':'GET', cache:'no-store', redirect:'error', signal:AbortSignal.timeout(15000),
      headers:{apikey:publishable,Authorization:`Bearer ${data.session.access_token}`,'Content-Type':'application/json'},
      body:body ? JSON.stringify(body) : undefined
    });
    if (!res.ok) throw Error(res.status===404 ? 'Chưa tìm thấy bảng đồng bộ Quiz.' : `Supabase trả về lỗi ${res.status}. Dữ liệu vẫn ở máy.`);
    return res.json();
  }
  async function read(owner) {
    const rows=await api(owner,`gplx_progress_v1?select=user_id,revision,doc&user_id=eq.${encodeURIComponent(owner)}`);
    if (!Array.isArray(rows) || rows.length>1) throw Error('Phản hồi không hợp lệ.');
    if (!rows.length) return {revision:0,doc:null};
    if (rows[0].user_id!==owner || !rows[0].doc || !Number.isSafeInteger(rows[0].revision) || rows[0].revision<=0) throw Error('Sai dữ liệu tài khoản.');
    return rows[0];
  }
  async function save(owner,revision,doc) {
    const next=await api(owner,'rpc/gplx_save_v1',{expected_revision:revision,payload:doc});
    if (next===0) return 0;
    const check=await read(owner);
    if (next!==revision+1 || check.revision!==next || !same(check.doc,doc)) throw Error('Chưa xác minh bản lưu. Sẽ thử lại.');
    return next;
  }
  return {read,save};
}
