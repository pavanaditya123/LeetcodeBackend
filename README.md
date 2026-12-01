# LeetcodeBackend: Problem Service

The **Problem Service** for a LeetCode-style coding platform. It's the service that will own coding problems: their statements, difficulty, editorials and hidden test cases.

> **Status: foundation in progress.** The service skeleton, data model and observability layer are built. Problem CRUD endpoints are next.

![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6?logo=typescript&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose_9-47a248?logo=mongodb&logoColor=white)
![Zod](https://img.shields.io/badge/Validation-Zod-3e67b1)
![Winston](https://img.shields.io/badge/Logging-Winston-orange)

---

## What's built so far

| Area | What it does |
|---|---|
| **Problem model** | Mongoose schema for problems with typed test cases, field-level validation messages, and a guard that rejects a problem with zero test cases |
| **Query-shaped indexes** | Indexes on `title` and `difficulty`, plus a compound `{ difficulty: 1, createdAt: -1 }` index so "newest Medium problems" is one index scan, not a sort |
| **Request tracing** | Every request gets a UUID correlation ID stored in `AsyncLocalStorage`, so **every log line** for that request carries the same ID without passing it around |
| **Structured logging** | Winston JSON logs to the console and to daily-rotated files (20 MB per file, kept for 14 days) |
| **Validation** | Reusable Zod middleware for request bodies and query params; bad input gets a clean `400` |
| **Typed errors** | `AppError` hierarchy (`400`, `401`, `403`, `404`, `409`, `500`, `501`) plus a catch-all handler, so no stack trace ever leaks to a client |
| **API versioning** | `/api/v1` and `/api/v2` routers mounted side by side |
| **DB lifecycle** | Connection error and disconnect listeners, and a clean Mongo shutdown on `SIGINT` |

## How a request flows

```mermaid
sequenceDiagram
    participant C as Client
    participant M as Correlation middleware
    participant V as Zod validator
    participant H as Route handler
    participant E as Error handlers
    participant L as Winston logger

    C->>M: HTTP request
    M->>M: generate UUID, store in AsyncLocalStorage
    M->>V: next()
    V-->>L: "Validating request body" + correlationId
    alt invalid input
        V-->>C: 400 { success: false, message }
    else valid
        V->>H: next()
        H-->>L: log + correlationId
        H-->>C: 200 response
    end
    H--)E: thrown AppError / unknown error
    E-->>C: typed status code, or a safe 500
```

## Data model

```ts
Problem {
  title:       string   // required, unique, trimmed, max 100 chars
  description: string   // required
  difficulty:  "Easy" | "Medium" | "Hard"   // default "Easy"
  editorial?:  string
  testCases:   { input: string, output: string }[]   // at least 1
  createdAt, updatedAt  // automatic timestamps
}
```

A sample log line (every line carries the request's correlation ID):

```json
{"level":"info","message":"Ping request received","timestamp":"06-07-2026 14:02:11","correlationId":"9b2c4e1a-5f3d-4a8e-b7c1-2d6f0e9a1c34","data":{}}
```

## Run it

```bash
cd Problemservice
npm install
echo "PORT=3001" >> .env
echo "DB_URL=mongodb://localhost:27017/leetcode_problem_db" >> .env
npm run dev
```

```bash
curl http://localhost:3001/api/v1/ping/health   # -> OK
```

You need a running MongoDB. A quick way to start one is `docker run -p 27017:27017 mongo`.

## Project layout

```text
Problemservice/src
├── server.ts                 app wiring: middleware → routers → error handlers
├── config/
│   ├── index.ts              env loading + typed server config
│   ├── db.config.ts          Mongo connection + lifecycle hooks
│   └── logger.config.ts      Winston JSON logger + daily rotation
├── middlewares/
│   ├── correlation.middleware.ts
│   └── error.middleware.ts
├── models/problem.model.ts
├── validators/               reusable Zod middleware + schemas
├── routers/v1, routers/v2    versioned route trees
├── controllers/
└── utils/
    ├── errors/app.error.ts   typed HTTP error classes
    └── helpers/request.helpers.ts   AsyncLocalStorage store
```

## Next up

- [ ] Problem CRUD endpoints (create, get by id, list with difficulty filter and pagination) on top of the existing model and indexes
- [ ] Ship logs to MongoDB as well as files (a TODO in `logger.config.ts`)
- [ ] Tests for the model validators and error handlers
