osu!mania Web Editor - 개인용 웹 배포 패키지

[배포 방식: GitHub Pages]
1. GitHub에서 새 Repository를 만듭니다.
2. 이 압축 파일의 index.html, app.js, .nojekyll, README.txt를 저장소 최상위(root)에 업로드합니다.
3. 저장소 Settings > Pages로 이동합니다.
4. Build and deployment에서 Deploy from a branch를 선택합니다.
5. Branch는 main, Folder는 /(root)를 선택하고 Save를 누릅니다.
6. 잠시 기다리면 https://사용자명.github.io/저장소명/ 주소로 접속할 수 있습니다.

[사용 방식]
- 별도 서버나 회원가입 없이 정적 웹페이지로 실행됩니다.
- 여러 사람이 같은 주소에 접속해도 각자의 브라우저에서 독립적으로 맵을 제작합니다.
- 프로젝트/설정 일부는 브라우저의 로컬 저장소(IndexedDB/localStorage)에 저장됩니다.
- 브라우저 데이터 삭제, 시크릿 모드, 다른 기기/브라우저에서는 저장 데이터가 공유되지 않을 수 있습니다.
- 중요한 맵은 반드시 .osu/.osz로 내보내 별도 백업하세요.
- 음원 파일은 웹사이트에 업로드되는 것이 아니라 각 사용자가 자신의 기기에서 불러옵니다.

[주의]
GitHub Pages 주소를 아는 사람은 누구나 사이트에 접속할 수 있습니다. 비밀번호 보호나 사용자별 계정 기능은 포함되어 있지 않습니다.
