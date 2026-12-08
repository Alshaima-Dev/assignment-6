# Library Book Management API: PostgreSQL + Prisma

**Core Istanbul: Assignment 6**

This REST API manages a library's books and tracks whether each book is available. It extends the [Assignment 4 API](https://github.com/Alshaima-Dev/assignment-4-backend): the endpoints, request bodies, responses, validation rules and status codes stay the same. The only change is storage. Books used to live in an in-memory `Map` and disappeared on every restart. Now they are stored in **PostgreSQL** through **Prisma ORM**, so they persist.

---

## Contents

1. [Assignment requirements](#assignment-requirements)
2. [Technologies](#technologies)
3. [Architecture](#architecture)
4. [Database: PostgreSQL and Prisma](#database-postgresql-and-prisma)
5. [Setup](#setup)
6. [Environment variables](#environment-variables)
7. [Migration commands](#migration-commands)
8. [npm scripts](#npm-scripts)
9. [API endpoints](#api-endpoints)
10. [Validation and error handling](#validation-and-error-handling)
11. [Test results](#test-results)
12. [Data persistence verification](#data-persistence-verification)
13. [Postman collection](#postman-collection)
14. [AI usage](#ai-usage)

---

## Assignment requirements

| # | Requirement | Status | Where |
|---|---|---|---|
| 1 | **Project setup:** start from Assignment 4 and keep its architecture and API contract | ✅ Done | Same `routes / controllers / services / models / middleware` layout |
| 2 | **PostgreSQL + Prisma:** Book model (`id`, `title`, `author`, `genre`, `available`), constraints, migrations, Prisma Client | ✅ Done | [`prisma/schema.prisma`](prisma/schema.prisma), [`prisma/migrations/`](prisma/migrations) |
| 3 | **Replace in-memory storage:** remove the `Map`, use async Prisma calls and manage the connection | ✅ Done | [`src/services/books.service.ts`](src/services/books.service.ts), [`src/db/prisma.ts`](src/db/prisma.ts) |
| 4 | **All CRUD endpoints** with Prisma | ✅ Done | `GET`, `GET /:id`, `POST`, `PATCH /:id`, `DELETE /:id`, plus `GET /health` |
| 5 | **Validation and error handling:** Zod, central error middleware, invalid IDs, missing books, database errors, no leaked details | ✅ Done | [`src/models/book.ts`](src/models/book.ts), [`src/middleware/error-handler.ts`](src/middleware/error-handler.ts) |
| 6 | **Testing and verification** against a real database, including persistence across a restart | ✅ Done | [`tests/`](tests), [`docs/verification.md`](docs/verification.md), [`postman/`](postman) |

## Technologies

| Technology | Role |
|---|---|
| Node.js (≥ 22.18) and npm | Runtime and package manager |
| Express 5 | Routes and middleware. Express 5 forwards errors from `async` handlers to the error middleware. |
| TypeScript 7 | Strict mode (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), ES modules (`NodeNext`) |
| PostgreSQL 19 | Stores the data. The code works with PostgreSQL 14 or later. |
| Prisma ORM 7.10.1 | Schema, migrations and the type-safe Prisma Client |
| `@prisma/adapter-pg` + `pg` | The PostgreSQL driver adapter used by Prisma 7. It manages a connection pool. |
| Zod 4 | Validates request bodies and IDs |
| tsx | Runs TypeScript in development and in tests |
| `node:test` | Built-in Node test runner for the integration tests |

## Architecture

```text
assignment-6/
├── prisma/
│   ├── schema.prisma                  Book model → "books" table
│   └── migrations/
│       ├── migration_lock.toml
│       └── 20261208165109_init_books/migration.sql
├── prisma.config.ts                   Prisma 7 config: schema path, migrations path, DATABASE_URL
├── src/
│   ├── app.ts                         Express app: JSON parser, /health, /api/books, 404, error handler
│   ├── server.ts                      Connects to the database, starts HTTP, shuts down cleanly
│   ├── db/prisma.ts                   One shared PrismaClient (pg pool), connect/disconnect helpers
│   ├── routes/books.routes.ts         HTTP method + path → controller
│   ├── controllers/books.controller.ts  Validates input, calls the service, sends the response
│   ├── services/books.service.ts      Database operations with Prisma (async)
│   ├── models/book.ts                 Zod schemas and Book types (unchanged from Assignment 4)
│   ├── middleware/error-handler.ts    Central JSON error responses
│   └── generated/prisma/              Prisma Client (generated, not committed)
├── tests/books.api.test.ts            21 integration tests against PostgreSQL
├── postman/library-api.postman_collection.json
├── scripts/replay-postman-collection.mjs
├── docs/verification.md               Actual results of every check
├── .env.example                       Placeholder configuration
└── package.json, tsconfig.json, tsconfig.test.json
```

A request flows through these layers: **Route → Controller → Service → Prisma → PostgreSQL**. The layers are the same as in Assignment 4. Only the service changed, plus the new `db/prisma.ts` module.

**What changed from Assignment 4:**

| File | Change |
|---|---|
| `src/services/books.service.ts` | Removed the `Map` and the `nextBookId` counter. Every function is now `async` and uses Prisma (`findMany`, `findUnique`, `create`, `update`, `deleteMany`). |
| `src/controllers/books.controller.ts` | Handlers are `async` and `await` the service. Validation, responses and status codes are the same. |
| `src/db/prisma.ts` | New. Creates a single PrismaClient with the PostgreSQL adapter. |
| `src/server.ts` | Connects to the database before listening. On `SIGINT`/`SIGTERM` it stops accepting requests and then closes the connection pool. |
| `src/middleware/error-handler.ts` | Database errors become the same `500` response as before, and the log line contains only the Prisma error class and code. |
| `src/app.ts`, `src/routes/*`, `src/models/*` | Unchanged |

**Connection management.** The process uses one `PrismaClient`, which owns a `pg` connection pool, instead of one client per request. `server.ts` calls `connectDatabase()` at startup, so a wrong `DATABASE_URL` stops the server right away with a clear message and no credentials printed. On shutdown it closes the HTTP server first and then calls `prisma.$disconnect()`.

## Database: PostgreSQL and Prisma

### Prisma schema

```prisma
model Book {
  id        Int     @id @default(autoincrement())
  title     String
  author    String
  genre     String
  available Boolean

  @@map("books")
}
```

| Field | Prisma | PostgreSQL | Constraint |
|---|---|---|---|
| `id` | `Int @id @default(autoincrement())` | `SERIAL` (`integer`) | `PRIMARY KEY`, assigned by the database |
| `title` | `String` | `text` | `NOT NULL`, `CHECK (length(btrim(title)) > 0)` |
| `author` | `String` | `text` | `NOT NULL`, `CHECK (length(btrim(author)) > 0)` |
| `genre` | `String` | `text` | `NOT NULL`, `CHECK (length(btrim(genre)) > 0)` |
| `available` | `Boolean` | `boolean` | `NOT NULL`, with no default because the API requires it on create |

**Design decisions**

- **Types stay the same.** The JSON shape is identical to Assignment 4: `id` is a number and the other fields are strings and a boolean. `text` has no length limit, so the database adds no limit that the Zod rules do not have.
- **The database checks the same rules as Zod.** Prisma's schema language cannot express `CHECK` constraints, so the migration was created with `--create-only` and the three "not blank" checks were added by hand. Data inserted outside the API (`psql`, other tools) must follow the same rules.
- **IDs work as before.** IDs start at 1, increase, and are never reused after a delete. A `SERIAL` sequence does this. One small difference: a failed insert still uses up a sequence value, so a gap can appear.
- **IDs larger than the INTEGER range.** The API accepts any safe positive integer as an ID, but the column is a 32-bit `integer`. An ID above 2,147,483,647 cannot exist, so the service returns "not found" for it and does not send it to PostgreSQL. Without this check, the out-of-range value would cause a `500`.
- **Ordering.** `GET /api/books` returns books ordered by `id`, which matches the insertion order of the old `Map`.

### Migration

[`prisma/migrations/20261208165109_init_books/migration.sql`](prisma/migrations/20261208165109_init_books/migration.sql) creates the `books` table and its primary key and adds the three CHECK constraints.

## Setup

### 1. Requirements

- Node.js 22.18 or newer, and npm
- A PostgreSQL server (14 or newer) that you can create a database on

### 2. Create the database

Create a new, empty database for this project. Do not reuse a database that holds other data.

```sh
psql -U postgres -c "CREATE DATABASE assignment6_library ENCODING 'UTF8';"
```

### 3. Configure and install

```sh
cp .env.example .env        # then put your real user, password, host and port in .env
npm install                 # also runs "prisma generate" (postinstall)
```

If your npm blocks install scripts, run `npm run prisma:generate` yourself.

### 4. Apply the migration and start

```sh
npm run prisma:migrate:deploy   # creates the books table
npm run dev                     # development server with reload
# or
npm run build && npm start      # compiled server
```

The server listens on `http://localhost:3000`. Check it with `GET /health`.

## Environment variables

| Variable | Required | Example (placeholder) | Description |
|---|---|---|---|
| `DATABASE_URL` | Yes | `postgresql://YOUR_USER:YOUR_PASSWORD@localhost:5432/assignment6_library?schema=public` | PostgreSQL connection string used by the app, Prisma CLI and the tests |
| `PORT` | No | `3000` | HTTP port |

The npm scripts load `.env` with Node's `--env-file-if-exists`, and `prisma.config.ts` loads it with `process.loadEnvFile`. The `dotenv` package is not needed. `.env` is listed in `.gitignore`, and only [`.env.example`](.env.example), which has placeholder values, is committed.

## Migration commands

| Command | When to use it |
|---|---|
| `npm run prisma:validate` | Checks that `schema.prisma` is valid |
| `npm run prisma:migrate:deploy` | Applies the committed migrations (setup, CI, production) |
| `npm run prisma:migrate:status` | Shows which migrations have been applied |
| `npm run prisma:migrate:dev -- --name <name>` | Development only: creates a new migration after you change the schema |
| `npm run prisma:generate` | Regenerates Prisma Client into `src/generated/prisma` |
| `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | Checks that the database matches the schema (exit 0 means no drift) |
| `npm run prisma:studio` | Opens a browser view of the data |

## npm scripts

| Script | What it does |
|---|---|
| `npm run dev` | Starts the dev server with `tsx watch` |
| `npm run typecheck` | Type-checks `src/` and `tests/` without writing files |
| `npm run build` | Compiles to `dist/` |
| `npm start` | Runs the compiled server |
| `npm test` | Runs the integration tests against the database in `DATABASE_URL` |

## API endpoints

Base URL: `http://localhost:3000`

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/health` | `200` `{"status":"ok"}` | n/a |
| GET | `/api/books` | `200` JSON array (`[]` when empty) | `500` |
| GET | `/api/books/:id` | `200` one book | `400`, `404`, `500` |
| POST | `/api/books` | `201` new book + `Location: /api/books/:id` | `400`, `500` |
| PATCH | `/api/books/:id` | `200` updated book | `400`, `404`, `500` |
| DELETE | `/api/books/:id` | `204`, empty body | `400`, `404`, `500` |

### Examples

**Create a book**

```http
POST /api/books
Content-Type: application/json

{ "title": "The Hobbit", "author": "J. R. R. Tolkien", "genre": "Fantasy", "available": true }
```

```http
HTTP/1.1 201 Created
Location: /api/books/1

{ "id": 1, "title": "The Hobbit", "author": "J. R. R. Tolkien", "genre": "Fantasy", "available": true }
```

**Update a book** (send only the fields to change)

```http
PATCH /api/books/1
Content-Type: application/json

{ "available": false }
```

```http
HTTP/1.1 200 OK

{ "id": 1, "title": "The Hobbit", "author": "J. R. R. Tolkien", "genre": "Fantasy", "available": false }
```

**Other requests**

```sh
curl http://localhost:3000/api/books
curl http://localhost:3000/api/books/1
curl -X DELETE http://localhost:3000/api/books/1      # 204 No Content
```

## Validation and error handling

The validation rules have not changed since Assignment 4:

- **POST** requires all four fields: `title`, `author`, `genre` and `available`.
- **PATCH** requires at least one field and keeps the others as they are.
- `title`, `author` and `genre` are trimmed and must not be blank. `available` must be a JSON boolean.
- Unknown fields, including `id`, are rejected.
- `:id` must be a positive whole number written in digits, so `abc`, `0`, `-1`, `1.5` and `1e3` are rejected.

| Status | When | Body |
|---|---|---|
| `400` | Invalid ID or body (Zod) | `{"error":{"message":"Invalid input","details":[{"path":[...],"message":"..."}]}}` |
| `400` | Malformed JSON | `{"error":{"message":"Invalid request"}}` |
| `404` | Book does not exist | `{"error":{"message":"Book not found"}}` |
| `404` | Unknown route | `{"error":{"message":"Route not found"}}` |
| `500` | Database error (server down, timeout, constraint) or any other unexpected error | `{"error":{"message":"Internal server error"}}` |

**Database errors.** The service returns a "not found" result when a book is missing: `findUnique` returns `null`, `update` raises `P2025` and the service handles it, and `deleteMany` returns a count of 0. The controller then sends a `404`. Other Prisma errors go to the central error handler. It sends the general `500` message to the client and logs only the error class and code, for example `Database error ECONNREFUSED (PrismaClientKnownRequestError)`. SQL, host names and credentials never appear in a response. If the database cannot be reached at startup, the server prints a short message and exits.

## Test results

All results come from real runs against PostgreSQL. Full details are in **[docs/verification.md](docs/verification.md)**.

| Check | Result |
|---|---|
| `npm run typecheck` | ✅ exit 0 |
| `npm run build` | ✅ exit 0 |
| `npx prisma validate` | ✅ "The schema at prisma\schema.prisma is valid" |
| `npx prisma migrate status` | ✅ "1 migration found … Database schema is up to date!" |
| `prisma migrate diff` (database compared with the schema) | ✅ "No difference detected." |
| `npm test`: 21 integration tests | ✅ 21 passed, 0 failed (3 consecutive runs) |
| Manual curl tests of every endpoint and error case | ✅ 19/19 as expected |
| Postman collection requests (replayed) | ✅ 17/17 expected status |
| Database stopped while the API runs | ✅ `500 Internal server error` with no details, and the API recovered without a restart once the database was back |

Actual responses from the manual run:

| Request | Status | Body |
|---|---|---|
| `GET /health` | 200 | `{"status":"ok"}` |
| `POST /api/books` (title `"  The Hobbit "`) | 201, `Location: /api/books/1` | `{"id":1,"title":"The Hobbit","author":"J. R. R. Tolkien","genre":"Fantasy","available":true}` |
| `GET /api/books` | 200 | array of books ordered by `id` |
| `GET /api/books/1` | 200 | book 1 |
| `PATCH /api/books/1` `{"available":false}` | 200 | book 1 with `"available":false` |
| `DELETE /api/books/2` | 204 | empty |
| `GET /api/books/2` after delete | 404 | `{"error":{"message":"Book not found"}}` |
| `POST` with blank title, string `available` and extra `id` | 400 | `Invalid input` with 3 details |
| `POST` with malformed JSON | 400 | `{"error":{"message":"Invalid request"}}` |
| `PATCH /api/books/1` `{}` | 400 | `Invalid input`: "Provide at least one field to update" |
| `GET /api/books/abc` | 400 | `Invalid input`: "Expected a positive integer ID" |
| `GET /api/books/99999999999` | 404 | `Book not found` |

The integration tests in [`tests/books.api.test.ts`](tests/books.api.test.ts) start the real app on a random port and send real HTTP requests. They also read rows straight from PostgreSQL with Prisma to check that creates, updates and deletes really reached the database. They delete only the rows they create and never truncate the table.

## Data persistence verification

1. With the server running, a book was created: `{"id":3,"title":"Persistence Check",...}`. `psql` showed the row in the `books` table.
2. The API process was stopped. Requests to port 3000 then failed with "connection refused".
3. A new server process was started.
4. `GET /api/books` still returned book 1 (with its earlier PATCH) and book 3. `GET /api/books/3` returned the same record.
5. The next `POST` got `id` **4**, so the deleted ID 2 was not reused.

The data survived the restart. The Assignment 4 version would have returned `[]` and restarted IDs at 1. See [docs/verification.md § 4](docs/verification.md#4-data-persistence-after-a-server-restart).

## Postman collection

Import [`postman/library-api.postman_collection.json`](postman/library-api.postman_collection.json) into Postman. It has 17 requests in three folders: Health, CRUD (happy path), and Validation and errors. Each request has test scripts. "Create a book" saves the new ID in `{{bookId}}` for the next requests. Change `{{baseUrl}}` if your server does not run on `http://localhost:3000`. Run the folders in order with **Run collection**.

Newman was not available in the environment where this project was built. To still check the collection, [`scripts/replay-postman-collection.mjs`](scripts/replay-postman-collection.mjs) sends each request in order and compares the status code. All 17 matched ([output](docs/postman-replay-output.md)). That script does not run the Postman `pm.test` scripts.

## AI usage

This assignment was completed with **Claude Code** (Anthropic, model Claude Opus 5.5) as an AI coding assistant. The student set the requirements and the rules, for example: never touch other assignments' code or databases, never commit secrets, and never force-push. The student is responsible for the result.

| Area | What Claude Code did |
|---|---|
| **Environment check** | Found that Assignment 6 did not exist locally and inspected the Assignment 4 code. Found that the Assignment 5 PostgreSQL cluster lived in a temporary folder and was not running. Created a new, localhost-only PostgreSQL 19 cluster and the `assignment6_library` database, so no existing database was used or changed. |
| **Project setup** | Copied Assignment 4 (without `.git`, `node_modules` or `dist`) into a new folder and left the original repository untouched. |
| **Dependency choice** | Checked npm and saw that the `latest` Prisma tag was a release candidate (`8.0.0-rc.42`), so it pinned the stable 7.10.1 release with the `@prisma/adapter-pg` driver adapter that Prisma 7 requires. |
| **Schema and migration** | Wrote the Prisma schema, created the migration with `--create-only`, added the CHECK constraints that Prisma cannot express, applied the migration and confirmed there was no schema drift. |
| **Code changes** | Replaced the in-memory `Map` with async Prisma calls. Added the shared client module, startup connection check and graceful shutdown. Sanitized logging of database errors. Guarded IDs outside the INTEGER range so they return 404 and not 500. |
| **Testing** | Wrote the 21 integration tests, ran manual curl tests, stopped and restarted the server to prove persistence, stopped PostgreSQL to test database-error responses, and checked rows directly in `psql`. |
| **Debugging** | Found an intermittent test-run hang caused by keep-alive sockets during `server.close()`, fixed it, and confirmed three clean runs in a row. |
| **Documentation** | Wrote this README, the verification report and the Postman collection from the actual command output. |

**Limits of the AI work.** Newman could not be run in the build environment, so the Postman test scripts were checked with a request replay script and not with Postman itself (see above). Every result in this repository comes from commands that were actually run. Nothing was estimated or invented.
