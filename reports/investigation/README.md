# Load-test investigation (23 Dec 2026)

Real runs made while finding and fixing a server bottleneck. They are kept as a record; the final
results are the `load-*.md` files one folder up.

| Run | Setup | p50 / p95 / p99 | What it showed |
|---|---|---|---|
| 1 | 2 instances (Docker + Nginx), 50 editors, 60 s, load generator on one thread | 403 / 3947 / 6025 ms | Round robin sent every ticket request to one instance and every WebSocket to the other, so all sockets sat on server2. Latency was dominated by the generator itself. |
| 2 | Same, WebSockets split across :8081 / :8082, 30 s | 176 / 599 / 946 ms | The generator's event-loop delay (p50 118 ms, p99 932 ms) matched the latency: the test client was the bottleneck. The generator was moved to worker threads. |
| 3 | Same, generator on 5 worker threads, 30 s | 2366 / 8725 / 10203 ms | Generator healthy (loop p50 16 ms) and now sending the full rate; both servers near one full core. The server was the bottleneck. |
| 4 | One native server (no Docker), 50 editors, 30 s, CPU profile | 2110 / 7659 / 10095 ms | Profile: most busy time in `writev`, one socket write per update per connection (~7,000 writes/s for ~140 edits/s). |
| 5 | Same as 4, after batching fan-out per event-loop turn (`DocManager.flush`) | 15 / 78 / 187 ms | Fix confirmed. |
| 6 | Two native instances (no Docker) sharing Postgres + Redis, 50 editors split across them, 30 s | 13 / 65 / 166 ms | Redis relay between instances is cheap (each instance ~49% CPU). The higher latency of the Docker run (load-2026-12-23T18-15-42) comes from Docker Desktop's VM and networking on this Windows machine. |
