# Load test: local, 2 instances behind Nginx (docker-compose.multi.yml)

Run at 2026-12-23T18:01:13.427Z by `pnpm test:load` (tests/load/run.ts).

## Setup
| | |
|---|---|
| Target | http://localhost:8080 |
| Simulated editors (N) | 50 |
| Typing duration | 60.5 s |
| Typing rate per editor | 1 character every 200–500 ms |
| Load generator | Node v24.18.0, Windows_NT 10.0.26300, Intel(R) Core(TM) Ultra 7 155H × 22 |

## Results
| Metric | Value |
|---|---|
| Edits sent | 4286 |
| Remote updates received (all clients) | 210014 |
| Updates received per second (all clients) | 3470 |
| Edits sent per second | 70.8 |
| Latency samples | 210014 |
| **p50 sync latency** | **403 ms** |
| **p95 sync latency** | **3947 ms** |
| **p99 sync latency** | **6025 ms** |
| Max sync latency | 10337 ms |
| Clients disconnected during run | 0 |
| Characters typed (all clients) | 4286 (edits sent: 4286) |
| Final document length | 5699 characters (XML) |
| **Final consistency check (50 clients + 1 late joiner identical)** | **PASS** |

## Server
CPU is the average over the run; memory is the peak sampled value.

| Instance | CPU | Peak RSS | Peak heap | Samples |
|---|---|---|---|---|
| server1 | 0.4% | 117.0 MB | 24.7 MB | 24 |
| server2 | 70.7% | 153.4 MB | 39.3 MB | 24 |

Latency is measured from the moment an editor makes an edit to the moment another editor applies it, through the servers and Redis.
