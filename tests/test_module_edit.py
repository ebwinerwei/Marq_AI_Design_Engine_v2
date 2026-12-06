from copy import deepcopy
import json, sqlite3, unittest
from engine import module_integrity as integrity, intent_manual as manual, pattern_adjacency as rhythm
from engine.layout import solve, RULE, calculate_groups, finish_solution
from engine.geometry import rect
from engine.formats import glb, xlsx, dxf
from engine.intent_v3 import previews
from test_intent_v3 import strategies
import server


def fixture(kind='A'):
    return dict(name='module QA',rules='p18-baseline',mode='V' if kind=='C' else 'H',stock='dry',
                pitch=900 if kind=='B' else 750,floors=[7200 if kind=='B' else 9000],
                faces=[dict(id='E',spans=[22500] if kind=='C' else [9000],features=[])])


class ModuleEdit(unittest.TestCase):
    def test_every_standard_bit_and_manual_whole_replacement(self):
        for kind in 'ABC':
            p=fixture(kind);base=solve(p)
            self.assertEqual(integrity.check(p,base)['status'],'passed')
            for n,bits in enumerate(RULE['bits'][kind]):
                value=manual.record(1,base);value['allowIndependent']=True;value['edits']={'E:1.1':n}
                spec,result=manual.prepare(p,base,p,value)
                for q in result['pieces']:
                    row,col,k=map(int,q['panel'].split('/')[1].split('.'))
                    if col==1:self.assertEqual(q['finish']=='Slate Navy',bool(bits[k-1]))
                    else:
                        old=next(x for x in base['pieces'] if x['id']==q['id'])
                        self.assertEqual((q['finish'],q['level'],q['poly']),(old['finish'],old['level'],old['poly']))
                self.assertEqual(result['intentSelections']['E'][0][0],n)
                self.assertEqual(integrity.check(spec,result)['status'],'passed')
                self.assertEqual([(q['id'],q['poly']) for q in base['pieces']],[(q['id'],q['poly']) for q in result['pieces']])
            self.assertTrue(glb(spec,result).startswith(b'glTF'));self.assertTrue(xlsx(spec,result,'draft').startswith(b'PK'));self.assertTrue(dxf(spec,result,'draft'))

    def test_nonstandard_locks_blocked_on_math_ai_and_save_boundary(self):
        for kind in 'ABC':
            p=fixture(kind);bits=([1,1]+[0]*6) if kind=='B' else [1]+[0]*(len(RULE['bits'][kind][0])-1)
            p['locks']={f'E/1.1.{i+1}':('Slate Navy' if bit else 'Silver') for i,bit in enumerate(bits)}
            base=solve(p)
            with self.assertRaisesRegex(ValueError,'標準図块'):server.standard_solve(p)
            p['intentPlanVersion']=1
            out=previews(p,base,1,'E',dict(interpretation='test',proposals=strategies()))
            self.assertFalse(out['candidates'])
            # Explicit release and whole-module normalization retains original archive.
            snapshot=deepcopy((p,base));value=manual.record(1,base);value.update(edits={'E:1.1':3},releaseModules=['E:1.1'],allowIndependent=True)
            spec,result=manual.prepare(p,base,p,value)
            self.assertEqual((p,base),snapshot);self.assertEqual(spec['locks'],{})
            self.assertEqual(integrity.check(spec,result)['status'],'passed')

    def test_wrong_level_trace_and_rule_library_cannot_bypass(self):
        p=fixture();base=solve(p);bad=deepcopy(base);bad['pieces'][0]['finish']='Slate Navy';bad['pieces'][0]['trace']=['P21.logo']
        with self.assertRaises(ValueError):integrity.check(p,bad)
        p['rules']='word-comparison'
        with self.assertRaises(ValueError):server.standard_solve(p)
        p['rules']='p18-baseline';p['mirrorBits']=True
        with self.assertRaises(ValueError):server.standard_solve(p)

    def test_restore_stale_unknown_types_atomic_and_cross_project(self):
        p=fixture();base=solve(p);original=deepcopy((p,base))
        value=manual.record(1,base);value['allowIndependent']=True
        for n in [-1,7,True,1.5,'5']:
            value['edits']={'E:1.1':n}
            with self.assertRaises(ValueError):manual.prepare(p,base,p,value)
        value['edits']={'E:1.1':5};spec,result=manual.prepare(p,base,p,value)
        other=deepcopy(spec);other['faces'][0]['spans'][0]+=100
        with self.assertRaises(ValueError):manual.apply(p,base,other)
        restore=deepcopy(value);restore['edits']={};rs,rr=manual.prepare(p,base,spec,restore)
        self.assertEqual([q['finish'] for q in base['pieces']],[q['finish'] for q in rr['pieces']])
        self.assertEqual((p,base),original)
        c=sqlite3.connect(':memory:');c.row_factory=sqlite3.Row
        c.execute('create table revision(pid,n,spec,result)');c.execute('insert into revision values(?,?,?,?)',('one',1,json.dumps(p),json.dumps(base)))
        with self.assertRaises(ValueError):server.module_source(c,'two',spec)
        self.assertEqual(server.solve_revision(c,{'id':'one'},spec)['resultId'],result['resultId']);c.close()

    def test_window_and_logo_geometry_and_locked_compatibility(self):
        p=fixture('C');p['faces'][0]['features']=[dict(kind='band',poly=rect(2000,3500,9000,1000))]
        base=solve(p);value=manual.record(1,base);value.update(edits={'E:1.1':5},allowIndependent=True)
        spec,result=manual.prepare(p,base,p,value)
        self.assertEqual([(q['id'],q['poly'],q['area']) for q in base['pieces']],[(q['id'],q['poly'],q['area']) for q in result['pieces']])
        groups={}
        for q in result['pieces']:groups.setdefault(q['panel'],set()).add(q['finish'])
        self.assertTrue(all(len(v)==1 for v in groups.values()))
        p=fixture();p['locks']={'E/1.1.1':'Silver'};base=solve(p)
        value=manual.record(1,base);value.update(edits={'E:1.1':6},allowIndependent=True)
        with self.assertRaisesRegex(ValueError,'固定条件'):manual.prepare(p,base,p,value)

    def test_cross_face_shared_module_is_one_change(self):
        p=fixture('C');p['faces']=[dict(id='E',group='G',spans=[5000],features=[]),dict(id='N',group='G',origin=[5000,0,0],spans=[17500],features=[])]
        base=solve(p);value=manual.record(1,base);value.update(edits={'E:1.1':5},allowIndependent=True)
        spec,result=manual.prepare(p,base,p,value)
        selected=[q for q in result['pieces'] if '.1.' in q['panel']]
        self.assertEqual({q['face'] for q in selected},{'E','N'});self.assertTrue(all(q['level']==5 for q in selected))

    def test_real_continuity_different_levels_hole_and_same_neighbors(self):
        p=fixture();p['faces'][0]['spans']=[9000,9000]
        def build(matrix):
            r=finish_solution(p,deepcopy(calculate_groups(p,0,{'E':matrix})));r['intentSelections']={'E':matrix};return r
        r=build([[2,4,2,0]])
        self.assertIn('longLine',{i['kind'] for i in rhythm.diagnose(p,r)['issues']})
        p['faces'][0]['features']=[dict(kind='opening',poly=rect(4800,0,3000,9000))]
        r=build([[2,4,2,0]])
        self.assertNotIn('longLine',{i['kind'] for i in rhythm.diagnose(p,r)['issues']})
        r=build([[2,2,0,0]])
        self.assertIn('sameHorizontal',{i['kind'] for i in rhythm.diagnose(p,r)['issues']})

    def test_vertical_plateau_allowed_but_repeated_layers_rejected(self):
        p=fixture('C');p['faces'][0]['spans']=[33750];p['floors']=[9000,9000]
        m=[[5,5,5],[3,2,3]];r=finish_solution(p,deepcopy(calculate_groups(p,0,{'E':m})));r['intentSelections']={'E':m}
        self.assertFalse(rhythm.diagnose(p,r)['issues'])
        m[1][1]=5;r=finish_solution(p,deepcopy(calculate_groups(p,0,{'E':m})));r['intentSelections']={'E':m}
        self.assertIn('sameLayer',{i['kind'] for i in rhythm.diagnose(p,r)['issues']})

    def test_right_scan_clipped_end_tenant_band_and_cold_storage(self):
        for kind in 'ABC':
            p=fixture(kind);p.update(scan='right',stock='cs',tenantTop=True)
            p['floors']=[9000,9000];p['faces'][0]['spans']=[13000,9500]
            base=server.standard_solve(p);m,cells=integrity.geometry(p,base)
            self.assertTrue(all(c['level']==0 for c in cells if c['row']==0))
            target=next(c for c in cells if c['row']==1 and c['col']==0)
            value=manual.record(1,base);value.update(edits={target['id']:5},allowIndependent=True)
            spec,result=manual.prepare(p,base,p,value)
            self.assertEqual(integrity.check(spec,result)['status'],'passed')
            self.assertEqual([(q['id'],q['poly']) for q in base['pieces']],[(q['id'],q['poly']) for q in result['pieces']])
            self.assertTrue(any(q['finish']=='White' for q in result['pieces']))

    def test_new_v3_checks_and_old_task_binding(self):
        from test_intent_v3 import PatternV3
        from engine import intent_v3 as v3
        from engine.intent import geometry_input
        from engine.layout import digest
        p=PatternV3().fixture('H',750);base=solve(p)
        legacy=digest([geometry_input(p),p.get('accentHex'),p.get('silverHex'),p.get('intent','')])
        self.assertEqual(v3.binding(p),legacy)
        response=previews(p,base,1,'E',dict(interpretation='dynamic',proposals=strategies()))
        self.assertEqual(len(response['candidates']),3,response['failures'])
        for c in response['candidates']:
            self.assertEqual(c['result']['moduleIntegrity']['status'],'passed')
            self.assertEqual(rhythm.diagnose(p,c['result'],'E')['issues'],[])
        p['patternPolicy']=dict(version=1,maxHorizontalModules=3)
        self.assertNotEqual(v3.binding(p),legacy)


