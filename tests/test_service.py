import io,json,sys,tempfile,time,threading,urllib.request,urllib.error,unittest,zipfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import server
from test_engine import project
class Service(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory();server.DATA=Path(cls.tmp.name);server.setup()
        cls.http=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
        host='127.0.0.1:'+str(cls.http.server_address[1]);cls.http.allowed_hosts={host};cls.url='http://'+host+server.PREFIX
        cls.thread=threading.Thread(target=cls.http.serve_forever,daemon=True);cls.thread.start()
    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown();cls.http.server_close();cls.thread.join();cls.tmp.cleanup()
    def call(self,route,b=None,raw=False):
        req=urllib.request.Request(self.url+route,data=json.dumps(b).encode() if b is not None else None,headers={'X-Made-Request':'1','Content-Type':'application/json'})
        with urllib.request.urlopen(req,timeout=10) as r:
            return r.read() if raw else json.load(r)
    def test_project_lifecycle(self):
        pid=self.call('new',{'name':'Test'})['id'];p=project();result=self.call('solve',{'spec':p})
        saved=self.call('save',dict(pid=pid,spec=p,expectedRevision=0));self.assertEqual(result['resultId'],saved['resultId'])
        with self.assertRaises(urllib.error.HTTPError) as conflict:self.call('save',dict(pid=pid,spec=p,expectedRevision=0))
        self.assertEqual(conflict.exception.code,409)
        self.call('review',dict(pid=pid,n=1,state='review'));self.call('review',dict(pid=pid,n=1,state='approved',evidence='基準図照合テスト'))
        for kind in ('dxf','glb','xlsx','cadbom','cg'):
            args=dict(team='CG',due='2030-01-05') if kind=='cg' else {}
            payload=dict(pid=pid,n=1,kind=kind,args=args)
            jid=self.call('job',payload)['id'];self.assertEqual(jid,self.call('job',payload)['id'])
            for _ in range(100):
                jobs=self.call('project?pid='+pid)['jobs'];j=next(t for t in jobs if t['id']==jid)
                if j['status'] not in ('queued','running'):break
                time.sleep(.03)
            self.assertEqual(j['status'],'ready',j['msg']);raw=self.call('download?pid='+pid+'&id='+jid,raw=True)
            if kind=='cadbom':
                with zipfile.ZipFile(io.BytesIO(raw)) as z:
                    self.assertEqual(set(z.namelist()),{'drawing.dxf','materials.xlsx','manifest.json'})
                    self.assertIn(result['resultId'].encode(),z.read('drawing.dxf'))
                    with zipfile.ZipFile(io.BytesIO(z.read('materials.xlsx'))) as book:
                        self.assertIn(result['resultId'].encode(),book.read('xl/worksheets/sheet1.xml'))
            if kind=='cg':self.assertIn('layout.json',zipfile.ZipFile(io.BytesIO(raw)).namelist())
            if kind=='glb':self.assertEqual(raw[:4],b'glTF')
            if kind=='xlsx':self.assertTrue(zipfile.is_zipfile(io.BytesIO(raw)))
        self.assertEqual(self.call('revision?pid='+pid+'&n=1')['result']['resultId'],saved['resultId'])
        with self.assertRaises(urllib.error.HTTPError):self.call('ai',dict(pid=pid,spec=p,kind='image',payload={}))

    def test_intent_scoped_revision_replay_and_handoff(self):
        from unittest.mock import patch
        p=project('wave',floors=[6000,7000],spans=[9000]*6)
        pid=self.call('new',{'name':p['name']})['id']
        other=self.call('new',{'name':'別案件'})['id']
        def save(n):
            return self.call('save',dict(pid=pid,expectedRevision=n,spec=p))
        old=save(0)
        p['intentPlanVersion']=1
        self.assertEqual(self.call('solve',{'spec':p})['resultId'],old['resultId'])
        self.assertEqual(save(1)['resultId'],old['resultId'])
        draft=self.call('intent-plan',dict(pid=pid,n=2,faceId='A',goal='twoPeaks'))
        draft['approvedEditable']=['moduleLevels']
        p['intentDraft']=draft
        with self.assertRaises(urllib.error.HTTPError):
            self.call('solve',dict(pid=other,spec=p))
        with self.assertRaises(urllib.error.HTTPError):
            self.call('job',dict(pid=pid,n=2,kind='xlsx',args={'approvedOnly':True}))
        candidate=self.call('solve',dict(pid=pid,spec=p))
        self.assertEqual(save(2)['resultId'],candidate['resultId'])
        p['light']={'sky':'dusk'}
        with patch('engine.intent.solve_intent',side_effect=AssertionError('archived selection was recomputed')):
            self.assertEqual(save(3)['resultId'],candidate['resultId'])
        branch=self.call('fork',dict(pid=pid,n=3,name='分岐'))['id']
        archived=self.call('revision?pid='+branch+'&n=1')
        self.assertEqual(archived['result']['pieces'],candidate['pieces'])
        self.assertIsNone(archived['result']['dependencies']['parentRevision'])
        self.assertEqual(self.call('solve',dict(pid=branch,spec=archived['spec'])),archived['result'])
        self.assertEqual(self.call('revision?pid='+pid+'&n=1')['result']['resultId'],old['resultId'])
        p['faces'][0]['spans'][0]+=500
        with self.assertRaises(urllib.error.HTTPError) as stale:
            save(4)
        self.assertEqual(stale.exception.code,422)
        self.assertEqual(self.call('project?pid='+pid)['project']['head'],4)

    def test_design_v2_horizontal_preview_replay_fork_and_source_guards(self):
        from unittest.mock import patch
        from test_intent_design import IntentDesign
        fixture=IntentDesign();p=fixture.fixture();pid=self.call('new',{'name':'横貼 AI'})['id']
        cfg=dict(approved=True,textModel='mock',textUrl='https://example.invalid/text')
        with patch('server.config',return_value=cfg),patch('server.external') as send:
            p.update(externalConsent=True,channelGrants={'text':self.call('pilot-channels',dict(pid=pid))['text']['id']})
            self.call('save',dict(pid=pid,expectedRevision=0,spec=p))
            send.return_value=fixture.proposal(p)
            request=dict(pid=pid,n=1,faceId='E',via='text',designVersion=2)
            answer=self.call('intent-candidates',request);self.assertTrue(answer['candidates'],answer['failures'])
            self.assertEqual(send.call_args.args[1]['task'],'intent-design-v2')
            self.assertEqual(send.call_args.args[1]['mode'],'H')
            chosen=answer['candidates'][0];p['intentDesignV2']=chosen['draft']
            self.assertGreater(len(chosen['result']['intentFacts']['changedPanels']),0)
            self.assertEqual(self.call('project?pid='+pid)['project']['head'],1)
            saved=self.call('save',dict(pid=pid,expectedRevision=1,spec=p));self.assertEqual(saved['resultId'],chosen['result']['resultId'])
            revision=self.call('revision?pid='+pid+'&n=2');self.assertEqual(revision['state'],'draft');self.assertEqual(revision['spec']['mode'],'H')
            self.assertEqual(revision['result']['pieces'],chosen['result']['pieces'])
            with patch('engine.intent_design.solve',side_effect=AssertionError('saved selection recomputed')):
                p['light']={'sky':'dusk'};self.call('save',dict(pid=pid,expectedRevision=2,spec=p))
            branch=self.call('fork',dict(pid=pid,n=2,name='横貼の複製'))['id'];fork=self.call('revision?pid='+branch+'&n=1')
            self.assertNotIn('intentDesignV2',fork['spec']);self.assertEqual(fork['result']['pieces'],chosen['result']['pieces'])
            self.assertEqual(self.call('solve',dict(pid=branch,spec=fork['spec']))['pieces'],chosen['result']['pieces'])
            invalid=dict(p,intentPlanVersion=None)
            with self.assertRaises(urllib.error.HTTPError):self.call('solve',dict(pid=pid,spec=invalid))
            p['faces'][0]['spans'][0]+=100
            with self.assertRaises(urllib.error.HTTPError):self.call('solve',dict(pid=pid,spec=p))

    def test_ai_candidates_preview_save_replay_and_no_silent_fallback(self):
        from unittest.mock import patch
        from test_intent_candidates import IntentCandidates
        fixture=IntentCandidates();p=fixture.setup_design()
        pid=self.call('new',{'name':'候補検証'})['id']
        cfg=dict(approved=True,textModel='mock',textUrl='https://example.invalid/text')
        with patch('server.config',return_value=cfg),patch('server.external') as send:
            p.update(externalConsent=True,channelGrants={'text':self.call('pilot-channels',dict(pid=pid))['text']['id']})
            self.call('save',dict(pid=pid,expectedRevision=0,spec=p))
            request=dict(pid=pid,n=1,faceId='E',via='text')
            send.return_value=fixture.proposal(p)
            result=self.call('intent-candidates',request)
            self.assertEqual(send.call_args.args[1]['intent'],p['intent'])
            self.assertEqual(send.call_args.args[1]['face']['anchors'][0]['kind'],'entrance')
            self.assertEqual(self.call('project?pid='+pid)['project']['head'],1)
            self.assertNotIn('intentDraft',self.call('revision?pid='+pid+'&n=1')['spec'])
            chosen=result['candidates'][0]
            p['intentDraft']=chosen['draft'];p['aiNarrative']=chosen['rationale']
            saved=self.call('save',dict(pid=pid,expectedRevision=1,spec=p))
            self.assertEqual(saved['resultId'],chosen['result']['resultId'])
            self.assertEqual(self.call('revision?pid='+pid+'&n=2')['result']['pieces'],chosen['result']['pieces'])
            send.reset_mock()
            with self.assertRaises(urllib.error.HTTPError):self.call('intent-candidates',request)
            send.assert_not_called()
            send.side_effect=ValueError('fixture timeout')
            with self.assertRaises(urllib.error.HTTPError):self.call('intent-candidates',dict(request,n=2))
            self.assertEqual(self.call('project?pid='+pid)['project']['head'],2)
            send.reset_mock()
            local=self.call('intent-candidates',dict(request,n=2,via='local',goal='entrance'))
            self.assertEqual(local['source'],'local');send.assert_not_called()
            p['externalConsent']=False
            self.call('save',dict(pid=pid,expectedRevision=2,spec=p))
            with self.assertRaises(urllib.error.HTTPError):self.call('intent-candidates',dict(request,n=3))
            send.assert_not_called()

    def test_pilot_external_suggestions_are_bounded_and_require_saved_grant(self):
        from unittest.mock import patch
        record=dict(account='QA',model='mock',endpoint='https://example.invalid/text',contract='fixture',
                    region='test',retention='test',sampleTest='local',expires='2099-01-01')
        cfg=dict(approved=True,textModel='mock',textUrl=record['endpoint'],verifiedChannels={'text':record})
        pid=self.call('new',{'name':'fixture'})['id']
        p=project();p.update(intentPlanVersion=1,externalConsent=True,intent='住宅街と冷蔵物流をつなぐ外装')
        with patch('server.config',return_value=cfg),patch('server.external') as send:
            p['channelGrants']={'text':self.call('pilot-channels',dict(pid=pid))['text']['id']}
            self.call('save',dict(pid=pid,expectedRevision=0,spec=p))
            payload=dict(pid=pid,n=1,faceId='A',goal='twoPeaks',via='text')
            send.return_value={'quietIntervals':[],'peaks':[dict(center=.3,width=.2,strength=.5)]}
            draft=self.call('intent-plan',payload)
            self.assertEqual(draft['approvedEditable'],[])
            self.assertEqual(set(send.call_args.args[1]),{'task','goal','observer','quietIntervals','peaks','intent'})
            self.assertEqual(send.call_args.args[1]['intent'],p['intent'])
            sections={key:'協議案の本文' for key in ('site','client','facade','landscape','review')}
            send.return_value=sections
            book=self.call('design-concept',dict(pid=pid,n=1))
            self.assertEqual(book['sections'],sections)
            self.assertEqual(book['resultId'],self.call('revision?pid='+pid+'&n=1')['result']['resultId'])
            self.assertEqual(send.call_args.args[1]['intent'],p['intent'])
            send.return_value={'mode':'wave'}
            with self.assertRaises(urllib.error.HTTPError):self.call('design-concept',dict(pid=pid,n=1))
            with self.assertRaises(urllib.error.HTTPError):self.call('intent-plan',payload)
            send.reset_mock()
            p['externalConsent']=False
            self.call('save',dict(pid=pid,expectedRevision=1,spec=p))
            for n in (1,2):
                with self.assertRaises(urllib.error.HTTPError):self.call('intent-plan',dict(payload,n=n))
            with self.assertRaises(urllib.error.HTTPError):self.call('design-concept',dict(pid=pid,n=2))
            send.assert_not_called()

    def test_v3_async_multimodal_idempotency_archive_and_cancel(self):
        import base64,struct,zlib
        from copy import deepcopy
        from unittest.mock import patch
        from test_intent_v3 import strategies
        from test_intent_design import IntentDesign
        from engine import intent_runs
        def chunk(kind,data):return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data))
        raw=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',1000,440,8,2,0,0,0))+chunk(b'IDAT',zlib.compress((b'\0'+b'\xee\xee\xee'*1000)*440))+chunk(b'IEND',b'')
        image='data:image/png;base64,'+base64.b64encode(raw).decode()
        p=IntentDesign().fixture();cfg=dict(approved=True,provider='openai',textModel='test-model',token='test-token')
        pid=self.call('new',{'name':'V3 QA'})['id'];other=self.call('new',{'name':'other'})['id']
        calls=[]
        def provider(cfg,body,images,review=False):
            calls.append((body,images,review))
            if review:return dict(reviews=[dict(candidateId=v['candidateId'],reason='視覚比較の説明',caution='現場未確認') for v in body['candidates']])
            time.sleep(.05)
            return dict(interpretation='沿岸・動的',proposals=strategies())
        with patch('server.config',return_value=cfg),patch('engine.intent_multimodal.request',side_effect=provider):
            p.update(externalConsent=True,channelGrants={'text':self.call('pilot-channels',dict(pid=pid))['text']['id']})
            self.call('save',dict(pid=pid,spec=p,expectedRevision=0))
            request=dict(pid=pid,n=1,faceId='E',nonce='unique-test-id',image=image,imageConsent=True)
            first=self.call('intent-run-start',request);again=self.call('intent-run-start',request);self.assertEqual(first['id'],again['id'])
            def wait(key,terminal):
                for _ in range(200):
                    out=self.call('intent-run?pid='+pid+'&id='+key)
                    if out['status'] in terminal:return out
                    time.sleep(.02)
                self.fail('run did not finish')
            run=wait(first['id'],('candidates','failed'));self.assertEqual(run['status'],'candidates',run['error'])
            self.assertEqual(len(run['response']['candidates']),3);self.assertEqual(len(calls),1)
            self.assertEqual(calls[0][1],[image]);self.assertIn('colors',calls[0][0]);self.assertEqual(calls[0][0]['intent'],p['intent'])
            with self.assertRaises(urllib.error.HTTPError):self.call('intent-run?pid='+other+'&id='+first['id'])
            review=dict(pid=pid,id=first['id'],image=image,images=[dict(id=c['candidateId'],image=image) for c in run['response']['candidates']])
            self.call('intent-run-review',review);self.call('intent-run-review',review)
            run=wait(first['id'],('complete','reviewFailed'));self.assertEqual(run['status'],'complete',run['error']);self.assertEqual(len(calls),2)
            self.call('intent-run-stop',dict(pid=pid,id=first['id']))
            candidate=run['response']['candidates'][0]
            p['intentDesignV3']=dict(runId=first['id'],candidateId=candidate['candidateId'],basisHash=first['provenance']['basisHash'])
            self.call('save',dict(pid=pid,spec=p,expectedRevision=1));saved=self.call('revision?pid='+pid+'&n=2')
            self.assertEqual(saved['result']['pieces'],candidate['result']['pieces'])
            self.assertEqual(saved['result']['intentFacts']['visualStatus'],'reviewed')
            with patch('engine.intent_v3.solve',side_effect=AssertionError('must replay archive')):
                p['intentPlanVersion']=None
                self.assertEqual(self.call('solve',dict(pid=pid,spec=p))['resultId'],saved['result']['resultId'])
                p['intentPlanVersion']=1
                self.call('save',dict(pid=pid,spec=p,expectedRevision=2))
                new=self.call('fork',dict(pid=pid,n=2,name='V3 fork'))['id']
                fork=self.call('revision?pid='+new+'&n=1');self.assertNotIn('intentDesignV3',fork['spec'])
                self.assertEqual(self.call('solve',dict(pid=new,spec=fork['spec']))['pieces'],saved['result']['pieces'])
            bad=deepcopy(p);bad['silverHex']='#AABBCC'
            changed=self.call('solve',dict(pid=pid,spec=bad));self.assertEqual(changed['pieces'],saved['result']['pieces']);self.assertEqual(changed['intentFacts']['visualStatus'],'stale')
            bad['faces'][0]['spans'][0]+=500
            with self.assertRaises(urllib.error.HTTPError):self.call('solve',dict(pid=pid,spec=bad))
            # A queued paid request interrupted by a restart is not automatically sent.
            with server.db() as c:
                c.execute("update intent_run set status='queued' where id=?",(first['id'],));intent_runs.setup(c)
                self.assertEqual(intent_runs.read(c,pid,first['id'])['status'],'interrupted')
            self.assertEqual(len(calls),2)
