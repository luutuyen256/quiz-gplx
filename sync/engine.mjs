import AuthClient from './vendor/auth.mjs';
import {url,publishable} from './config.mjs';
import {access} from './store.mjs';
import {repository,same} from './cloud.mjs';
import {openPersonal,forgetPersonal,connectProfile} from './personal.mjs';
import {capture,preview,apply} from './legacy.mjs';
import {merge,resolve,validateDoc,emptyDoc} from './merge.mjs';
import {bank,visual} from './bank.mjs';
import {lowestFirst,answerPoints} from './points.mjs';

const auth=new AuthClient({url:url+'/auth/v1',headers:{apikey:publishable},storageKey:'gplx-auth-v2',detectSessionInUrl:false});
const legacyCloud=repository(()=>auth.getSession());
let cloud=legacyCloud;
const scopeKey='gplx-v2-scope', sources='gplx-v2-source';
const sourceId=localStorage.getItem(sources)||crypto.randomUUID();
localStorage.setItem(sources,sourceId);
let device=localStorage.getItem('gplx-device')||`Máy ${sourceId.slice(0,6)}`;
let scope='guest', user=null, status='Chỉ trên máy', row, guestDoc=emptyDoc();
let conflicts=[], choices={}, conflictVersion='', timer, running, backoff=3000;
const listeners=new Set();
const notify=()=>listeners.forEach(fn=>fn());
const check=doc=>{
  validateDoc(doc,bank);
  for(const a of Object.values(doc.attempts)){
    if(a.idx>=a.order.length || Object.keys(a.answers).some(k=>!a.order.includes(+k)) ||
      (a.mode==='visual' && !a.order.every(id=>visual.has(id)))) throw Error('Bài không khớp bộ câu hỏi.');
  }
  return doc;
};
function current(id){return id===scope && (localStorage.getItem(scopeKey)||'guest')===id;}
function assertActive(id){if(!current(id))throw Error('Tài khoản đã thay đổi. Vui lòng tải lại.');}
function refresh(id,next){
  if(!current(id) || (row && row.serial>next.serial))return;
  row=next;
  if(!user)guestDoc=row.doc;
  else {
    const prefix=`gplx-v2:${id}:`;
    const ids=kind=>Object.entries(row.doc.marks[kind]).filter(([,v])=>v).map(([key])=>Number(key));
    localStorage.setItem(prefix+'gplx-selected-ids',JSON.stringify(ids('selected')));
    localStorage.setItem(prefix+'gplx-flashcards-v1',JSON.stringify({learned:Object.fromEntries(ids('learned').map(k=>[k,1]))}));
  }
  notify();
}
function schedule(ms=1200){
  clearTimeout(timer);
  if(user)timer=setTimeout(()=>sync().catch(()=>{}),ms);
}
async function change(edit,immediate=false){
  const id=scope;
  assertActive(id);
  try {
    const next=await access(id,r=>{
      assertActive(id);
      const edited=edit(r.doc,r);
      if(edited===false)return false;
      r.doc=check(edited||r.doc);
      r.pending=!!user;
    });
    if(!current(id))return;
    status=user?'Đang chờ đồng bộ':'Chỉ trên máy';
    refresh(id,next);
    if(immediate && user)void sync().catch(()=>{});
    else schedule();
  }catch(e){status='Không thể lưu: '+e.message;notify();throw e;}
}
// Never hold IndexedDB open over a network call. If a tab writes meanwhile,
// re-read and merge instead of clearing the newer pending snapshot.
async function reconcile(id){
  if(!navigator.onLine) throw Error('Mất mạng · Đã lưu trên máy');
  for(let attempt=0;attempt<4;attempt++){
    assertActive(id);
    const [local,server]=await Promise.all([access(id),cloud.read(id)]);
    assertActive(id);
    if(server.revision<local.revision)throw Error('Bản máy chủ cũ hơn. Cần đối chiếu dữ liệu.');
    let remote;
    try { remote=check(server.doc??emptyDoc()); }
    catch { throw Error('Bản trên máy chủ không hợp lệ. Hãy xuất bản sao trên máy trước khi khôi phục.'); }
    const ver=`${id}:${server.revision}:${local.serial}`;
    if(ver!==conflictVersion)choices={};
    const result=resolve(local.base,local.doc,remote,choices,bank);
    if(result.conflicts.length){
      conflictVersion=ver;conflicts=result.conflicts;status='Cần đối chiếu';refresh(id,local);return;
    }
    const doc=check(result.doc);
    let revision=server.revision;
    if(!same(doc,remote)){
      revision=await cloud.save(id,revision,doc);
      if(!revision)continue;
    }
    assertActive(id);
    let changed=false;
    const next=await access(id,r=>{
      if(r.serial!==local.serial){changed=true;return false;}
      if(!r.pending && r.revision===revision && same(doc,r.doc))return false;
      // IndexedDB preserves object aliases. Keep base immutable across future edits.
      r.base=structuredClone(doc);r.doc=doc;r.revision=revision;r.pending=false;
    });
    if(changed)continue;
    assertActive(id);backoff=3000;choices={};conflicts=[];status='Đã đồng bộ';refresh(id,next);return;
  }
  throw Error('Đang có thay đổi đồng thời. Sẽ thử lại.');
}
async function sync(){
  if(!user)return;
  const id=scope;
  clearTimeout(timer);
  if(running){await running.catch(()=>{});assertActive(id);}
  if(running)return running;
  const job=reconcile(id).catch(e=>{
    if(current(id)){
      status=e.message||'Chưa đồng bộ';notify();schedule(backoff);backoff=Math.min(120000,backoff*2);
    }
    throw e;
  }).finally(()=>{if(running===job)running=null;});
  running=job;return job;
}
async function activate(session){
  const id=session?.user?.id||'guest';
  clearTimeout(timer);scope=id;row=null;conflicts=[];choices={};
  user=session?{id,email:session.user.email}:null;
  localStorage.setItem(scopeKey,id);
  const [g,now]=await Promise.all([access('guest'),access(id)]);
  assertActive(id);guestDoc=g.doc;status=user?'Đang kiểm tra…':'Chỉ trên máy';refresh(id,now);
  if(user)schedule(100);
}
async function sign(promise){
  const {data,error}=await promise;
  if(error||!data.session)throw Error('Đăng nhập không thành công. Kiểm tra thông tin hoặc mã vừa nhận.');
  await activate(data.session);await sync().catch(()=>{});
}
async function init(){
  // Opening the private link from the dashboard may only change the fragment.
  window.addEventListener('hashchange',()=>{
    if(location.hash.startsWith('#personal='))location.reload();
  });
  const openingLink=location.hash.startsWith('#personal=');
  let personal;
  try { personal=await openPersonal(); }
  catch(error){
    if(!openingLink || location.hash.startsWith('#personal='))throw error;
    app.linkError='Không mở được liên kết. Hãy kiểm tra mạng và mã hồ sơ. Tiến độ hiện tại vẫn được giữ.';
    personal=await openPersonal();
  }
  if(personal){
    cloud=personal;
    await activate({user:{id:personal.id}});
  }else{
    const {data,error}=await auth.getSession();
    if(error)throw Error('Không đọc được phiên đăng nhập.');
    await activate(data.session);
  }
  window.addEventListener('storage',e=>{if(e.key===scopeKey && e.newValue!==scope)location.reload();});
  window.addEventListener('online',()=>schedule(100));
  window.addEventListener('pageshow',()=>{if(!current(scope))location.reload();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden || row?.pending)schedule(100);});
}
function openAttempt(a){
  assertActive(scope);
  sessionStorage.setItem('gplx-v2-open',JSON.stringify({scope,attempt:a}));
  location.assign(({full:'quiz.html',visual:'quiz-visual.html',custom:'exam-customize.html'})[a.mode]);
}
const ready=init();
export const app={
  ready, sync,
  async connect(code,create=false){
    await ready;
    assertActive('guest');
    const initial=create?check((await access('guest')).doc):null;
    assertActive('guest');
    const profile=await connectProfile(code,initial);
    sessionStorage.removeItem('gplx-v2-open');
    cloud=profile;
    await activate({user:{id:profile.id}});
    await sync();
  },
  profileCode(){assertActive(scope);return cloud.code?.()??null;},
  async newOrder(pool,count){
    const account=scope;
    if(user && navigator.onLine)await sync().catch(()=>{});
    assertActive(account);
    const latest=await access(account);
    assertActive(account);
    refresh(account,latest);
    return lowestFirst(pool,latest.doc.attempts,count);
  },
  attemptPoints(attempt,byId){
    return attempt.order.reduce((sum,id)=>sum+answerPoints(attempt,byId.get(id),row.doc.attempts),0);
  },
  state:()=>({user,sourceId,device,status,pending:!!row?.pending,doc:row?.doc??emptyDoc(),guestDoc,conflicts,configured:true}),
  subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);},
  login(email,password){return sign(auth.signInWithPassword({email,password}));},
  async sendOtp(email){const {error}=await auth.signInWithOtp({email,options:{shouldCreateUser:false}});if(error)throw Error('Không gửi được mã. Kiểm tra tài khoản và cấu hình email.');},
  verifyOtp(email,token){return sign(auth.verifyOtp({email,token,type:'email'}));},
  async logout(){
    if(cloud!==legacyCloud){
      const id=scope;
      assertActive(id);
      if(row?.pending || conflicts.length || (await access(id)).pending)throw Error('Hãy đồng bộ xong trước khi ngắt kết nối.');
      assertActive(id);
      forgetPersonal();cloud=legacyCloud;
    }else{
      const {error}=await auth.signOut({scope:'local'});
      if(error)throw Error('Chưa đăng xuất được. Kiểm tra mạng.');
    }
    sessionStorage.removeItem('gplx-v2-open');await activate(null);
  },
  async setDevice(label){if(!label||label.length>80)throw Error('Tên thiết bị cần từ 1 đến 80 ký tự.');localStorage.setItem('gplx-device',label);device=label;notify();},
  mark(kind,id,value){return change(doc=>{if(!['learned','selected'].includes(kind))throw Error('Loại dấu không hợp lệ.');doc.marks[kind][id]=value;});},
  saveSet(order){return change(doc=>{
    const id='draft-'+sourceId;
    if(order.length)doc.sets[id]={id,order,label:'Đề · '+device};
    else if(doc.sets[id])doc.sets[id].label='Đề đã lưu · '+device;
    else return false;
  });},
  record(a,previous){return change(doc=>{
    const {id,mode,order,answers,idx,submitted,retry,parentId,updatedAt,startedAt}=a;
    const current=doc.attempts[id];
    if(current?.submitted){
      if(submitted && same(current.answers,answers))return false;
      throw Error('Bài đã nộp ở nơi khác. Mở Tiến độ để đối chiếu.');
    }
    const next={id,mode,order,answers,idx,submitted,retry,parentId,updatedAt,startedAt,device};
    if(current){
      if(!same(order,current.order) || mode!==current.mode)throw Error('Đề đã thay đổi. Mở lại từ Tiến độ.');
      // Only apply answers the active tab edited; its UI may predate a background pull.
      next.answers={...current.answers};
      for(const [qid,value] of Object.entries(answers)){
        const before=previous?.id===id ? previous.answers[qid] : undefined;
        if(before===value && Object.hasOwn(current.answers,qid))continue;
        const stored=current.answers[qid];
        if(stored!==undefined && stored!==before && stored!==value)
          throw Error(`Câu ${qid} vừa đổi ở nơi khác. Mở Tiến độ để đối chiếu.`);
        next.answers[qid]=value;
      }
    }
    doc.attempts[id]=next;
  },a.submitted || !same(a.answers,previous?.answers ?? {}));},
  async exportBackup(){return capture(localStorage,sourceId,device);},
  async previewLegacy(backup){return preview(backup,row.doc,bank);},
  async importLegacy(backup,decisions){
    const id=scope;
    const snapshot=await access(id);
    const next=await apply(backup,snapshot.doc,bank,decisions);
    assertActive(id);
    await change((doc,r)=>{if(snapshot.serial!==r.serial)throw Error('Dữ liệu đã thay đổi. Hãy xem trước lại.');return next;},true);
  },
  async importGuest(){
    if(!user)throw Error('Hãy đăng nhập trước.');
    const id=scope, g=await access('guest');assertActive(id);
    await change(doc=>{
      const result=merge(emptyDoc(),g.doc,doc,bank);
      if(result.conflicts.length)throw Error('Bản khách trùng bài có thay đổi. Hãy xuất bản sao để đối chiếu.');
      return result.doc;
    },true);
  },
  async resolve(id,decision){if(!conflicts.some(c=>c.id===id))throw Error('Cần tải lại danh sách.');choices[id]=decision;await sync();},
  async resume(id){
    const account=scope;
    if(user && navigator.onLine)await sync();
    assertActive(account);
    if(conflicts.some(c=>c.id==='attempt:'+id))throw Error('Hãy xử lý khác biệt trước khi mở bài.');
    if(!Object.hasOwn(row.doc.attempts,id))throw Error('Không tìm thấy bài.');
    openAttempt(row.doc.attempts[id]);
  },
  async study(order){
    const time=new Date().toISOString();
    const a={id:crypto.randomUUID(),mode:'full',order,answers:{},idx:0,submitted:false,retry:false,parentId:null,updatedAt:time,startedAt:time,device};
    await app.record(a);openAttempt(a);
  }
};
