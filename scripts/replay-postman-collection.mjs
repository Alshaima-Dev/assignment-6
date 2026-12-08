// Replays every request in the Postman collection, in order, against a running
// API and checks the HTTP status each request's "Status is N" test expects.
// It is a light stand-in for Newman: it does not run the Postman test scripts,
// but it captures bookId from "Create a book" the same way the collection does.
//
// Usage: node scripts/replay-postman-collection.mjs [baseUrl]

import { readFileSync } from "node:fs";

const collection = JSON.parse(
  readFileSync(new URL("../postman/library-api.postman_collection.json", import.meta.url), "utf8"),
);
const vars = Object.fromEntries(collection.variable.map(({ key, value }) => [key, String(value)]));
if (process.argv[2]) vars.baseUrl = process.argv[2];

const fill = (text) => text.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? "");
const requests = collection.item.flatMap((folder) => folder.item.map((item) => ({ folder: folder.name, ...item })));

let failed = 0;
console.log("| # | Request | Method and path | Expected | Actual | Result | Response body |");
console.log("|---|---|---|---|---|---|---|");

for (const [index, item] of requests.entries()) {
  const { method, url, body, header } = item.request;
  const testLines = item.event[0].script.exec.join("\n");
  const expected = Number(/Status is (\d+)/.exec(testLines)?.[1]);

  const init = { method, headers: Object.fromEntries(header.map(({ key, value }) => [key, value])) };
  if (body) init.body = fill(body.raw);
  const path = fill(url.raw);
  const response = await fetch(path, init);
  const text = await response.text();

  if (item.name === "Create a book" && response.ok) vars.bookId = String(JSON.parse(text).id);

  const ok = response.status === expected;
  if (!ok) failed += 1;
  const shownPath = path.replace(vars.baseUrl, "");
  const shownBody = text === "" ? "(empty)" : `\`${text.replaceAll("|", "\\|")}\``;
  console.log(
    `| ${index + 1} | ${item.name} | \`${method} ${shownPath}\` | ${expected} | ${response.status} | ${ok ? "PASS" : "FAIL"} | ${shownBody} |`,
  );
}

console.log(`\n${requests.length - failed}/${requests.length} requests returned the expected status.`);
process.exitCode = failed === 0 ? 0 : 1;
