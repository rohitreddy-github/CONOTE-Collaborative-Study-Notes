# Load test: native-2-instances

Run at 2026-12-23T18:17:01.377Z with `pnpm test:load` (tests/load/run.ts).

## Setup
| | |
|---|---|
| API | http://localhost:4301 |
| WebSockets | ws://localhost:4301, ws://localhost:4302 (clients assigned round robin) |
| Simulated editors (N) | 50, on one page |
| Typing duration | 30 s |
| Typing rate per editor | 1 character every 200–500 ms |
| Load generator | 5 worker threads × ≤10 editors; Node v24.18.0, Windows_NT 10.0.26300, Intel(R) Core(TM) Ultra 7 155H × 22 |

## Results
| Metric | Value |
|---|---|
| Edits sent | 4182 (139.4 per second) |
| Remote updates applied by clients | 143728 (4791 per second) |
| Latency samples | 204643 |
| **p50 sync latency** | **13 ms** |
| **p95 sync latency** | **65 ms** |
| **p99 sync latency** | **166 ms** |
| Max sync latency | 436 ms |
| Clients disconnected during run | 0 |
| Characters typed (all clients) | 4182 |
| Final document size | 5595 characters of XML |
| **Final consistency check (50 clients + 1 late joiner identical)** | **PASS** |

Load generator health (worst worker): event-loop delay p50 12 ms, p99 46 ms, max 205 ms; generator process CPU 249% (100% = one core).
Measured latency includes this delay, so it is an upper bound for the server's part.

## Server
CPU is the average over the run (100% = one core); memory and connections are the peak sampled values.

| Instance | CPU | Peak RSS | Peak heap | Sockets | Samples |
|---|---|---|---|---|---|
| native1 | 48.9% | 131.3 MB | 36.7 MB | 25 | 32 |

Latency is measured from the moment an editor makes an edit to the moment another editor applies it, through the server.
