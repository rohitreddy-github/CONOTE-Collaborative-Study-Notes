# Load test: diagnostic

Run at 2026-12-23T18:02:34.797Z by `pnpm test:load` (tests/load/run.ts).

## Setup
| | |
|---|---|
| Target | http://localhost:8080 (WebSockets: ws://localhost:8081, ws://localhost:8082) |
| Simulated editors (N) | 50 |
| Typing duration | 30.5 s |
| Typing rate per editor | 1 character every 200–500 ms |
| Load generator | Node v24.18.0, Windows_NT 10.0.26300, Intel(R) Core(TM) Ultra 7 155H × 22 |

## Results
| Metric | Value |
|---|---|
| Edits sent | 2872 |
| Remote updates received (all clients) | 140728 |
| Updates received per second (all clients) | 4613 |
| Edits sent per second | 94.1 |
| Latency samples | 140728 |
| **p50 sync latency** | **176 ms** |
| **p95 sync latency** | **599 ms** |
| **p99 sync latency** | **946 ms** |
| Max sync latency | 1624 ms |
| Clients disconnected during run | 0 |
| Load generator CPU (one Node thread) | 75% |
| Load generator event-loop delay p50 / p99 / max | 118 / 932 / 1148 ms |
| Characters typed (all clients) | 2872 (edits sent: 2872) |
| Final document length | 4285 characters (XML) |
| **Final consistency check (50 clients + 1 late joiner identical)** | **PASS** |

## Server
CPU is the average over the run; memory is the peak sampled value.

| Instance | CPU | Peak RSS | Peak heap | Samples |
|---|---|---|---|---|
| server1 | 56.2% | 132.5 MB | 31.6 MB | 14 |
| server2 | 45.3% | 155.6 MB | 32.6 MB | 14 |

Latency is measured from the moment an editor makes an edit to the moment another editor applies it, through the servers and Redis.
