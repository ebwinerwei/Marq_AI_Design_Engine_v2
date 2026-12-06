from copy import deepcopy
import unittest

from engine import intent_candidates as candidates
from engine.geometry import rect
from engine.intent import anchor_features, solve_intent
from engine.layout import solve
from test_rule_baseline import fixture


class IntentCandidates(unittest.TestCase):
    def setup_design(self, mode='wave'):
        p=fixture();p.update(mode=mode,intentPlanVersion=1,
                            intent='歩道から見たときの圧迫感を抑え、初めて訪れる方にも入口が分かるようにしたい')
        p['faces'][0]['features']=[dict(kind='entrance',poly=rect(23000,11000,3000,3400)),
                                  dict(kind='band',poly=rect(2000,7000,10000,1200))]
        return p

    def proposal(self,p):
        return dict(interpretation='入口を認識しやすく、落ち着いた立面を検討します。',needsEntrance=True,
                    questions=[],proposals=[dict(title='入口と余白',rationale='入口の周囲に余白を集める方針です。',
                    unmet=[],anchorIds=list(anchor_features(p['faces'][0])),
                    quietIntervals=[dict(start=.4,end=.6)],peaks=[dict(center=.2,width=.15,strength=.35)],layerBias=0)])

    def test_context_contains_geometry_constraints_and_original_intent(self):
        p=self.setup_design();p['locks']={'E/1.1.1':'Silver','N/1.1.1':'Silver'}
        base=solve(p);brief=candidates.context(p,base,1,'E')
        self.assertEqual(brief['intent'],p['intent'])
        self.assertEqual(brief['face']['widthMM'],54000)
        self.assertEqual(brief['face']['features'],p['faces'][0]['features'])
        self.assertEqual(brief['face']['anchors'][0]['poly'],p['faces'][0]['features'][0]['poly'])
        self.assertEqual(brief['constraints']['locks'],{'E/1.1.1':'Silver'})
        self.assertIsNone(brief['constraints']['accentLimitPercent'])
        self.assertNotIn('assets',brief)

    def test_preview_immutable_deduplicated_and_replayable(self):
        p=self.setup_design();p['faces'].append(dict(id='N',spans=[9000]*6,features=[]))
        locked=next(q['panel'] for q in solve(p)['pieces'] if q['face']=='E' and q['finish']=='Silver')
        p['locks']={locked:'Silver'};base=solve(p);original=deepcopy((p,base))
        value=self.proposal(p);value['proposals']*=2
        result=candidates.previews(p,base,1,'E',value,'ai')
        self.assertEqual((p,base),original)
        self.assertEqual(len(result['candidates']),1,result)
        self.assertIn('同一',result['failures'][0])
        selected=result['candidates'][0]
        self.assertTrue(selected['result']['intentFacts']['changedPanels'])
        self.assertEqual(selected['result']['resultId'],solve_intent(p,selected['draft'],base)['resultId'])
        self.assertEqual([x for x in selected['result']['pieces'] if x['face']=='N'],[x for x in base['pieces'] if x['face']=='N'])
        self.assertTrue(all(x['finish']=='Silver' for x in selected['result']['pieces'] if x['panel']==locked))
        self.assertEqual([(x['id'],x['poly']) for x in base['pieces']],[(x['id'],x['poly']) for x in selected['result']['pieces']])

    def test_two_different_viable_candidates(self):
        p=self.setup_design();value=self.proposal(p)
        second=deepcopy(value['proposals'][0]);second.update(title='広い強調',quietIntervals=[],peaks=[dict(center=.8,width=.25,strength=.8)])
        value['proposals'].append(second)
        reply=candidates.previews(p,solve(p),1,'E',value,'ai')
        self.assertEqual(len(reply['candidates']),2,reply['failures'])

    def test_missing_entrance_never_uses_center_or_berth(self):
        p=self.setup_design();p['faces'][0]['features']=[dict(kind='berth',number=1,poly=rect(23000,11000,3000,3400))]
        value=self.proposal(p);value['needsEntrance']=False
        result=candidates.previews(p,solve(p),1,'E',value,'ai')
        self.assertTrue(result['needsEntrance']);self.assertFalse(result['candidates'])

    def test_fixed_modes_keep_every_piece(self):
        for mode in ('H','V'):
            p=self.setup_design(mode);base=solve(p)
            result=candidates.previews(p,base,1,'E',self.proposal(p),'ai')['candidates'][0]
            self.assertFalse(result['draft']['approvedEditable'])
            self.assertEqual(result['result']['pieces'],base['pieces'])
            self.assertIn('公式配列',' '.join(result['unmet']))

    def test_bad_ai_fields_and_ranges_rejected(self):
        p=self.setup_design();base=solve(p)
        for key,value in [('anchorIds',['invented']),('layerBias',-1),('quietIntervals',[dict(start=.7,end=.1)]),
                          ('peaks',[dict(center=.5,width=0,strength=.7)]),('mode','H')]:
            response=self.proposal(p);response['proposals'][0][key]=value
            with self.assertRaises(ValueError):candidates.previews(p,base,1,'E',response,'ai')

    def test_conflict_is_explained_without_replacing_design(self):
        p=self.setup_design();p['faces'][0]['limit']=0;p['locks']={'E/1.1.1':'Slate Navy'}
        base=solve(p);before=deepcopy(base)
        response=candidates.previews(p,base,1,'E',self.proposal(p),'ai')
        self.assertFalse(response['candidates']);self.assertTrue(response['failures']);self.assertEqual(base,before)

    def test_local_is_labeled_and_fixed_scope_not_auto_enabled(self):
        p=self.setup_design();p['waveSequence']=[2,3,4]
        self.assertFalse(candidates.editable(p,p['faces'][0])[0])
        p.pop('waveSequence')
        value=candidates.local(p,1,'E','entrance')
        result=candidates.previews(p,solve(p),1,'E',value,'local')
        self.assertEqual(result['source'],'local');self.assertIn('AI解釈は行っていません',result['interpretation'])
