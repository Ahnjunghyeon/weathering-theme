# 인용한 설정

pirncedark/windhawk-liquid-glass의 첨부 클론에서 아래 원문 파일을 복사했습니다. 앱은 두 파일에서 모드 ID를 읽고, 탐색기 파일의 theme 및 backgroundTranslucentEffect를 적용합니다. 작업표시줄 설정은 원본의 clickThroughTaskbar를 사용하고 앱 자체의 날씨별 채우기, 반사선, 활성 버튼 설정을 추가합니다. 탐색기 주소 표시줄에도 날씨별 색을 더합니다.

| 원본 | 이 소스 안의 경로 |
|---|---|
| settings/taskbar-styler.json | reference/windhawk-liquid-glass/taskbar-styler.json |
| settings/file-explorer-styler.json | reference/windhawk-liquid-glass/file-explorer-styler.json |
| LICENSE | reference/windhawk-liquid-glass/LICENSE |

Copyright (c) 2026 pirncedark. MIT 허가문 전문은 동봉한 LICENSE를 참고하세요.
[원본 커밋](https://github.com/pirncedark/windhawk-liquid-glass/tree/826c1745e2fea580d3e3c0526e9ef3cb72205e86)


## 구현 참고

- TranslucentTB의 taskbarattributeworker.cpp에서 데스크톱과 최대화 창에 다른 재질을 고르는 동작과 아크릴 요청의 인자를 확인했습니다. 오늘의 하늘의 재질 선택과 대체 동작은 기존 C# 코드에 작성했습니다.
- WindHawk_TaskBarStyler의 WindowGlass 문서에서 반투명과 아크릴을 구분하는 시각적 구성을 참고했습니다.
- minimal-desktop-setup의 Rainmeter 구성은 배치 참고 자료입니다. 앱은 자체 배경 그림과 효과를 사용합니다.

- Windows 10 작업표시줄의 버튼 측정과 배치에는 TaskbarX의 접근 방식을 참고했습니다. 이 앱의 정렬은 자체 C#으로 구현했습니다. [TaskbarX](https://github.com/ChrisAnd1998/TaskbarX)
