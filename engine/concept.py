"""Japanese concept statement grounded in one saved facade revision."""
SECTIONS = ('site', 'client', 'facade', 'landscape', 'review')
INSTRUCTIONS = (
    '保存版の設計意図と立面集計を根拠に、稟議・景観協議用の意匠概念書の草案を日本語で執筆する。'
    'site は立地・視点の分析、client は顧客の事業や要望が持つ寓意、facade は配列と色彩への反映、'
    'landscape は周辺景観への配慮と判断根拠、review は稟議の判断事項と要確認事項とする。'
    '各章は当該案件に即した簡潔な段落にする。意図文は設計者の要望として扱う。'
    '確認された計算結果、提案、未確認の条件を区別する。所在地・用途地域・顧客属性・法令適合・承認を創作しない。'
    '資料にない事項は確認が必要な理由を記載する。数量の新規推計をしない。'
)


def request(spec, result):
    return dict(task='facade-concept-v1', instructions=INSTRUCTIONS, sections=list(SECTIONS),
                intent=spec.get('intent',''), mode=spec['mode'], stock=spec['stock'], pitchMM=spec['pitch'],
                findings=result['meaning'], issues=result['issues'],
                faces=[dict(face=f['face'], accentPercent=f['ratio'], panels=f['panels'],
                            widthMM=f['width'], heightMM=f['height']) for f in result['faces']])


def checked(value):
    if not isinstance(value,dict) or set(value)!=set(SECTIONS) or not all(
        isinstance(v,str) and v.strip() and len(v)<=4000 for v in value.values()
    ):
        raise ValueError('意匠概念書の章を取得できませんでした。文字接続先の応答を確認してください')
    return {key:value[key].strip() for key in SECTIONS}
