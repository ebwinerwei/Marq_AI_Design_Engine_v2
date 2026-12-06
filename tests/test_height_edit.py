import copy,json,unittest,urllib.error
from unittest.mock import patch
from test_engine import project
from engine.geometry import rect,bounds
from engine.layout import solve
from engine.height_edit import catalog,prepare,dimensions
import test_service


def fixture():
    p=project(floors=[7000,6500,6600],spans=[9000]*5)
    p['faces'][0]['features']=[dict(kind='logo',text='Marq',corner='left',poly=rect(1000,800,4000,1500)),dict(kind='band',shift=False,poly=rect(13000,7900,18000,1300)),*[dict(kind='berth',number=i+1,poly=rect(3500+i*9000,16100,4000,4000)) for i in range(4)]]
    return p


def request(p, floors=None, ids=None, para=0):
    return dict(faces=[dict(id=f['face'],floors=floors or [9000]*3,parapet=para,anchors=[dict(index=a['index'],hash=a['hash'],**a['anchor']) for a in f['features']]) for f in catalog(p) if ids is None or f['face'] in ids],releaseLocks=[],acceptBaseline=True,acknowledgeWarnings=True)


class HeightEdit(unittest.TestCase):
    def result(self,p=None,req=None):
        p=p or fixture();return prepare(p,solve(p),req or request(p),'test',1)

    def test_ground_floor_top_coordinates_and_determinism(self):
        p=fixture();before=copy.deepcopy(p);req=request(p);req['faces'][0]['anchors'][1].update(mode='floor',floor=2)
        out=self.result(p,req);self.assertEqual(p,before);self.assertEqual(out,self.result(p,req))
        f=out['spec']['faces'][0]['features']
        self.assertEqual(bounds(f[0]['poly']),(1000,800,5000,2300))
        self.assertEqual(bounds(f[1]['poly']),(13000,12800,31000,14100))
        for feat in f[2:]:self.assertEqual(bounds(feat['poly'])[1::2],(23000,27000))
        self.assertEqual(out['result']['moduleIntegrity']['status'],'passed')
        self.assertTrue(out['canApply']);self.assertNotIn('limit',out['spec'])
        # Height-dependent coordinates consumed by the unchanged 3D pipeline.
        self.assertEqual(27000-bounds(f[2]['poly'])[3],0)
        self.assertEqual(out['result']['faces'][0]['height'],27000)

    def test_raised_door_dragged_offset_and_repeat_height_change(self):
        p=fixture();p['faces'][0]['features'][2]['poly']=rect(3500,14900,4000,4000)
        out=self.result(p);self.assertEqual(out['moves'][2]['newBottom'],1200)
        nextp=out['spec'];nextp['faces'][0]['features'][2]['poly']=rect(3500,21300,4000,4000)
        nextout=prepare(nextp,out['result'],request(nextp,[10000]*3),'test',2)
        self.assertEqual(nextout['moves'][2]['oldBottom'],1700);self.assertEqual(nextout['moves'][2]['newBottom'],1700)

    def test_redistributed_floors_parapet_and_coordinate_mode(self):
        p=fixture();req=request(p,[8000,5500,6600]);req['faces'][0]['anchors'][1].update(mode='floor',floor=2)
        out=self.result(p,req)
        self.assertEqual(out['moves'][1]['deltaY'],-1000);self.assertEqual(out['moves'][2]['deltaY'],0)
        out=self.result(p,request(p,p['floors'],para=500))
        self.assertEqual(out['moves'][0]['deltaY'],0);self.assertEqual(out['moves'][1]['deltaY'],0);self.assertEqual(out['moves'][2]['deltaY'],500)

    def test_clear_only_new_derived_state_and_preserve_photo(self):
        p=fixture();base=solve(p)
        for k in ('intentDraft','intentDesignV2','intentDesignV3','moduleEdits','forkedIntentResult','designConcept','aiNarrative'):p[k]={'old':True}
        p['photo']=dict(background='bg',foreground='fg',final='ai',binding='old',placement={'x':.2})
        original=copy.deepcopy(p);out=prepare(p,base,request(p),'test',1)
        for k in ('intentDraft','intentDesignV2','intentDesignV3','moduleEdits','forkedIntentResult','designConcept','aiNarrative'):self.assertNotIn(k,out['spec'])
        self.assertEqual(p,original)
        self.assertTrue(out['spec']['photo']['heightAIStale']);self.assertTrue(out['spec']['photo']['heightReviewRequired']);self.assertNotIn('binding',out['spec']['photo'])
        for k in ('background','foreground','final','placement'):self.assertEqual(p['photo'][k],out['spec']['photo'][k])

    def test_scope_groups_explicit_ack_and_baseline(self):
        p=fixture();p['faces'].append(dict(id='B',spans=[9000]*5,features=[],origin=[45000,0,0],azimuth=0))
        req=request(p,ids=['A']);req['acknowledgeWarnings']=False
        out=self.result(p,req);self.assertFalse(out['canApply']);self.assertEqual(dimensions(out['spec'])['B']['floors'],p['floors'])
        self.assertTrue(out['warnings']);req['acknowledgeWarnings']=True;self.assertTrue(self.result(p,req)['canApply'])
        req['acceptBaseline']=False;self.assertFalse(self.result(p,req)['canApply'])
        for f in p['faces']:f['group']='G'
        with self.assertRaisesRegex(ValueError,'連続展開'):self.result(p,request(p,ids=['A']))
        self.assertTrue(self.result(p,request(p))['canApply'])

    def test_invalid_floor_bounds_numbers_source_and_imports(self):
        p=fixture();req=request(p,[10000,10100]);req['faces'][0]['anchors'][1].update(mode='floor',floor=3)
        with self.assertRaisesRegex(ValueError,'基準階'):self.result(p,req)
        with self.assertRaisesRegex(ValueError,'範囲外'):self.result(p,request(p,[3000]))
        for value in (float('nan'),0,-2,True):
            with self.assertRaises(ValueError):self.result(p,request(p,[value]))
        req=request(p);req['faces'][0]['anchors'][2]['hash']='bad'
        with self.assertRaisesRegex(ValueError,'元版'):self.result(p,req)
        for key,value in [('surfaceTriangles',[[[0,0],[1,0],[1,1]]]),('outline',[[0,0],[45000,0],[20000,20100],[0,20100]])]:
            q=copy.deepcopy(p);q['faces'][0][key]=value
            with self.assertRaisesRegex(ValueError,'自動変形'):prepare(q,solve(p),request(q),'test',1)
        p['model']={'asset':'mesh'}
        with self.assertRaisesRegex(ValueError,'取込3D'):self.result(p)

    def test_new_overlap_requires_review_and_old_overlay_not_warned(self):
        p=fixture();p['faces'][0]['features']=[dict(kind='opening',poly=rect(0,15000,1000,1000)),dict(kind='entrance',poly=rect(0,8100,1000,1000))]
        req=request(p);req['acknowledgeWarnings']=False
        out=self.result(p,req);self.assertFalse(out['canApply']);self.assertTrue(any('重なり' in v for v in out['warnings']))
        p['faces'][0]['features'][0]['poly']=rect(0,8100,1000,1000)
        p['faces'][0]['features'][0]['heightAnchor']=dict(mode='base',floor=None)
        self.assertFalse(self.result(p)['warnings'])

    def test_locks_require_geometric_correspondence_or_explicit_release(self):
        p=fixture();base=solve(p)
        key=next(q['panel'] for q in base['pieces'] if max(y for x,y in q['poly'])==20100 and not q['hidden'])
        finish=next(q['finish'] for q in base['pieces'] if q['panel']==key)
        p['locks']={key:finish};req=request(p)
        with self.assertRaisesRegex(ValueError,'旧固定板'):self.result(p,req)
        req['releaseLocks']=[key];self.assertEqual(self.result(p,req)['spec']['locks'],{})
        p=fixture();q=next(q for q in solve(p)['pieces'] if max(y for x,y in q['poly'])<=750)
        p['locks']={q['panel']:q['finish']};self.assertEqual(self.result(p)['spec']['locks'],p['locks'])


