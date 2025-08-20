📁 리포 구조 (최소)
/ (repo root)
├── README.md
├── server.ts            # Deno 1-파일 서버(HTTP + WebSocket)
└── public/
    └── index.html       # 클라이언트(캔버스, 키입력, WS 연결)

README.md
# WebSocket Space Dogfight (MVP)

초단순 **웹소켓 멀티플레이 우주전** MVP.  
**npm install 없이**, **Deno**만 있으면 실행 가능. 기본 포트는 **8080**.

## 빠른 시작

1) Deno 설치  
- macOS: `brew install deno`  
- Linux: `curl -fsSL https://deno.land/install.sh | sh`  
- Windows: https://deno.land/#installation

2) 서버 실행
```bash
deno run --allow-net --allow-read server.ts


브라우저 열기

http://localhost:8080

새 탭/새 창을 여러 개 열면 멀티플레이 확인 가능

조작

방향키(← ↑ → ↓): 이동

Space: 탄환 발사

충돌 판정: 탄환이 플레이어 사각형과 닿으면 HP 감소

구조

server.ts: HTTP 정적 파일 서빙 + /ws 경로 WebSocket 업그레이드

public/index.html: Canvas 렌더, 입력 처리, WebSocket 동기화

배포 힌트

로컬 그대로 가능

Deno 호스팅(예: Deno Deploy)로 올리면 서버리스처럼 운용 가능

라이선스

MIT


---

# server.ts
```ts
// Deno 표준만 사용. npm 불필요.
// 실행: deno run --allow-net --allow-read server.ts
// 접속: http://localhost:8080

type Vec = { x: number; y: number };
type Player = {
  id: string;
  pos: Vec;
  vel: Vec;
  angle: number;
  hp: number;
  lastActive: number;
};

type Bullet = {
  id: string;
  owner: string;
  pos: Vec;
  vel: Vec;
  ttl: number; // ms
};

const players = new Map<string, Player>();
const bullets = new Map<string, Bullet>();
const sockets = new Map<string, WebSocket>();

// 간단한 난수 ID
const uid = () => Math.random().toString(36).slice(2, 10);

const STATIC_PREFIX = "/public";

