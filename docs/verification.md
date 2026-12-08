# Verification report

Every result below was produced by running the code against a real PostgreSQL server on 2026-12-08. Outputs are copied from the terminal. Response headers that do not matter (`Date`, `ETag`, `Connection`, `Keep-Alive`, `X-Powered-By`) are left out.

## Environment

| Item | Value |
|---|---|
| OS | Windows 11 |
| Node.js / npm | 26.13.0 / 12.2.1 |
| TypeScript | 7 (`strict: true`) |
| Prisma / Prisma Client / `@prisma/adapter-pg` | 7.10.1 (latest stable; `8.0.0-rc.42` is a release candidate and was not used) |
| PostgreSQL | 19.0, a private local cluster: `localhost` only, port 5436 |
| Database | `assignment6_library`, a new database created for this assignment |

**Database isolation.** The PostgreSQL cluster from Assignment 5 (port 5433) was created in a temporary folder and was not running. Another unrelated embedded PostgreSQL on this machine (port 54329) belongs to a different tool. Neither was used or changed. A new cluster was created with `initdb` for this project, with password authentication (`scram-sha-256`) and a random password that is stored only in the git-ignored `.env`. No shared or cloud database was used.

## 1. Prisma and migrations

```text
$ npx prisma validate
The schema at prisma\schema.prisma is valid 🚀

$ npx prisma migrate status
Datasource "db": PostgreSQL database "assignment6_library", schema "public" at "localhost:5436"
1 migration found in prisma/migrations
Database schema is up to date!

$ npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
No difference detected.          (exit code 0)
```

The table that the migration created (`psql \d books`):

```text
 Column    | Type    | Nullable | Default
-----------+---------+----------+-----------------------------------
 id        | integer | not null | nextval('books_id_seq'::regclass)
 title     | text    | not null |
 author    | text    | not null |
 genre     | text    | not null |
 available | boolean | not null |
Indexes:
    "books_pkey" PRIMARY KEY, btree (id)
Check constraints:
    "books_author_not_blank" CHECK (length(btrim(author)) > 0)
    "books_genre_not_blank" CHECK (length(btrim(genre)) > 0)
    "books_title_not_blank" CHECK (length(btrim(title)) > 0)
```

The constraints were tested directly in `psql`, without the API:

```text
INSERT INTO books (title,author,genre,available) VALUES ('   ','A','G',true);
ERROR:  new row for relation "books" violates check constraint "books_title_not_blank"

INSERT INTO books (title,author,genre) VALUES ('T','A','G');
ERROR:  null value in column "available" of relation "books" violates not-null constraint
```

These two failed inserts still used sequence values 5 and 6. PostgreSQL does not roll back sequence values, so the next API book got a later ID. IDs remain unique and increasing.

## 2. TypeScript, build and automated tests

| Command | Result |
|---|---|
| `npm run typecheck` (checks `src/` and `tests/`) | exit 0, no errors |
| `npm run build` | exit 0, output in `dist/` |
| `npm test` (21 integration tests, real PostgreSQL) | **21 passed, 0 failed** (3 runs in a row, all passed) |

```text
ℹ tests 21
ℹ suites 7
ℹ pass 21
ℹ fail 0
```

The tests delete only the rows they create. They never truncate or reset the table. After the run, the database held the same rows as before.

**Fixed during verification:** one test run did not exit after all tests passed. The cause was that `server.close()` waited for keep-alive sockets left open by `fetch`. The test teardown now calls `server.closeAllConnections()` first, and `--test-timeout=30000` makes any future hang fail instead of waiting forever.

## 3. Manual endpoint tests (curl, compiled server `node dist/server.js`)

The database was empty at the start.

