const WIDTH = 800;
const HEIGHT = 600;
const TICK = 50;

interface Keys { up?: boolean; down?: boolean; left?: boolean; right?: boolean; }
interface Player {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  hp: number;
  keys: Keys;
}
interface Bullet { x: number; y: number; vx: number; vy: number; owner: string; dead?: boolean; }

const players = new Map<string, Player>();
const sockets = new Map<WebSocket, string>();
const bullets: Bullet[] = [];

Deno.serve({ port: 8080 }, async (req) => {
  const url = new URL(req.url);
  if (url.pathname === "/ws") {
    const { socket, response } = Deno.upgradeWebSocket(req);
    const id = crypto.randomUUID();
    socket.onopen = () => {
      players.set(id, {
        id,
        x: Math.random() * WIDTH,
        y: Math.random() * HEIGHT,
        vx: 0,
        vy: 0,
        angle: 0,
        hp: 3,
        keys: {},
      });
      sockets.set(socket, id);
      socket.send(JSON.stringify({ type: "init", id }));
    };
    socket.onmessage = (e) => {
      const data = JSON.parse(e.data);
      const p = players.get(id);
      if (!p) return;
      if (data.type === "keys") p.keys = data.keys;
      if (data.type === "shoot") {
        bullets.push({
          x: p.x,
          y: p.y,
          vx: Math.cos(p.angle) * 5,
          vy: Math.sin(p.angle) * 5,
          owner: id,
        });
      }
    };
    socket.onclose = () => {
      players.delete(id);
      sockets.delete(socket);
    };
    return response;
  }
  if (url.pathname === "/" || url.pathname === "/index.html") {
    const file = await Deno.readFile("./public/index.html");
    return new Response(file, { headers: { "content-type": "text/html" } });
  }
  return new Response("Not found", { status: 404 });
});

setInterval(() => {
  for (const p of players.values()) {
    const k = p.keys;
    if (k.left) p.angle -= 0.1;
    if (k.right) p.angle += 0.1;
    if (k.up) {
      p.vx += Math.cos(p.angle) * 0.2;
      p.vy += Math.sin(p.angle) * 0.2;
    }
    p.x = (p.x + p.vx + WIDTH) % WIDTH;
    p.y = (p.y + p.vy + HEIGHT) % HEIGHT;
  }

  for (const b of bullets) {
    b.x = (b.x + b.vx + WIDTH) % WIDTH;
    b.y = (b.y + b.vy + HEIGHT) % HEIGHT;
    for (const p of players.values()) {
      if (p.id !== b.owner && Math.hypot(p.x - b.x, p.y - b.y) < 10) {
        p.hp--;
        if (p.hp <= 0) {
          p.x = Math.random() * WIDTH;
          p.y = Math.random() * HEIGHT;
          p.vx = p.vy = 0;
          p.hp = 3;
        }
        b.dead = true;
      }
    }
  }
  for (let i = bullets.length - 1; i >= 0; i--) if (bullets[i].dead) bullets.splice(i, 1);

  const state = {
    type: "state",
    players: Array.from(players.values()).map((p) => ({
      id: p.id,
      x: p.x,
      y: p.y,
      angle: p.angle,
      hp: p.hp,
    })),
    bullets: bullets.map((b) => ({ x: b.x, y: b.y })),
  };
  const msg = JSON.stringify(state);
  for (const ws of sockets.keys()) {
    try {
      ws.send(msg);
    } catch {
      // ignore
    }
  }
}, TICK);
