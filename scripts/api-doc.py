#!/usr/bin/env python3
"""server/*.ts 에서 경로·권한·입력 스키마를 뽑아 docs/API.md 를 만든다. 실행: python3 scripts/api-doc.py"""
import re, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
D = dict(l.split('|', 1) for l in (root / 'scripts/api-desc.txt').read_text().splitlines() if '|' in l)
names = [('auth', '회원·인증'), ('zalo', '잘로 로그인(CHECK 전문가 앱)'), ('public', '공개 조회'), ('customer', '고객'), ('files', '파일'), ('push', '푸시 알림(CHECK)'), ('partner', '정비소'), ('admin', '관리자'), ('operators', '운영자 지정'), ('check/public', 'CHECK 공개 조회'), ('check/terms', 'CHECK 약관·동의'), ('check/customer', 'CHECK 고객'), ('check/expert', 'CHECK 전문가'), ('check/inspection', 'CHECK 검수·리포트'), ('check/analysis', 'CHECK AI 분석·상담'), ('check/share', 'CHECK PDF·공유'), ('check/showrooms', 'CHECK 쇼룸 관리·통계'), ('check/models3d', 'CHECK 3D 차량 모델'), ('check/consult', 'CHECK 상담'), ('check/ai', 'CHECK AI'), ('check/summary', 'CHECK 현황'), ('check/visits', 'CHECK 방문 현황'), ('check/people', 'CHECK 회원 현황'), ('check/members', 'CHECK 회원·접속'), ('check/stats', 'CHECK 통계'), ('check/after', 'CHECK 문제 제기·후기'), ('check/checklist', 'CHECK 체크리스트'), ('check/payouts', 'CHECK 정산'), ('check/admin', 'CHECK 관리자')]
out = [(root / 'scripts/api-head.md').read_text()]
missing = []
def balanced(s, i):
    n = 0
    for j in range(i, len(s)):
        if s[j] in '({[': n += 1
        if s[j] in ')}]':
            n -= 1
            if n == 0: return s[i:j + 1]
    return s[i:]
for f, title in names:
    s = (root / f'server/{f}.ts').read_text()
    s = s.replace("(P + '", "('/api/check/pro/bookings/:id/inspection").replace('(P,', "('/api/check/pro/bookings/:id/inspection',")
    ms = list(re.finditer(r"app\.(get|post|put|patch|delete)\('([^']+)'", s))
    out.append(f'\n## {title}\n\n| 메서드·경로 | 권한 | 설명 | 입력 |\n|---|---|---|---|')
    for i, m in enumerate(ms):
        body = s[m.start():ms[i + 1].start() if i + 1 < len(ms) else len(s)]
        if m[2].endswith('/content/:kind') and m[1] == 'post' or m[2].endswith('/content/:kind/:id') and m[1] == 'put': who = '운영 관리자'
        elif 'needElevated' in body: who = ('최고 관리자' if "'super_admin')" in body and '...A' not in body.split('needElevated')[1][:20] else '운영 관리자') + ' + 비밀번호 재확인'
        elif f.endswith('admin') or m[2].startswith('/api/admin/'): who = '운영 관리자'
        elif re.search(r'shopOf\(req, true', body): who = '업체 대표'
        elif 'shopOf(' in body or 'approvedShop(' in body: who = '업체 구성원'
        elif re.search(r'\bneed\(req', body): who = '로그인'
        else: who = '공개' if f in ('public', 'auth', 'zalo', 'check/public', 'check/visits') else '로그인'
        if '/shared/:token' in m[2]: who = '링크를 가진 누구나'
        if m[2] == '/api/files/:id' and m[1] == 'get': who = '공개 파일은 누구나, 그 외 당사자'
        if m[2] in ('/api/check/example', '/api/check/3d/:name', '/api/check/showroom-events'): who = '공개'
        if m[2].endswith('/resolve'): who = '운영 관리자. 돈을 바꾸면 비밀번호 재확인'
        if m[2] == '/api/admin/users/:id': who = '운영 관리자(권한 변경은 최고 관리자) + 비밀번호 재확인'
        z = re.search(r'z\.object\(', body)
        inp = balanced(body, z.end() - 1)[1:-1] if z else ''
        inp = re.sub(r'\s+', ' ', inp).replace('|', '\\|')
        key = f'{m[1].upper()} {m[2]}'
        if key not in D: missing.append(key)
        out.append(f"| `{key}` | {who} | {D.get(key, '')} | {'`' + inp + '`' if inp else ''} |")
(root / 'docs/API.md').write_text('\n'.join(out) + '\n')
print('missing:', missing, 'unused:', [k for k in D if not any(k in x for x in out)])
