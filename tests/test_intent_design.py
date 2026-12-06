from copy import deepcopy
import io,json,struct,unittest,zipfile
from engine import intent_candidates as proposals
from engine.intent import geometry_input
from engine.intent_design import solve,grid,target
from engine.layout import solve as baseline
from engine.geometry import rect,area
from engine.formats import xlsx,glb,dxf
import test_intent_candidates as fixtures


class IntentDesign(unittest.TestCase):
    def fixture(self,mode='H',pitch=600):
        p=fixtures.IntentCandidates().setup_design(mode);p['pitch']=pitch
        p['faces'][0]['spans']=[9000,7200,8000,10000,9000,10800]
        return p

    def proposal(self,p,trend='reduce'):
        v=fixtures.IntentCandidates().proposal(p)
        v['proposals'][0].update(overallTrend=trend,heightRegions=[])
        if trend=='increase':v['proposals'][0].update(quietIntervals=[],peaks=[dict(center=.5,width=.8,strength=.9)])
        return v

    def candidate(self,p,base=None,trend='reduce'):
        base=base or baseline(p)
        response=proposals.design_previews(p,base,1,p['faces'][0]['id'],self.proposal(p,trend),'ai')
        self.assertTrue(response['candidates'],response['failures'])
        return response['candidates'][0]

    def test_abc_direction_geometry_locks_and_window_fragments(self):
        for mode,pitch,kind in [('H',600,'A'),('H',900,'B'),('V',600,'C'),('wave',600,'C')]:
            p=self.fixture(mode,pitch);p['locks']={'E/1.1.1':'Silver'};base=baseline(p);before=deepcopy((p,base))
            chosen=self.candidate(p,base);result=chosen['result'];facts=result['intentFacts']
            self.assertEqual(result['type'],base['type']);self.assertEqual(grid(p,'E',base)[3],kind)
            self.assertEqual((p,base),before)
            self.assertGreater(len(facts['changedPanels']),0);self.assertLess(facts['accentMM2'],facts['baseAccentMM2'])
            self.assertLess(facts['objectiveAfter'],facts['objectiveBefore'])
            self.assertEqual([(q['id'],q['poly'],q['area'],q['hidden']) for q in result['pieces']],[(q['id'],q['poly'],q['area'],q['hidden']) for q in base['pieces']])
            self.assertEqual(result['labels'],base['labels']);self.assertEqual(result['trims'],base['trims'])
            self.assertTrue(all(q['finish']=='Silver' for q in result['pieces'] if q['panel']=='E/1.1.1'))
            for q in result['pieces']:
                if q['panel'] in facts['changedPanels']:self.assertNotIn('P20',q['trace'])
            self.assertEqual(solve(p,chosen['draft'],base)['resultId'],result['resultId'])
        p=self.fixture('V');r=self.candidate(p)['result'];panels={}
        for q in r['pieces']:panels.setdefault(q['panel'],[]).append(q)
        split=[v for v in panels.values() if len(v)>1]
        self.assertTrue(split);self.assertTrue(all(len({q['finish'] for q in pieces})==1 for pieces in split))

    def test_opposite_intents_actual_difference_and_height_regions(self):
        p=self.fixture();low=self.candidate(p);high=self.candidate(p,trend='increase')
        self.assertNotEqual(low['result']['pieces'],high['result']['pieces'])
        self.assertGreater(high['result']['intentFacts']['accentMM2'],high['result']['intentFacts']['baseAccentMM2'])
        v=self.proposal(p);v['proposals'][0]['heightRegions']=[dict(start=0,end=1,top=0,bottom=.5,density=0)]
        response=proposals.design_previews(p,baseline(p),1,'E',v,'ai');self.assertTrue(response['candidates'],response['failures'])
        self.assertTrue(response['candidates'][0]['result']['intentFacts']['heightRegions'])

    def test_height_density_does_not_erase_entrance_peak(self):
        d=dict(quietIntervals=[],peaks=[dict(center=.85,width=.06,strength=.2)],layerBias=0,
               heightRegions=[dict(start=0,end=1,top=0,bottom=1,density=.1)])
        self.assertEqual(target(d,.85,.5),3000);self.assertLess(target(d,.15,.5),1100)
        d['quietIntervals']=[dict(start=.8,end=.9)];self.assertEqual(target(d,.85,.5),0)

    def test_full_group_and_non_target_unchanged_both_scan_directions(self):
        for mode in ('H','V'):
            for scan in ('left','right'):
                p=self.fixture(mode);p['scan']=scan;p['faces'][0]['group']='G'
                width=sum(p['faces'][0]['spans']);p['faces'].append(dict(id='N',group='G',origin=[width,0,0],spans=[10000,7000],features=[]))
                base=baseline(p);result=self.candidate(p,base)['result']
                self.assertEqual([q for q in result['pieces'] if q['face']=='N'],[q for q in base['pieces'] if q['face']=='N'])
                self.assertEqual(geometry_input(p),geometry_input(deepcopy(p)))

    def test_frozen_no_change_and_official_mode(self):
        p=self.fixture();base=baseline(p);v=self.proposal(p)
        response=proposals.design_previews(p,base,1,'E',v,'ai',keep_official=True)
        self.assertFalse(response['candidates']);self.assertTrue(response['canExplore'])
        p['locks']={q['panel']:q['finish'] for q in base['pieces']};base=baseline(p)
        result=proposals.design_previews(p,base,1,'E',v,'ai')
        self.assertFalse(result['candidates']);self.assertTrue(result['failures'])
        p=self.fixture();p['faces'][0]['limit']=0
        v=self.proposal(p,trend='increase');result=proposals.design_previews(p,baseline(p),1,'E',v,'ai')
        self.assertFalse(result['candidates'])

    def test_wave_freeze_and_invalid_plan_rejected(self):
        p=self.fixture('wave');p['waveSequence']=['234565432'];base=baseline(p);v=self.proposal(p)
        result=proposals.design_previews(p,base,1,'E',v,'ai');self.assertTrue(result['canReleaseWave'])
        result=proposals.design_previews(p,base,1,'E',v,'ai',release_wave=True);self.assertTrue(result['candidates'],result['failures'])
        d=result['candidates'][0]['draft']
        for key,value in [('mode','H'),('basisHash','fake'),('anchors',['fake']),('overallTrend','random')]:
            bad=dict(d,**{key:value})
            with self.assertRaises(ValueError):solve(p,bad,base)

    def test_saved_quantities_and_export_provenance(self):
        p=self.fixture();result=self.candidate(p)['result'];facts=result['intentFacts']
        self.assertAlmostEqual(sum(area(q['poly']) for q in result['pieces'] if q['finish']=='Slate Navy'),facts['accentMM2'])
        with zipfile.ZipFile(io.BytesIO(xlsx(p,result,'draft'))) as z:
            self.assertIn('AI配色提案'.encode(),z.read('xl/worksheets/sheet1.xml'))
            self.assertIn(result['resultId'].encode(),z.read('xl/worksheets/sheet1.xml'))
        blob=glb(p,result);length=struct.unpack_from('<I',blob,12)[0];meta=json.loads(blob[20:20+length])
        self.assertEqual(meta['extras']['resultId'],result['resultId']);self.assertIn('designProposal',meta['extras'])
        self.assertIn(b'AI COLOUR PROPOSAL',dxf(p,result,'draft'))

    def test_second_face_keeps_previously_applied_proposal(self):
        p=self.fixture();p['faces'].append(dict(id='N',origin=[54000,0,0],spans=[9000]*6,features=[]))
        first=self.candidate(p)['result'];v=self.proposal(p);v['needsEntrance']=False;v['proposals'][0]['anchorIds']=[]
        p['intent']='静かな外装';second=proposals.design_previews(p,first,2,'N',v,'ai')
        self.assertTrue(second['candidates'],second['failures'])
        self.assertEqual([q for q in first['pieces'] if q['face']=='E'],[q for q in second['candidates'][0]['result']['pieces'] if q['face']=='E'])

    def test_legacy_and_fork_reference_can_generate_new_colours(self):
        from engine.intent import propose,solve_intent
        p=self.fixture('wave');old=baseline(p);draft=propose(p,1,'E','twoPeaks');draft['approvedEditable']=['moduleLevels']
        previous=solve_intent(p,draft,old);p['intentDraft']=draft
        reply=proposals.design_previews(p,previous,2,'E',self.proposal(p),'ai')
        self.assertTrue(reply['candidates'],reply['failures'])
        del p['intentDraft'];p['forkedIntentResult']=previous['resultId']
        reply=proposals.design_previews(p,previous,1,'E',self.proposal(p),'ai')
        self.assertTrue(reply['candidates'],reply['failures'])
        p.pop('forkedIntentResult');p['intentDesignV2']=reply['candidates'][0]['draft']
        with self.assertRaises(ValueError):baseline(p)

    def test_large_frozen_other_group_does_not_consume_search_grid(self):
        p=self.fixture();p['faces'].append(dict(id='N',origin=[54000,0,0],spans=[9000]*30,features=[]))
        base=baseline(p);candidate=self.candidate(p,base)['result']
        self.assertEqual([q for q in base['pieces'] if q['face']=='N'],[q for q in candidate['pieces'] if q['face']=='N'])
