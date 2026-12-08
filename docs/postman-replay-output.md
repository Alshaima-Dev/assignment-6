| # | Request | Method and path | Expected | Actual | Result | Response body |
|---|---|---|---|---|---|---|
| 1 | Health check | `GET /health` | 200 | 200 | PASS | `{"status":"ok"}` |
| 2 | Create a book | `POST /api/books` | 201 | 201 | PASS | `{"id":16,"title":"The Hobbit","author":"J. R. R. Tolkien","genre":"Fantasy","available":true}` |
| 3 | List all books | `GET /api/books` | 200 | 200 | PASS | `[{"id":1,"title":"The Hobbit","author":"J. R. R. Tolkien","genre":"Fantasy","available":false},{"id":3,"title":"Persistence Check","author":"Restart Tester","genre":"Test","available":true},{"id":4,"title":"After Restart","author":"Restart Tester","genre":"Test","available":false},{"id":16,"title":"The Hobbit","author":"J. R. R. Tolkien","genre":"Fantasy","available":true}]` |
| 4 | Get one book | `GET /api/books/16` | 200 | 200 | PASS | `{"id":16,"title":"The Hobbit","author":"J. R. R. Tolkien","genre":"Fantasy","available":true}` |
| 5 | Update a book (PATCH) | `PATCH /api/books/16` | 200 | 200 | PASS | `{"id":16,"title":"The Hobbit","author":"J. R. R. Tolkien","genre":"Fantasy","available":false}` |
| 6 | Delete a book | `DELETE /api/books/16` | 204 | 204 | PASS | (empty) |
| 7 | Get the deleted book | `GET /api/books/16` | 404 | 404 | PASS | `{"error":{"message":"Book not found"}}` |
| 8 | POST invalid body | `POST /api/books` | 400 | 400 | PASS | `{"error":{"message":"Invalid input","details":[{"path":["title"],"message":"Too small: expected string to have >=1 characters"},{"path":["available"],"message":"Invalid input: expected boolean, received string"},{"path":[],"message":"Unrecognized key: \"id\""}]}}` |
| 9 | POST malformed JSON | `POST /api/books` | 400 | 400 | PASS | `{"error":{"message":"Invalid request"}}` |
| 10 | PATCH empty body | `PATCH /api/books/1` | 400 | 400 | PASS | `{"error":{"message":"Invalid input","details":[{"path":[],"message":"Provide at least one field to update"}]}}` |
| 11 | PATCH wrong type | `PATCH /api/books/1` | 400 | 400 | PASS | `{"error":{"message":"Invalid input","details":[{"path":["available"],"message":"Invalid input: expected boolean, received string"}]}}` |
| 12 | GET invalid id (abc) | `GET /api/books/abc` | 400 | 400 | PASS | `{"error":{"message":"Invalid input","details":[{"path":[],"message":"Expected a positive integer ID"}]}}` |
| 13 | GET invalid id (0) | `GET /api/books/0` | 400 | 400 | PASS | `{"error":{"message":"Invalid input","details":[{"path":[],"message":"Too small: expected number to be >0"}]}}` |
| 14 | GET nonexistent book | `GET /api/books/999999` | 404 | 404 | PASS | `{"error":{"message":"Book not found"}}` |
| 15 | PATCH nonexistent book | `PATCH /api/books/999999` | 404 | 404 | PASS | `{"error":{"message":"Book not found"}}` |
| 16 | DELETE nonexistent book | `DELETE /api/books/999999` | 404 | 404 | PASS | `{"error":{"message":"Book not found"}}` |
| 17 | Unknown route | `GET /api/unknown` | 404 | 404 | PASS | `{"error":{"message":"Route not found"}}` |

17/17 requests returned the expected status.