# Reuse service lifecycle without inheriting all its unrelated test methods.
class HeightService(unittest.TestCase):
    setUpClass=classmethod(test_service.Service.setUpClass.__func__)
    tearDownClass=classmethod(test_service.Service.tearDownClass.__func__)
    call=test_service.Service.call

    def test_source_save_replay_fork_stale_atomicity_and_no_ai(self):
        p=fixture();pid=self.call('new',{'name':'height QA'})['id']
        base=self.call('save',dict(pid=pid,spec=p,expectedRevision=0))
        ctx=dict(pid=pid,n=1,resultId=base['resultId'])
        with patch('server.external',side_effect=AssertionError('unexpected paid call')):
            cat=self.call('height-source',ctx);self.assertEqual(len(cat['faces'][0]['features']),6)
            req=request(p);out=self.call('height-preview',dict(ctx,request=req));self.assertTrue(out['canApply'])
            wrong=copy.deepcopy(out['spec']);wrong['faces'][0]['features'][2]['poly'][0][1]+=1
            with self.assertRaises(urllib.error.HTTPError):self.call('save',dict(pid=pid,spec=wrong,expectedRevision=1))
            self.assertEqual(self.call('project?pid='+pid)['project']['head'],1)
            raw=copy.deepcopy(p);raw['floors']=[9000]*3
            for route in ('solve','save'):
                with self.assertRaises(urllib.error.HTTPError):self.call(route,dict(pid=pid,spec=raw,expectedRevision=1))
            other=self.call('new',{'name':'other'})['id']
            self.call('save',dict(pid=other,spec=p,expectedRevision=0))
            with self.assertRaises(urllib.error.HTTPError):self.call('save',dict(pid=other,spec=out['spec'],expectedRevision=1))
            changed=self.call('save',dict(pid=pid,spec=out['spec'],expectedRevision=1))
            self.assertEqual(changed['resultId'],out['result']['resultId'])
            saved=self.call('revision?pid='+pid+'&n=2');self.assertEqual(saved['spec'],out['spec'])
            self.assertEqual(self.call('solve',dict(pid=pid,spec=saved['spec']))['heightEdit']['state'],'baseline')
            self.call('save',dict(pid=pid,spec=saved['spec'],expectedRevision=2))
            self.assertEqual(self.call('revision?pid='+pid+'&n=1')['spec'],p)
            with self.assertRaises(urllib.error.HTTPError):self.call('height-preview',dict(ctx,request=req))
            # Established new height permits a normal subsequent feature drag.
            edit=copy.deepcopy(saved['spec']);edit['faces'][0]['features'][0]['poly']=rect(1500,800,4000,1500)
            self.call('save',dict(pid=pid,spec=edit,expectedRevision=3))
            fork=self.call('fork',dict(pid=pid,n=4,name='branch'))['id']
            fp=self.call('revision?pid='+fork+'&n=1')
            self.assertEqual(fp['result']['heightEdit']['state'],'baseline')
            self.call('save',dict(pid=fork,spec=fp['spec'],expectedRevision=1))
            # Archived source remains explicitly restorable.
            self.call('save',dict(pid=pid,spec=p,expectedRevision=4))

    def test_unacknowledged_preview_cannot_be_saved(self):
        p=fixture();pid=self.call('new',{'name':'review QA'})['id'];base=self.call('save',dict(pid=pid,spec=p,expectedRevision=0))
        req=request(p);req['acceptBaseline']=False
        out=self.call('height-preview',dict(pid=pid,n=1,resultId=base['resultId'],request=req))
        self.assertFalse(out['canApply'])
        with self.assertRaises(urllib.error.HTTPError):self.call('save',dict(pid=pid,spec=out['spec'],expectedRevision=1))
        self.assertEqual(self.call('project?pid='+pid)['project']['head'],1)

    def test_stale_photo_blocks_gateway_before_external_call(self):
        p=fixture();p['externalConsent']=True;p['photo']={'background':'kept','final':'old','heightReviewRequired':True}
        pid=self.call('new',{'name':'photo review QA'})['id'];self.call('save',dict(pid=pid,spec=p,expectedRevision=0))
        with patch('server.config',return_value={}),patch('server.external') as gateway:
            with self.assertRaises(urllib.error.HTTPError) as fail:
                self.call('ai',dict(pid=pid,n=1,spec=p,kind='image',payload={'composite':'unused'}))
            self.assertIn('Mask',json.loads(fail.exception.read())['error']);gateway.assert_not_called()

    def test_height_result_exports_keep_new_dimensions(self):
        from engine.formats import dxf,glb,xlsx
        import zipfile,io
        p=fixture();out=prepare(p,solve(p),request(p),'test',1)
        self.assertIn(b'27000',dxf(out['spec'],out['result'],'draft'))
        self.assertEqual(glb(out['spec'],out['result'])[:4],b'glTF')
        self.assertTrue(zipfile.is_zipfile(io.BytesIO(xlsx(out['spec'],out['result'],'draft'))))
