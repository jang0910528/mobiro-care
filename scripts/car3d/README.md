# 3D 차량 모델

`sedan.py`가 `web/src/check/showroom/sedan.glb`를 만듭니다. 모양을 모두 직접 계산해서 만들기 때문에 외부 3D 파일의 이용 허락이 필요 없습니다.

```bash
pip install numpy scipy scikit-image fast-simplification
python3 scripts/car3d/sedan.py web/src/check/showroom/sedan.glb
```

다른 모델로 바꿀 때 지킬 것:

- x는 앞, y는 위, z는 차의 오른쪽. 단위는 m, 바퀴가 닿는 바닥이 y=0
- 노드 이름은 `shared/showroom.ts`의 부위 ID와 같게. 여닫는 노드는 원점이 경첩이고 `extras`에 `axis`와 `angle`
- 차체 색을 바꿀 재질의 이름은 `paint`
- 파일은 4.4MB 아래. Vercel이 한 번에 보낼 수 있는 크기가 4.5MB다
- 표시 위치와 카메라는 `web/src/check/showroom/stage.ts`의 `SPOTS`, `VIEWS`

## 촬영 안내 그림

`web/src/check/parts/shots.webp`는 이 차를 19곳에서 찍어 5칸×4줄로 묶은 것이다. 칸의 순서는 `Inspect.tsx`의 `DRAWN`과 같다. `shots.cjs`에 카메라 자리가 있다. `stage.ts`를 묶은 `main.js`, `sedan.glb`, `index.html`을 `$S/guide/`에 두고 실행하면 한 장씩 나온다.
