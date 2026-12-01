# LeetcodeBackend: Problem Service

The **Problem Service** for a LeetCode-style coding platform. It owns coding problems (statements, difficulty, editorials and hidden test cases) and is built to run as many stateless replicas behind a load balancer.

![ci](https://github.com/pavanaditya123/LeetcodeBackend/actions/workflows/ci.yml/badge.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6?logo=typescript&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose_9-47a248?logo=mongodb&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-cache_+_rate_limit-dc382d?logo=redis&logoColor=white)
![Prometheus](https://img.shields.io/badge/Metrics-Prometheus-e6522c?logo=prometheus&logoColor=white)

---

## Architecture

```mermaid
flowchart LR
    C[Clients] --> N[nginx<br/>load balancer]
    J[Judge service] -.->|/testcases| N
    N --> A1[problem-service #1]
    N --> A2[problem-service #2]
    N --> A3[problem-service #3]
    A1 & A2 & A3 --> R[(Redis<br/>cache + rate limits)]
    A1 & A2 & A3 --> M[(MongoDB)]
    P[Prometheus] -.->|/metrics| A1 & A2 & A3
```

Every instance is stateless. Anything that must be shared (the cache and rate-limit counters) lives in Redis, so you can add replicas without changing code. `docker compose up --build` starts exactly this setup: 3 replicas, nginx, MongoDB and Redis.

## What makes it scale

| Technique | Why it matters |
|---|---|
| **Cursor (keyset) pagination** | Each page is an index range scan that starts after the last item seen, so a deep page costs the same as page 1. Offset pagination (`skip`) would scan and throw away every earlier row. Timestamp ties are broken by `_id`, so no item is ever skipped or shown twice |
| **Indexes shaped like the queries** | `{difficulty, createdAt, _id}` and `{createdAt, _id}` match the list queries exactly. A test asserts that the query plan uses the index and never a collection scan |
| **Read-through cache** | Problems and list pages are cached in Redis (or an in-memory LRU on a single instance). Cache failures fall back to the database and never take the API down |
| **O(1) cache invalidation** | List-page keys include a version number. Any write bumps the version, which invalidates every cached page at once with no key scanning |
| **Lean payloads** | List responses return only the fields a list needs. Hidden test cases never leave the service on public reads; the judge fetches them through a separate endpoint |
| **Shared rate limiting** | Per-client limits are stored in Redis, so they're enforced across all replicas rather than per instance |
| **Bounded connection pools** | `MONGO_POOL_SIZE` per instance, so total connections are pool size × replicas and stay under MongoDB's limit |
| **Graceful shutdown** | On SIGTERM the service stops taking new requests, finishes in-flight ones, then closes MongoDB and Redis, so in-flight requests finish during a rolling deploy. Verified: SIGTERM drains and exits cleanly with code 0 |
| **Load-balancer friendly** | `/health` for liveness, `/ready` that checks MongoDB and Redis, `trust proxy` for real client IPs, and keep-alive timeouts longer than typical load-balancer idle timeouts to avoid 502s |
| **Observability** | Prometheus metrics with latency histograms per route *pattern* (bounded label count). Correlation IDs are accepted from upstream, echoed back, and stamped on every log line |

## Load test

`npm run loadtest` seeds an in-memory MongoDB with **10,000 problems** (20 test cases each), boots the real app, and runs 100 concurrent connections for 10 seconds per scenario:

| Scenario | Cache | Requests/s | p50 | p99 |
|---|---|---:|---:|---:|
| `GET /problems/:id` | off | 3,517 | 21 ms | 56 ms |
| `GET /problems/:id` | **on** | **4,831** | 25 ms | **29 ms** |
| List, Medium, page 1 | off | 2,563 | 32 ms | 76 ms |
| List, Medium, **~3,300 items deep** | off | 2,389 | 33 ms | 77 ms |
| List, Medium, ~3,300 items deep | **on** | 2,891 | 36 ms | **41 ms** |

All runs had 0 errors. Two things to read from this:
- **A deep page costs about the same as page 1**, which is the keyset-pagination win.
- **Caching cuts tail latency roughly in half.**

These numbers are for **one** Node process, with the load generator sharing the same machine. Throughput scales out by adding replicas behind nginx.

## API

| Method | Path | Notes |
|---|---|---|
| `GET` | `/api/v1/problems?difficulty=&limit=&cursor=` | Newest first. `limit` is 1–100 (default 20). Pass back `nextCursor` to get the next page. Sends an `x-cache: HIT\|MISS` header |
| `POST` | `/api/v1/problems` | `201` with a `Location` header. `409` on a duplicate title |
| `GET` | `/api/v1/problems/:id` | Public view: includes `testCaseCount`, never the test cases themselves |
| `GET` | `/api/v1/problems/:id/testcases` | Hidden test cases, for the judge service. Put this behind service-to-service auth at the gateway |
| `PATCH` | `/api/v1/problems/:id` | Partial update, validated |
| `DELETE` | `/api/v1/problems/:id` | `204` |
| `GET` | `/health`, `/ready`, `/metrics` | Liveness, readiness, and Prometheus metrics |

```bash
curl -X POST localhost:8080/api/v1/problems -H 'content-type: application/json' -d '{
  "title": "Two Sum", "description": "Return indices of two numbers adding up to target.",
  "difficulty": "Easy", "testCases": [{ "input": "[2,7,11,15]\n9", "output": "[0,1]" }]
}'

curl 'localhost:8080/api/v1/problems?difficulty=Easy&limit=20'
# { "success": true, "data": { "items": [...], "nextCursor": "MTc4..." } }
```

Invalid input gets a `400` that lists every problem with the request at once:

```json
{ "success": false, "message": "Invalid request body",
  "issues": [{ "path": "title", "message": "String must contain at least 1 character(s)" },
             { "path": "testCases", "message": "At least one test case is required" }] }
```

## Run it

**Full stack** (3 replicas, nginx, MongoDB, Redis):

```bash
cd Problemservice
docker compose up --build
curl localhost:8080/ready
```

**Local development:**

```bash
cd Problemservice
npm install
cp .env.example .env      # needs a MongoDB; REDIS_URL is optional
npm run dev
```

| Script | What it does |
|---|---|
| `npm test` | 11 API tests against a real in-memory MongoDB |
| `npm run loadtest` | the load test above (`SEED`, `CONNECTIONS` and `DURATION` are adjustable) |
| `npm run typecheck` / `npm run build` | strict TypeScript, compiled to `dist/` |

## Tests

These run in CI on every push, against a real MongoDB (`mongodb-memory-server`), not mocks:
- full CRUD, and the `Location` header
- hidden test cases never appearing in public responses
- `409` on a duplicate title, plus validation of bodies, ids, query params and malformed JSON
- walking every page of a filtered list with no gaps or duplicates, even when timestamps tie
- the query plan using the compound index, with no collection scan
- cache HIT/MISS behaviour and invalidation after writes
- correlation-ID propagation, `/health`, `/ready` and `/metrics`
- rate limiting returning `429`, while health checks are never limited

## Project layout

```text
Problemservice/
├── src/
│   ├── app.ts                    app factory (shared by the server, tests and the load test)
│   ├── server.ts                 startup, keep-alive tuning, graceful shutdown
│   ├── config/                   env config, Mongo connection, Winston logger
│   ├── cache/cache.ts            Redis cache + in-memory LRU fallback
│   ├── models/problem.model.ts   schema + query-shaped indexes
│   ├── repositories/             data access, keyset pagination, projections
│   ├── services/                 business logic, caching, invalidation
│   ├── controllers/, routers/    HTTP layer
│   ├── validators/               Zod schemas + validation middleware
│   └── middlewares/              correlation IDs, metrics, errors
├── tests/problems.test.ts
├── scripts/loadtest.ts
├── Dockerfile                    multi-stage, non-root, with a health check
├── docker-compose.yml            3 replicas + nginx + MongoDB + Redis
└── nginx.conf
```

## Next up

- [ ] Service-to-service auth on `/testcases`
- [ ] Submission and judge services that consume this one
- [ ] Ship logs to a central store (Loki or ELK)