// 정적 파일 서빙
async function serveStatic(path: string) {
  const filePath = path === "/" ? "/public/index.html" : path;
  const fullPath = new URL("." + filePath, import.meta.url).pathname;
  try {
    const data = await Deno.readFile(fullPath);
    const ext = fullPath.split(".").pop() || "";
    const type =
      ext === "html" ? "text/html; charset=utf-8" :
      ext === "js"   ? "text/javascript; charset=utf-8" :
      ext === "css"  ? "text/css; charset=utf-8" :
      "application/octet-stream";
    return new Response(data, { headers: { "content-type": type } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

// 게임 상태 브로드캐스트(50ms)
function broadcast() {
  const payload = JSON.stringify({
    type: "state",
    players: Array.from(players.values()).map(p => ({
      id: p.id, x: p.pos.x, y: p.pos.y, angle: p.angle, hp: p.hp
    })),
    bullets: Array.from(bullets.values()).map(b => ({
      id: b.id, x: b.pos.x, y: b.pos.y
    })),
  });
  for (const ws of sockets.values()) {
    try { ws.send(payload); } catch {}
  }
}

// 물리/TTL 업데이트(20ms)
const W = 800, H = 600;
setInterval(() => {
  const now = Date.now();

  // 플레이어 포지션 업데이트
  for (const p of players.values()) {
    p.pos.x += p.vel.x;
    p.pos.y += p.vel.y;
    // 경계 처리
    p.pos.x = Math.max(0, Math.min(W, p.pos.x));
    p.pos.y = Math.max(0, Math.min(H, p.pos.y));
  }

  // 탄환 업데이트 + 충돌
  for (const [id, b] of bullets) {
    b.pos.x += b.vel.x;
    b.pos.y += b.vel.y;
    b.ttl -= 20;
    // 화면 밖 또는 TTL 종료
    if (b.ttl <= 0 || b.pos.x < 0 || b.pos.x > W || b.pos.y < 0 || b.pos.y > H) {
      bullets.delete(id);
      continue;
    }
    // 매우 단순한 사각 충돌
    for (const p of players.values()) {
      if (p.id === b.owner) continue;
      const hit =
        b.pos.x > p.pos.x - 10 && b.pos.x < p.pos.x + 10 &&
        b.pos.y > p.pos.y - 10 && b.pos.y < p.pos.y + 10;
      if (hit) {
        p.hp -= 10;
        bullets.delete(id);
        if (p.hp <= 0) {
          // 리스폰
          p.pos = { x: Math.random() * W, y: Math.random() * H };
          p.hp = 100;
        }
        break;
      }
    }
  }

  // 타임아웃 플레이어 정리(2분 무응답)
  for (const [id, p] of players) {
    if (now - p.lastActive > 120000) {
      players.delete(id);
      sockets.get(id)?.close();
      sockets.delete(id);
    }
  }

  broadcast();
}, 20);

// HTTP + WS 단일 포트(8080)
Deno.serve({ port: 8080 }, async (req) => {
  const { pathname } = new URL(req.url);

  // WebSocket 업그레이드
  if (pathname === "/ws") {
    const { socket, response } = Deno.upgradeWebSocket(req);
    const id = uid();

    // 초기 스폰
    const player: Player = {
      id,
      pos: { x: Math.random() * W, y: Math.random() * H },
      vel: { x: 0, y: 0 },
      angle: 0,
      hp: 100,
      lastActive: Date.now(),
    };
    players.set(id, player);
    sockets.set(id, socket);

    socket.onmessage = (ev) => {
      player.lastActive = Date.now();
      try {
        const data = JSON.parse(ev.data as string);
        if (data.type === "move") {
          // 클라에서 계산한 속도/각도만 반영(초기 MVP: 서버 검증 최소화)
          const { vx, vy, angle } = data;
          player.vel.x = vx;
          player.vel.y = vy;
          player.angle = angle;
        } else if (data.type === "shoot") {
          const bid = uid();
          const speed = 8;
          bullets.set(bid, {
            id: bid,
            owner: id,
            pos: { x: player.pos.x, y: player.pos.y },
            vel: { x: Math.cos(player.angle) * speed, y: Math.sin(player.angle) * speed },
            ttl: 2000,
          });
        }
      } catch {}
    };

    socket.onclose = () => {
      players.delete(id);
      sockets.delete(id);
    };

    return response;
  }

  // 정적 파일
  if (pathname === "/" || pathname.startsWith(STATIC_PREFIX)) {
    return serveStatic(pathname);
  }

  return new Response("Not found", { status: 404 });
});

public/index.html
<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <title>Space Dogfight MVP</title>
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <style>
    html, body { background:#0b0f1a; margin:0; height:100%; color:#cfd8ea; font-family: ui-sans-serif, system-ui; }
    #wrap { display:flex; flex-direction:column; align-items:center; gap:8px; padding:12px; }
    canvas { background:#0f1430; border:1px solid #2a3566; width: min(96vw, 960px); height: auto; }
    .hud { font-size:14px; opacity:.9 }
  </style>
</head>
<body>
  <div id="wrap">
    <div class="hud">←↑→↓ 이동, Space 발사 • 탭/창 여러 개로 멀티 확인</div>
    <canvas id="cv" width="800" height="600"></canvas>
  </div>
  <script>
    const cv = document.getElementById('cv');
    const cx = cv.getContext('2d');

    const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${wsProto}://${location.host}/ws`);

    const state = { players: [], bullets: [] };
    let myAngle = 0;
    let input = { up:false, down:false, left:false, right:false };
    const speed = 3;

    document.addEventListener('keydown', (e) => {
      if (e.code === 'ArrowUp') input.up = true;
      if (e.code === 'ArrowDown') input.down = true;
      if (e.code === 'ArrowLeft') input.left = true;
      if (e.code === 'ArrowRight') input.right = true;
      if (e.code === 'Space') shoot();
    });
    document.addEventListener('keyup', (e) => {
      if (e.code === 'ArrowUp') input.up = false;
      if (e.code === 'ArrowDown') input.down = false;
      if (e.code === 'ArrowLeft') input.left = false;
      if (e.code === 'ArrowRight') input.right = false;
    });
    cv.addEventListener('mousemove', (e) => {
      const r = cv.getBoundingClientRect();
      const mx = (e.clientX - r.left) * (cv.width / r.width);
      const my = (e.clientY - r.top)  * (cv.height / r.height);
      // 내 플레이어 기준 각도 추정(서버 동기 이전 MVP: 화면 중앙 기준)
      const px = cv.width/2, py = cv.height/2;
      myAngle = Math.atan2(my - py, mx - px);
    });

    function shoot(){
      ws.send(JSON.stringify({ type: 'shoot' }));
    }

    function tick(){
      // 로컬에서 속도벡터 계산해서 서버로 전달
      const vx = (input.right - input.left) * speed;
      const vy = (input.down - input.up) * speed;
      ws.send(JSON.stringify({ type: 'move', vx, vy, angle: myAngle }));
    }
    setInterval(tick, 50);

    ws.onmessage = (ev) => {
      const data = JSON.parse(ev.data);
      if (data.type === 'state') {
        state.players = data.players;
        state.bullets = data.bullets;
      }
    };

    function draw(){
      cx.clearRect(0,0,cv.width,cv.height);

      // 별 배경
      cx.fillStyle = '#0f1430';
      cx.fillRect(0,0,cv.width,cv.height);
      cx.fillStyle = '#1b2a66';
      for(let i=0;i<80;i++){
        cx.fillRect((i*73)%cv.width, (i*37)%cv.height, 2, 2);
      }

      // 탄환
      cx.fillStyle = '#f5e663';
      for(const b of state.bullets){
        cx.fillRect(b.x-2, b.y-2, 4, 4);
      }

      // 플레이어(삼각형)
      for(const p of state.players){
        cx.save();
        cx.translate(p.x, p.y);
        cx.rotate(p.angle);
        cx.fillStyle = '#7ad1ff';
        cx.beginPath();
        cx.moveTo(12,0);
        cx.lineTo(-10,-7);
        cx.lineTo(-10,7);
        cx.closePath();
        cx.fill();

        // HP 바
        cx.fillStyle = '#ff6b6b';
        cx.fillRect(-12, -16, Math.max(0, p.hp/100*24), 3);
        cx.restore();
      }

      requestAnimationFrame(draw);
    }
    draw();
  </script>
</body>
</html>