class ModuleEndpoints(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import test_service as service
        service.Service.setUpClass.__func__(cls)
    @classmethod
    def tearDownClass(cls):
        import test_service as service
        service.Service.tearDownClass.__func__(cls)
    def call(self,*args,**kwargs):
        import test_service as service
        return service.Service.call(self,*args,**kwargs)

    def test_atomic_validation_replay_fork_and_cross_project(self):
        import urllib.error
        p=fixture();pid=self.call('new',dict(name=p['name']))['id']
        self.call('save',dict(pid=pid,spec=p,expectedRevision=0))
        base=self.call('revision?pid='+pid+'&n=1')['result']
        cat=self.call('modules',dict(pid=pid,n=1,spec=p,resultId=base['resultId']))
        self.assertEqual(len(cat['bits']['A']),7)
        value=cat['record'];value.update(allowIndependent=True,edits={'E:1.1':5})
        out=self.call('module-preview',dict(pid=pid,n=1,spec=p,record=value))
        self.assertEqual(self.call('project?pid='+pid)['project']['head'],1,'preview cannot save')
        for invalid in [dict(value,edits={'E:1.1':7}),dict(value,edits={'E:1.1':5,'E:1.2':5})]:
            with self.assertRaises(urllib.error.HTTPError) as error:self.call('module-preview',dict(pid=pid,n=1,spec=p,record=invalid))
            error.exception.close()
        bad=deepcopy(p);bad['locks']={'E/1.1.1':'Slate Navy'}
        with self.assertRaises(urllib.error.HTTPError) as error:self.call('save',dict(pid=pid,spec=bad,expectedRevision=1))
        error.exception.close()
        self.assertEqual(self.call('project?pid='+pid)['project']['head'],1)
        saved=self.call('save',dict(pid=pid,spec=out['spec'],expectedRevision=1))
        self.assertEqual(saved['resultId'],out['result']['resultId'])
        other=self.call('new',dict(name='other'))['id']
        with self.assertRaises(urllib.error.HTTPError) as error:self.call('solve',dict(pid=other,spec=out['spec']))
        error.exception.close()
        branch=self.call('fork',dict(pid=pid,n=2,name='copy'))['id']
        reopened=self.call('revision?pid='+branch+'&n=1')
        self.assertEqual(reopened['result']['pieces'],out['result']['pieces'])
        self.assertEqual(self.call('solve',dict(pid=branch,spec=reopened['spec']))['pieces'],out['result']['pieces'])
        self.assertEqual(self.call('revision?pid='+pid+'&n=1')['result']['pieces'],base['pieces'])


if __name__=='__main__':unittest.main()
