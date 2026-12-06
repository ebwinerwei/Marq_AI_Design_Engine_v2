import json
import copy
import math
import struct
import unittest

from engine.appearance import accent_hex, silver_hex, appearance
from engine.formats import glb
from engine.geometry import area, inside, rect
from engine.image_edit import scene_prompt
from engine.intent import revision_dependencies
from engine.layout import solve


def warehouse(points):
    import math
    walls = []
    for i, ((x,z),(X,Z)) in enumerate(zip(points,points[1:]+points[:1])):
        walls.append(dict(id=str(i),spans=[math.hypot(X-x,Z-z)],origin=[x,0,z],
                          azimuth=math.degrees(math.atan2(Z-z,X-x)),features=[]))
    return dict(name='外観検証',mode='H',stock='dry',pitch=750,rules='p18-baseline',
                floors=[6000],faces=walls)


class AppearanceTest(unittest.TestCase):
    def test_concrete_floor_closes_concave_rotated_plan_and_exports(self):
        loop=[(0,0),(20000,0),(20000,10000),(10000,10000),(10000,20000),(0,20000)]
        for angle in (0,37):
            c,s=math.cos(math.radians(angle)),math.sin(math.radians(angle))
            p=warehouse([(x*c-z*s+7000,x*s+z*c-2000) for x,z in loop])
            for face in p['faces']:face['origin'][1]=1200
            # Reverse one wall's direction, then reorder the walls.
            wall=p['faces'][1];a=math.radians(wall['azimuth']);w=sum(wall['spans'])
            wall['origin'][0]+=w*math.cos(a);wall['origin'][2]+=w*math.sin(a);wall['azimuth']+=180
            p['faces'].reverse()
            result=solve(p);original=copy.deepcopy(result)
            slab=appearance(p,result)['floor']
            flat=lambda poly:[[x,z] for x,y,z in poly]
            self.assertAlmostEqual(sum(area(flat(poly)) for poly in slab['top']),300,places=4)
            self.assertAlmostEqual(sum(area(flat(poly)) for poly in slab['bottom']),300,places=4)
            self.assertEqual(len(slab['sides']),6)
            for key,y,sign in [('top',1.2,1),('bottom',1.05,-1)]:
                for poly in slab[key]:
                    self.assertTrue(all(abs(point[1]-y)<1e-9 for point in poly))
                    a,b,c=poly[:3]
                    normal_y=(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2])
                    self.assertGreater(normal_y*sign,0)
            data=glb(p,result);obj=json.loads(data[20:20+struct.unpack_from('<I',data,12)[0]])
            material=next(m for m in obj['materials'] if m['name']=='Concrete floor')
            self.assertEqual(material['pbrMetallicRoughness']['metallicFactor'],0)
            self.assertEqual(material['pbrMetallicRoughness']['roughnessFactor'],.95)
            primitive=next(q for q in obj['meshes'][0]['primitives'] if q['material']==obj['materials'].index(material))
            accessor=obj['accessors'][primitive['attributes']['POSITION']]
            self.assertAlmostEqual(accessor['min'][1],1.05)
            self.assertEqual(accessor['max'][1],1.2)
            self.assertEqual(result,original)  # Appearance does not change facade quantities or IDs.

    def test_floor_independent_of_roof_and_rejects_incomplete_plan(self):
        p=warehouse([(0,0),(24000,0),(24000,12000),(0,12000)])
        p['faces'][0]['outline']=[[0,500],[12000,0],[24000,500],[24000,6000],[0,6000]]
        visual=appearance(p,solve(p))
        self.assertIsNone(visual['roof'])
        self.assertIsNotNone(visual['floor'])
        p['faces'][0]['origin'][1]=500
        self.assertIsNone(appearance(p,solve(p))['floor'])
        p['faces'][0]['origin'][1]=0
        p['faces'].pop()
        self.assertIsNone(appearance(p,solve(p))['floor'])

    def test_entrance_removal_restores_panels_without_touching_other_features(self):
        p=warehouse([(0,0),(24000,0),(24000,12000),(0,12000)])
        p['faces'][0]['features']=[dict(kind='band',poly=rect(3000,1800,8400,1200))]
        original=solve(p)
        p['faces'][0]['features'].append(dict(kind='entrance',poly=rect(15000,4000,3000,2000)))
        added=solve(p)
        self.assertNotEqual(added['pieces'],original['pieces'])
        del p['faces'][0]['features'][-1]
        self.assertEqual(solve(p),original)

    def test_base_color_save_export_and_prompt(self):
        spec=warehouse([(0,0),(24000,0),(24000,12000),(0,12000)])
        original=solve(spec)
        self.assertEqual(silver_hex(spec),'#E0E1E5')
        original_dependencies=revision_dependencies(spec,original,0)
        spec['silverHex']='#d2d3d4'
        self.assertEqual(solve(spec),original)
        self.assertNotEqual(original_dependencies['presentationHash'],revision_dependencies(spec,original,0)['presentationHash'])
        self.assertEqual(silver_hex(spec),'#D2D3D4')
        binary=glb(spec,original)
        document=json.loads(binary[20:20+struct.unpack_from('<I',binary,12)[0]])
        material=next(material for material in document['materials'] if material['name']=='Silver')
        self.assertAlmostEqual(material['pbrMetallicRoughness']['baseColorFactor'][0],((210/255+.055)/1.055)**2.4)
        self.assertIn('#D2D3D4',scene_prompt('dry',{},'day',None,silver_hex(spec)))
        with self.assertRaises(ValueError):silver_hex(dict(silverHex='#bad'))

    def test_roof_follows_closed_outline_and_omits_open_chain(self):
        loop=[(0,0),(20000,0),(20000,10000),(10000,10000),(10000,20000),(0,20000)]
        p=warehouse(loop)
        p['faces'].reverse()
        roof=appearance(p,solve(p))['roof']
        flat=lambda poly:[[x,z] for x,y,z in poly]
        self.assertAlmostEqual(sum(area(flat(poly)) for poly in roof['deck']),300)
        self.assertGreater(len(roof['solar']),10)
        self.assertTrue(all(inside((x*1000,z*1000),loop) for tile in roof['solar'] for x,_,z in tile))
        p['faces'].pop(1)
        self.assertIsNone(appearance(p,solve(p))['roof'])

    def test_opening_geometry_revision_hash_and_export(self):
        p=warehouse([(0,0),(24000,0),(24000,12000),(0,12000)])
        p['faces'][0]['features']=[dict(kind='band',poly=rect(3000,1800,8400,1200))]
        panel=solve(p)['pieces'][0]['panel']
        p['locks']={panel:'Slate Navy'}
        baseline=solve(p)
        p['accentHex']='#cadcf1'
        result=solve(p)
        self.assertEqual(result,baseline)
        before=revision_dependencies(dict(p,accentHex=None),baseline,0)
        after=revision_dependencies(p,result,0)
        self.assertEqual(before['quantityHash'],after['quantityHash'])
        self.assertEqual(before['geometryHash'],after['geometryHash'])
        self.assertNotEqual(before['presentationHash'],after['presentationHash'])
        window=appearance(p,result)['windows'][0]
        self.assertGreater(len(window['glass']),1)
        self.assertAlmostEqual(sum(map(area,window['frame']+window['glass'])),8400*1200)
        self.assertEqual(window['bounds'],[3000,1800,11400,3000])
        binary=glb(p,result)
        size=struct.unpack_from('<I',binary,12)[0]
        obj=json.loads(binary[20:20+size])
        mats={m['name']:m['pbrMetallicRoughness'] for m in obj['materials']}
        self.assertTrue({'Roof','Photovoltaic','Window frame','Window glass'}<=mats.keys())
        for actual,channel in zip(mats['Slate Navy']['baseColorFactor'],[202,220,241]):
            self.assertAlmostEqual(actual,((channel/255+.055)/1.055)**2.4)
        self.assertGreater(mats['Silver']['metallicFactor'],.5)
        self.assertIn('#CADCF1',scene_prompt('dry',{},'day',accent_hex(p)))
        with self.assertRaises(ValueError):accent_hex(dict(accentHex='invalid'))
