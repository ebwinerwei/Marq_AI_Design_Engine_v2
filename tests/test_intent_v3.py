from copy import deepcopy
import io,json,struct,unittest,zipfile
from unittest.mock import patch
from engine import intent_v3 as v3
from engine.layout import solve as baseline
from engine.intent_rules import verify
from engine.formats import glb,xlsx,dxf
import test_intent_design as fixtures


def strategies():
    return [dict(title='構成 '+str(i),rationale='二次元の重心経路を変える提案',background=None,peaks=[],regions=[],
                 path=[dict(x=x,y=y) for x,y in path],pathWidth=.13,pathStrength=.6)
            for i,path in enumerate([[(0,.2),(1,.8)],[(0,.8),(.4,.2),(1,.7)],[(0,.5),(1,.5)],[(.2,0),(.8,1)]])]


class PatternV3(unittest.TestCase):
    def fixture(self,mode='H',pitch=600):return fixtures.IntentDesign().fixture(mode,pitch)
    def response(self,p,base=None,items=None):
        return v3.previews(p,base or baseline(p),1,'E',dict(interpretation='沿岸・動的な外装',proposals=items or strategies()))

    def test_three_structural_choices_from_same_baseline_abc(self):
        for mode,pitch in [('H',600),('H',900),('V',600),('wave',600)]:
            p=self.fixture(mode,pitch);p['locks']={'E/1.1.1':'Silver'};base=baseline(p);before=deepcopy((p,base));out=self.response(p,base)
            self.assertEqual(len(out['candidates']),3,out['failures']);self.assertEqual((p,base),before)
            for c in out['candidates']:
                r=c['result'];verify(p,base,r,'E');self.assertEqual(v3.solve(p,c['draft'],base)['resultId'],r['resultId'])
                self.assertIsNone(r['intentFacts']['limitPercent']);self.assertEqual(r['intentFacts']['areaPolicy']['mode'],'auto')
            for a,b in zip(out['candidates'],out['candidates'][1:]):self.assertTrue(v3.diverse(p,a['result'],b['result'],'E'))

    def test_absent_background_and_explicit_local_silver(self):
        s=strategies()[0];s.update(path=[],pathStrength=0)
        self.assertEqual(v3.target(s,.7,.7,.35),.35)
        s['regions']=[dict(start=.1,end=.3,top=.1,bottom=.3,density=0)]
        self.assertEqual(v3.target(s,.2,.2,.35),0);self.assertEqual(v3.target(s,.2,.8,.35),.35)
        p=self.fixture();p['sequenceH']='0';base=baseline(p)
        # A fully silver visible baseline can still be actively designed.
        for q in base['pieces']:q['finish']='Silver';q['level']=0
        base['faces'][0]['ratio']=0
        out=self.response(p,base);self.assertTrue(out['candidates'],out['failures'])
        self.assertTrue(all(c['result']['intentFacts']['accentMM2']>0 for c in out['candidates']))

    def test_limits_zero_null_and_no_fake_diversity(self):
        p=self.fixture();p['faces'][0]['limit']=0;out=self.response(p)
        self.assertFalse(out['candidates']);self.assertTrue(out['failures'])
        p=self.fixture();p['faces'][0]['limit']=18;out=self.response(p)
        for c in out['candidates']:self.assertLessEqual(c['result']['faces'][0]['ratio'],18)
        p=self.fixture();p['limit']=0;p['faces'][0]['limit']=None;out=self.response(p)
        self.assertTrue(out['candidates']);self.assertTrue(all(c['result']['intentFacts']['limitPercent'] is None for c in out['candidates']))
        p=self.fixture();items=[deepcopy(strategies()[0]) for _ in range(4)]
        for i,s in enumerate(items):s['title']=str(i)
        self.assertEqual(len(self.response(p,items=items)['candidates']),1)
        base=baseline(p);p['locks']={q['panel']:q['finish'] for q in base['pieces']};out=self.response(p)
        self.assertFalse(out['candidates']);self.assertTrue(out['failures'])

    def test_same_area_patterns_and_opposite_spatial_goals(self):
        p=self.fixture();base=baseline(p)
        up=strategies()[0];up.update(background=.08,path=[dict(x=0,y=.15),dict(x=1,y=.15)])
        down=deepcopy(up);down['path']=[dict(x=0,y=.85),dict(x=1,y=.85)]
        a=v3.solve(p,v3.draft(p,base,1,'E',up),base);b=v3.solve(p,v3.draft(p,base,1,'E',down),base)
        self.assertNotEqual(a['intentFacts']['selectedLevels'],b['intentFacts']['selectedLevels'])
        # A5/A6 have equal whole-module area but different spatial half areas.
        from engine.layout import pattern
        bits=pattern(p)['A'];self.assertEqual(sum(bits[5]),sum(bits[6]));self.assertNotEqual(sum(bits[5][:6]),sum(bits[6][:6]))

    def test_non_target_lock_geometry_and_exports(self):
        p=self.fixture();p['faces'].append(dict(id='N',spans=[9000]*6,features=[]));base=baseline(p)
        r=self.response(p,base)['candidates'][0]['result']
        self.assertEqual([q for q in base['pieces'] if q['face']=='N'],[q for q in r['pieces'] if q['face']=='N'])
        self.assertIn(b'AI COLOUR PROPOSAL',dxf(p,r,'draft'))
        with zipfile.ZipFile(io.BytesIO(xlsx(p,r,'draft'))) as z:self.assertIn(r['resultId'].encode(),z.read('xl/worksheets/sheet1.xml'))
        blob=glb(p,r);meta=json.loads(blob[20:20+struct.unpack_from('<I',blob,12)[0]])
        self.assertEqual(meta['extras']['resultId'],r['resultId']);self.assertIn('designProposal',meta['extras'])
        broken=deepcopy(r);broken['pieces'][0]['poly'][0][0]+=1
        with self.assertRaises(ValueError):verify(p,base,broken,'E')

    def test_bad_targets_source_and_explicit_keep(self):
        p=self.fixture();base=baseline(p);d=v3.draft(p,base,1,'E',strategies()[0])
        for key,value in [('background',float('nan')),('pathWidth',0)]:
            bad=deepcopy(d);bad['strategy'][key]=value
            with self.assertRaises(ValueError):v3.solve(p,bad,base)
        p['accentHex']='#CADCF1'
        with self.assertRaises(ValueError):v3.solve(p,d,base)
        d=v3.draft(p,base,1,'E',strategies()[0],dict(mode='keep',tolerance=None))
        with self.assertRaises(ValueError):v3.solve(p,d,base)
