"""Integration: browser persistence + real HTML with a deterministic in-memory HTTP test double, never production data."""
import json, threading, http.server, functools, pathlib, time
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.mjs':'text/javascript','.js':'text/javascript'}
    def log_message(self,format,*args): pass
    def do_GET(self):
        if self.path=='/sync/config.mjs':
            self.send_response(200);self.send_header('Content-Type','text/javascript');self.end_headers()
            self.wfile.write(b"export const url=location.origin, publishable='fixture';")
            return
        if self.path.split('?')[0].endswith(('.html','.js','.mjs','.json','.css','.jpg','.jpeg','.png','.webp','.svg','.woff2')) and not any(s in self.path for s in ('..','/.','node_modules')):
            return super().do_GET()
        self.send_error(404)
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=ROOT))
threading.Thread(target=server.serve_forever,daemon=True).start()
base='http://127.0.0.1:%d/'%server.server_port
rows={}; hits=[];errors=[]
personal_key='ab'*32
def respond(route):
    r=route.request
    if not r.url.startswith(base):return route.fulfill(status=200,content_type='text/css',body='')
    if not any('/'+part+'/v1/' in r.url for part in ('auth','rest')):return route.continue_()
    def send(d,status=200):return route.fulfill(status=status,json=d,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'})
    if r.method=='OPTIONS':return send({})
    if '/rpc/gplx_personal_v1' in r.url:
        body=r.post_data_json
        assert r.method=='POST' and personal_key not in r.url
        if body.get('access_key')!=personal_key:return send({},403)
        row=rows.setdefault('personal',{'revision':0,'doc':None})
        if body.get('expected_revision') is None:return send(row)
        if row['revision']!=body['expected_revision']:return send(0)
        row.update(revision=row['revision']+1,doc=body['payload']);return send(row['revision'])
    if '/auth/v1/token?' in r.url:
        uid={'a@example.test':'a','b@example.test':'b'}[r.post_data_json['email']]
        return send(dict(access_token='token-'+uid,refresh_token='refresh-test',token_type='bearer',expires_in=3600,expires_at=int(time.time())+3600,user=dict(id=uid,email=uid+'@example.test')))
    if '/logout' in r.url:return send({})
    uid=r.headers.get('authorization','').removeprefix('Bearer token-');hits.append((r.method,uid))
    if uid not in {'a','b'}:return send({},401)
    if '/rest/v1/gplx_progress_v1?' in r.url: return send([rows[uid]] if uid in rows else [])
    if '/rpc/gplx_save_v1' in r.url:
        body=r.post_data_json;rev=rows.get(uid,{}).get('revision',0)
        if body['expected_revision']!=rev:return send(0)
        rows[uid]=dict(user_id=uid,doc=body['payload'],revision=rev+1);return send(rev+1)
    return send({},404)
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    def new():
        page=browser.new_page(viewport={'width':390,'height':844});page.route('**/*',respond)
        page.on('pageerror',lambda e:errors.append(str(e)));page.set_default_timeout(5000)
        page.on('response',lambda r: errors.append((r.status,r.url)) if r.status>=400 else None)
        page.on('requestfailed',lambda r:print('failed request',r.url.split('?')[0],r.failure) if 'supabase.co/' in r.url else None)
        page.goto(base+'progress.html');page.evaluate('''async()=>{window.api=(await import('./sync/engine.mjs')).app;await api.ready}''');return page
    a=new();b=new()
    first,second=new(),new()
    second.goto('about:blank')
    for device in (first,second):
        device.goto(base+'progress.html#personal='+personal_key)
        device.locator('#syncStatus').filter(has_text='Đã lưu').wait_for()
        assert not device.evaluate('location.hash') and not device.locator('input[type=password]:visible').count()
        device.reload();device.evaluate("async()=>{window.api=(await import('./sync/engine.mjs')).app;await api.ready;await api.sync()}")
        assert device.evaluate('api.state().user.id')=='personal'
        assert personal_key not in device.evaluate('JSON.stringify(api.state())')
    first.evaluate('api.mark("learned",25,true)');first.evaluate('api.sync()');second.evaluate('api.sync()')
    assert second.evaluate('api.state().doc.marks.learned[25]')
    assert a.evaluate('api.state().user') is None
    second.once('dialog',lambda dialog: dialog.accept())
    second.locator('#logoutBtn').click();second.wait_for_function('!api.state().user');second.reload()
    second.wait_for_function("document.querySelector('#syncStatus').textContent==='Chỉ trên máy'")
    first.close();second.close()
    # A valid link must still permit local recovery with a corrupt older snapshot.
    good=rows['personal']
    broken=dict(good['doc'],attempts={'invalid':{}})
    rows['personal']={'revision':good['revision'],'doc':broken}
    recovery=new();recovery.goto(base+'progress.html#personal='+personal_key)
    recovery.locator('#accountInfo').filter(has_text='Bản trên máy chủ không hợp lệ').wait_for()
    recovery.locator('#backupTitle').click()
    assert recovery.locator('#accountExportBtn').is_visible()
    assert not recovery.evaluate('location.hash') and rows['personal']['doc']==broken
    rows['personal']=good;recovery.reload()
    recovery.locator('#syncStatus').filter(has_text='Đã lưu').wait_for()
    assert recovery.evaluate("async()=> (await import('./sync/engine.mjs')).app.state().doc.marks.learned[25]")
    recovery.close();rows.pop('personal')
    a.evaluate('''()=>{localStorage.setItem('gplx-selected-ids','[14,92]');localStorage.setItem('dummy-secret','forbidden')}''')
    backup=a.evaluate('api.exportBackup()');assert 'forbidden' not in json.dumps(backup)
    for p in (a,b):p.evaluate("api.login('a@example.test','test-only')");p.evaluate('api.sync()')
    assert not rows or not rows['a']['doc']['marks']['selected']
    a.evaluate('(x)=>api.importLegacy(x,{})',backup);a.evaluate('api.sync()');assert rows['a']['doc']['marks']['selected']['14']
    a.evaluate('(x)=>api.importLegacy(x,{})',backup);a.evaluate('api.sync()');assert len(rows['a']['doc']['marks']['selected'])==2
    a.evaluate('api.mark("learned",1,true)');b.evaluate('api.mark("selected",2,true)');a.evaluate('api.sync()');b.evaluate('api.sync()');a.evaluate('api.sync()')
    assert a.evaluate('api.state().doc.marks.selected[2] && api.state().doc.marks.learned[1]')
    a.context.set_offline(True);a.evaluate('api.mark("learned",3,true)');assert a.evaluate('api.state().pending');a.context.set_offline(False)
    a.reload();a.evaluate("async()=>{window.api=(await import('./sync/engine.mjs')).app;await api.ready;await api.sync()}");assert rows['a']['doc']['marks']['learned']['3']
    def enter(p,path):
        p.goto(base+path);p.evaluate("async()=>{window.api=(await import('./sync/engine.mjs')).app; await api.ready; if(window.GPLX) await GPLX.ready}")
    enter(a,'quiz.html');a.evaluate('startQuiz([92,93,94]);pick(2);go(1)')
    a.wait_for_function('Object.values(api.state().doc.attempts).some(v=>v.idx===1 && v.answers[92]===2)');a.evaluate('api.sync()')
    b.evaluate('api.sync()');b.wait_for_selector('#resumeList [data-resume]');assert b.evaluate('document.documentElement.scrollWidth<=innerWidth')
    b.locator('#resumeList [data-resume]').first.click();b.wait_for_url('**/quiz.html');b.evaluate('GPLX.ready');assert b.evaluate('S.idx===1 && S.answers[92]===2')
    b.evaluate('pick(1);go(2);pick(1);submit()');b.wait_for_function('Object.values(GPLX.state().doc.attempts).some(a=>a.submitted)');b.evaluate('GPLX.ready.then(x=>x.sync())')
    enter(a,'progress.html');a.evaluate('api.sync()');assert a.evaluate('Object.values(api.state().doc.attempts).filter(a=>a.submitted).length')==1
    a.evaluate("localStorage.setItem('gplx-quiz-v1',JSON.stringify({order:[14,15],answers:{14:1},idx:0,submitted:false}))")
    a.locator('#backupTitle').click()
    a.locator('#previewDeviceBtn').click();a.wait_for_selector('#applyLegacyBtn');assert a.locator('#legacyPreview select').first.input_value()==''
    a.locator('#legacyPreview select').first.select_option('split');a.locator('#applyLegacyBtn').click();a.wait_for_function('Object.keys(api.state().doc.attempts).length===2');a.evaluate('api.sync()')
    assert a.evaluate('JSON.parse(localStorage.getItem("gplx-quiz-v1")).answers[14]===1');assert a.evaluate('document.documentElement.scrollWidth<=innerWidth')
    import os
    if os.getenv('QUIZ_SCREENSHOT'):
        a.evaluate('scrollTo(0,0)');a.screenshot(path=os.environ['QUIZ_SCREENSHOT'])
    a.set_viewport_size({'width':1280,'height':800});assert a.evaluate('document.documentElement.scrollWidth<=innerWidth')
    enter(a,'flashcards.html');a.evaluate('api.sync()')
    a.evaluate('GPLX.setItem("gplx-flashcards-v1",JSON.stringify({learned:{1:1,3:1,12:1}}))')
    a.wait_for_function('api.state().doc.marks.learned[12]===true');a.evaluate('api.sync()')
    a.evaluate('GPLX.setItem("gplx-flashcards-v1",JSON.stringify({learned:{1:1,3:1}}))')
    a.wait_for_function('api.state().doc.marks.learned[12]===false');a.evaluate('api.sync()')
    enter(a,'exam-customize.html');a.wait_for_function('BY_ID.size===600')
    a.evaluate('addQuestion(2);addQuestion(1);enterExam()');a.locator('.exam-option').first.click();a.locator('.exam-option').nth(1).click();a.locator('[data-action=exam-next]').click()
    a.wait_for_function('Object.values(api.state().doc.attempts).some(v=>v.mode==="custom" && v.idx===1 && v.answers[2]===2)');a.evaluate('api.sync()')
    enter(b,'progress.html');b.evaluate('api.sync()');b.locator('#resumeList article').filter(has_text='Đề tùy chỉnh').locator('button').click();b.wait_for_url('**/exam-customize.html');b.wait_for_function('customAttempt && examIndex===1 && answers[2]===2 && selectedIds.join() === "2,1"')
    b.evaluate('window.prev=customAttempt.id');b.locator('.exam-option').first.click();b.locator('[data-action=submit-exam]').click();b.locator('#reviewExamBtn').click()
    assert b.evaluate('customAttempt.id!==prev && customAttempt.parentId===prev && customAttempt.retry && Object.keys(answers).length===0'), 'retry must start clean'
    enter(a,'quiz-visual.html');a.evaluate('startQuiz(QUESTIONS.slice(0,3).map(q=>q.id));pick(1);go(1)')
    a.wait_for_function('Object.values(api.state().doc.attempts).some(v=>v.mode==="visual" && v.idx===1)');a.evaluate('api.sync()')
    enter(b,'progress.html');b.evaluate('api.sync()');b.locator('#resumeList article').filter(has_text='Quiz hình').locator('button').click();b.wait_for_url('**/quiz-visual.html');assert b.evaluate('S.idx===1 && S.answers[S.order[0]]===1')
    # A has an open tab; B answers an unrelated question and syncs first.
    b.evaluate('GPLX.ready');b.evaluate('pick(2)');b.wait_for_function('Object.keys(GPLX.state().doc.attempts[S.id].answers).length===2');b.evaluate('GPLX.ready.then(x=>x.sync())')
    a.evaluate('api.sync()');a.evaluate('go(2);pick(1)');a.wait_for_function('api.state().doc.attempts[S.id].answers[S.order[2]]===1');a.evaluate('api.sync()')
    assert a.evaluate('api.state().doc.attempts[S.id].answers[S.order[1]]===2'), 'background sync must not lose a remote answer'
    enter(a,'progress.html');a.evaluate("api.logout()");a.evaluate("api.login('b@example.test','test-only')");a.evaluate('api.sync()');assert not a.evaluate('Object.keys(api.state().doc.marks.selected).length')
    assert b.locator('a[href="progress.html"]').count()>0, 'missing sync status link'
    for path in ('quiz.html','quiz-visual.html'):
        page=browser.new_page(viewport={'width':390,'height':844});page.route('**/*',respond)
        page.on('pageerror',lambda error: errors.append(str(error)))
        page.clock.install();enter(page,path)
        page.clock.pause_at(page.evaluate('Date.now()+1000'))
        page.evaluate('startQuiz(QUESTIONS.slice(0,4).map(q=>q.id))')
        def choose(correct):
            assert page.evaluate('''correct=>{
                const q=cur(), id=q.options.find(o=>(o.id===q.pdf_correct_option)===correct).id;
                const nodes=[...document.querySelectorAll('#card, #card img, #card .opt')];
                const positions=()=>JSON.stringify(nodes.map(node=>node.getBoundingClientRect()));
                const before=positions(), scroll=document.querySelector('#app').scrollTop;
                document.querySelector(`[data-act="pick"][data-id="${id}"]`).click();
                return nodes.every(node=>node.isConnected) && positions()===before
                    && document.querySelector('#app').scrollTop===scroll
                    && document.querySelector('.note span').textContent.length>0
                    && document.querySelectorAll('.opt.locked').length===q.options.length;
            }''',correct), (path, 'answer changed layout or scroll')
        def delay(correct,ms):
            idx=page.evaluate('S.idx');choose(correct);page.clock.fast_forward(ms-1)
            assert page.evaluate('S.idx')==idx and page.locator('.note').is_visible(),(path,ms)
            page.clock.fast_forward(1);assert page.evaluate('S.idx')==idx+1,(path,ms)
        delay(True,1500);delay(False,3000);delay(False,3000);choose(False)
        page.clock.fast_forward(6000);assert page.evaluate('S.idx===3 && !S.submitted')
        page.evaluate('window.original=S.id;submit();document.querySelector("[data-act=retry]").click()')
        assert page.evaluate('S.retry && S.id!==original && S.parentId===original && S.order.length===3')
        delay(True,3500);delay(False,5000)
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.close()
    assert not errors,errors
    print('PASS: browser x2, consent, import replay, marks, offline/reload, account separation, all resume modes, stale tabs, retry timing (HTTP test double)')
    browser.close()
server.shutdown()