| # | Request | Status | Response body |
|---|---|---|---|
| 1 | `GET /health` | 200 | `{"status":"ok"}` |
| 2 | `GET /api/books` | 200 | `[]` |
| 3 | `POST /api/books` `{"title":"  The Hobbit ","author":"J. R. R. Tolkien","genre":"Fantasy","available":true}` | 201, `Location: /api/books/1` | `{"id":1,"title":"The Hobbit","author":"J. R. R. Tolkien","genre":"Fantasy","available":true}` (title trimmed) |
| 4 | `POST /api/books` (Dune) | 201, `Location: /api/books/2` | `{"id":2,"title":"Dune",...}` |
| 5 | `GET /api/books` | 200 | array with books 1 and 2, ordered by id |
| 6 | `GET /api/books/1` | 200 | book 1 |
| 7 | `PATCH /api/books/1` `{"available":false}` | 200 | `{"id":1,"title":"The Hobbit","author":"J. R. R. Tolkien","genre":"Fantasy","available":false}` |
| 8 | `DELETE /api/books/2` | 204 | empty |
| 9 | `GET /api/books/2` | 404 | `{"error":{"message":"Book not found"}}` |
| 10 | `PATCH /api/books/2` | 404 | `{"error":{"message":"Book not found"}}` |
| 11 | `DELETE /api/books/2` (again) | 404 | `{"error":{"message":"Book not found"}}` |
| 12 | `POST` `{"title":"","author":"X","genre":"Y","available":"yes","id":5}` | 400 | `Invalid input` with 3 details: `title` too small, `available` expected boolean, unrecognized key `id` |
| 13 | `POST` with malformed JSON `{"title":` | 400 | `{"error":{"message":"Invalid request"}}` |
| 14 | `PATCH /api/books/1` `{}` | 400 | `Invalid input`, "Provide at least one field to update" |
| 15 | `GET /api/books/abc` | 400 | `Invalid input`, "Expected a positive integer ID" |
| 16 | `GET /api/books/0` | 400 | `Invalid input`, "Too small: expected number to be >0" |
| 17 | `GET /api/books/1.5` | 400 | `Invalid input`, "Expected a positive integer ID" |
| 18 | `GET /api/books/99999999999` | 404 | `{"error":{"message":"Book not found"}}` (valid ID, larger than the INTEGER column; it does not cause a 500) |
| 19 | `GET /nope` | 404 | `{"error":{"message":"Route not found"}}` |

The data was then checked directly in PostgreSQL:

```text
SELECT * FROM books ORDER BY id;
 id |   title    |      author      |  genre  | available
----+------------+------------------+---------+-----------
  1 | The Hobbit | J. R. R. Tolkien | Fantasy | f
```

Book 1 shows the PATCH (`available = f`). Book 2 is gone after the DELETE.

## 4. Data persistence after a server restart

1. With the server running, `POST /api/books` created `{"id":3,"title":"Persistence Check","author":"Restart Tester","genre":"Test","available":true}`. `psql` showed rows 1 and 3.
2. The API server process was stopped. `curl localhost:3000/health` then failed with "connection refused" (curl exit code 7), and port 3000 was no longer listening.
3. A new server process was started (`node --env-file=.env dist/server.js`).
4. After the restart:

```text
GET /api/books
[{"id":1,"title":"The Hobbit","author":"J. R. R. Tolkien","genre":"Fantasy","available":false},
 {"id":3,"title":"Persistence Check","author":"Restart Tester","genre":"Test","available":true}]

GET /api/books/3
{"id":3,"title":"Persistence Check","author":"Restart Tester","genre":"Test","available":true}

POST /api/books {"title":"After Restart",...}
HTTP/1.1 201 Created
Location: /api/books/4
```

**Result:** both books survived the restart, including the PATCH to book 1. The next ID was 4, so the deleted ID 2 was not reused. The in-memory version from Assignment 4 would have returned `[]` and started again at ID 1.

## 5. Database failure handling

PostgreSQL was stopped while the API was still running (`pg_ctl stop -m fast`):

```text
GET /api/books   -> HTTP/1.1 500 Internal Server Error  {"error":{"message":"Internal server error"}}
POST /api/books  -> HTTP/1.1 500 Internal Server Error  {"error":{"message":"Internal server error"}}

server log:
Database error ECONNREFUSED (PrismaClientKnownRequestError)
Database error ECONNREFUSED (PrismaClientKnownRequestError)
```

The client received only the general message. The server log records the error class and code, without the host, user, password or SQL. After PostgreSQL was started again, `GET /api/books` returned `200` with all books, and the API server did not need a restart.

## 6. Postman collection

[`postman/library-api.postman_collection.json`](../postman/library-api.postman_collection.json) contains 17 requests with Postman test scripts. They check status codes, error messages, the `Location` header and title trimming. "Create a book" saves the new ID in the `bookId` variable.

Newman could not be run in this environment (installing it on the fly was not allowed). The collection's requests were therefore replayed in order by [`scripts/replay-postman-collection.mjs`](../scripts/replay-postman-collection.mjs). The script sends each request exactly as defined and compares the status with the one that request's test expects. **It does not run the `pm.test` scripts themselves.** Result: **17/17 requests returned the expected status.** Full table: [postman-replay-output.md](postman-replay-output.md).

To run the full collection with its test scripts, import it into Postman and use **Run collection**, or run `npx newman run postman/library-api.postman_collection.json`.
