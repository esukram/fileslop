import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, writeFile } from "node:fs/promises";
import { type ClientRequest, type IncomingMessage, request } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createApp } from "../src/app.ts";
import { FileIndex } from "../src/file-index.ts";
import { newFileId } from "../src/id.ts";
import { issueKey, KeyStore } from "../src/keys.ts";
import { type ObjectStore, StorageError } from "../src/store.ts";

const [A, B, C] = [1, 2, 3].map((n) => newFileId(new Uint8Array(18).fill(n))) as [
  string,
  string,
  string,
];

/** Returns the given ids in sequence. */
const ids =
  (...list: string[]) =>
  (): string =>
    list.shift() ?? assert.fail("newId was called too often");

/** Store that records each PUT and returns the next result, "created" by default. */
function fakeStore(...results: ("created" | "exists")[]): ObjectStore & { keys: string[] } {
  const keys: string[] = [];
  return {
    keys,
    put: (key) => {
      keys.push(key);
      return Promise.resolve(results.shift() ?? "created");
    },
    get: () => Promise.resolve(null),
    head: () => Promise.resolve(null),
  };
}

async function start(
  t: TestContext,
  store: ObjectStore,
  newId: () => string,
  indexLines = "",
  maxConcurrentUploads = 4,
) {
  const dir = await mkdtemp(join(tmpdir(), "fileslop-"));
  const token = await issueKey(join(dir, "keys.txt"), "alice");
  await writeFile(join(dir, "index.jsonl"), indexLines);
  const index = await FileIndex.open(join(dir, "index.jsonl"));
  const keys = new KeyStore(join(dir, "keys.txt"));
  const server = createApp({
    publicUrl: new URL("https://files.example.org/fileslop/"),
    baseDir: "fileslop",
    maxUploadBytes: 1024,
    maxConcurrentUploads,
    store,
    keys,
    index,
    newId,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/fileslop/`;
  const headers = (filename: string) => ({
    authorization: `Bearer ${token}`,
    "content-type": "text/plain",
    "x-fs-filename": filename,
  });
  const upload = async (filename: string) => {
    const res = await fetch(url, { method: "POST", headers: headers(filename), body: "x" });
    return {
      status: res.status,
      headers: res.headers,
      body: (await res.json()) as { id?: string; error?: string; message?: string },
    };
  };
  /** Starts an upload that sends only a part of its body. */
  const partialUpload = (): ClientRequest => {
    const req = request(url, {
      method: "POST",
      headers: { ...headers("partial.txt"), "content-length": 10 },
    });
    req.on("error", () => undefined); // The test destroys the request.
    t.after(() => req.destroy()); // An open request keeps the server and the test process alive.
    req.write("x");
    return req;
  };
  return { index, keys, server, url, upload, partialUpload };
}

test("an id in the index gets a new id", async (t) => {
  const store = fakeStore();
  const { upload } = await start(t, store, ids(A, A, B));
  assert.equal((await upload("a.txt")).body.id, A);
  assert.equal((await upload("b.txt")).body.id, B);
  assert.equal(store.keys.length, 2);
});

test("an id of an upload in progress gets a new id", { timeout: 5_000 }, async (t) => {
  // The first PUT waits until the second upload calls PUT: both uploads are in progress.
  const keys: string[] = [];
  let release = (): void => undefined;
  const blocked = new Promise<void>((resolve) => (release = resolve));
  t.after(release); // Without a second PUT, the first upload must not hang the test.
  const store: ObjectStore = {
    put: async (key) => {
      keys.push(key);
      if (keys.length === 1) await blocked;
      else release();
      return "created";
    },
    get: () => Promise.resolve(null),
    head: () => Promise.resolve(null),
  };
  const { upload } = await start(t, store, ids(A, A, B));
  const results = await Promise.all([upload("a.txt"), upload("b.txt")]);
  assert.deepEqual(
    results.map((r) => r.status),
    [201, 201],
  );
  assert.deepEqual(results.map((r) => r.body.id).sort(), [A, B].sort());
  assert.equal(keys.length, 2);
});

test("a key that exists in the store gets a new id", async (t) => {
  const store = fakeStore("exists");
  const { index, upload } = await start(t, store, ids(A, B));
  assert.equal((await upload("a.txt")).body.id, B);
  assert.equal(store.keys.length, 2);
  assert.equal(index.get(A), undefined);
  assert.equal(index.get(B)?.filename, "a.txt");
});

test("returns 500 after three collisions and releases the ids", async (t) => {
  const store = fakeStore("exists", "exists", "exists");
  const { index, upload } = await start(t, store, ids(A, A, A, A));
  const res = await upload("a.txt");
  assert.deepEqual([res.status, res.body.error], [500, "internal_error"]);
  assert.equal(store.keys.length, 3);
  assert.equal(index.size, 0);
  // The id is not reserved anymore.
  assert.equal((await upload("a.txt")).body.id, A);
});

test("an index failure after the PUT does not try a new id", async (t) => {
  const store = fakeStore();
  const { index, upload } = await start(t, store, ids(A, B));
  index.add = () => Promise.reject(new Error("disk full"));
  assert.equal((await upload("a.txt")).status, 500);
  assert.equal(store.keys.length, 1);
});

test("a store failure does not try a new id and releases the upload slot", async (t) => {
  for (const [error, status] of [
    [new StorageError("PUT: HTTP 500"), 502],
    [new Error("unexpected"), 500],
  ] as const) {
    let puts = 0;
    const store: ObjectStore = {
      put: () => {
        puts++;
        return puts === 1 ? Promise.reject(error) : Promise.resolve("created");
      },
      get: () => Promise.resolve(null),
      head: () => Promise.resolve(null),
    };
    const { upload } = await start(t, store, () => A, "", 1);
    assert.equal((await upload("a.txt")).status, status);
    assert.equal(puts, 1, error.message);
    assert.equal((await upload("a.txt")).status, 201);
  }
});

test("serves files with UUIDs from versions 0.1.x and with Bech32m ids", async (t) => {
  const uuid = "550e8400-e29b-41d4-a716-446655440000";
  const entry = (id: string) =>
    JSON.stringify({
      id,
      key: `fileslop/2026-44/${id}/plan.txt`,
      filename: "plan.txt",
      contentType: "text/plain",
      size: 4,
      uploader: "alice",
      createdAt: "2026-10-29T12:00:00.000Z",
    });
  const store: ObjectStore = {
    put: () => Promise.resolve("created"),
    get: () => Promise.resolve({ body: new Blob(["plan"]).stream(), size: 4 }),
    head: () => Promise.resolve({ size: 4 }),
  };
  const { url } = await start(t, store, ids(), `${entry(uuid)}\n${entry(C)}\n`);
  for (const id of [uuid, C]) {
    const res = await fetch(`${url}${id}/plan.txt`);
    assert.deepEqual([res.status, await res.text()], [200, "plan"], id);
  }
});

test("returns 400 for an invalid URL and logs no stack trace", async (t) => {
  const log = t.mock.method(console, "log", () => undefined);
  const error = t.mock.method(console, "error", () => undefined);
  const { url } = await start(t, fakeStore(), ids());
  const res = await fetch(`${new URL(url).origin}//`);
  const body = (await res.json()) as { error: string; message: string };
  assert.deepEqual([res.status, body.error], [400, "invalid_url"]);
  assert.ok(body.message);
  // The server still answers valid requests.
  assert.equal((await fetch(`${url}healthz`)).status, 200);
  assert.match(String(log.mock.calls[0]?.arguments[0]), /^GET \/\/ 400 \d+ms$/);
  assert.equal(error.mock.callCount(), 0);
});

test("rejects uploads above the limit, but serves downloads", { timeout: 5_000 }, async (t) => {
  let release = (): void => undefined;
  const blocked = new Promise<void>((resolve) => (release = resolve));
  t.after(release);
  const putStarted = Promise.withResolvers<undefined>();
  const store: ObjectStore = {
    put: async () => {
      putStarted.resolve(undefined);
      await blocked;
      return "created";
    },
    get: () => Promise.resolve({ body: new Blob(["plan"]).stream(), size: 4 }),
    head: () => Promise.resolve({ size: 4 }),
  };
  const entry = { id: C, key: "k", filename: "plan.txt", contentType: "text/plain", size: 4 };
  const { url, upload } = await start(t, store, ids(A, B), JSON.stringify(entry), 1);
  const first = upload("a.txt");
  await putStarted.promise;

  const rejected = await upload("b.txt");
  assert.deepEqual([rejected.status, rejected.body.error], [503, "too_many_uploads"]);
  assert.ok(rejected.body.message);
  assert.match(rejected.headers.get("retry-after") ?? "", /^[1-9]\d*$/);
  // A closed connection can hide the response from a client that still sends its body.
  assert.notEqual(rejected.headers.get("connection"), "close");
  assert.equal((await fetch(`${url}healthz`)).status, 200);
  const file = await fetch(`${url}${C}/plan.txt`);
  assert.deepEqual([file.status, await file.text()], [200, "plan"]);

  release();
  assert.equal((await first).status, 201);
  assert.equal((await upload("b.txt")).status, 201);
});

test("a disconnect during the body releases the upload slot", { timeout: 5_000 }, async (t) => {
  const { upload, partialUpload } = await start(t, fakeStore(), newFileId, "", 1);
  // One upload takes the slot. The other gets 503, in any order.
  const partials = [partialUpload(), partialUpload()];
  const [rejected] = (await Promise.race(partials.map((req) => once(req, "response")))) as [
    IncomingMessage,
  ];
  assert.equal(rejected.statusCode, 503);
  for (const req of partials) req.destroy();
  // The signal stops the loop when the test times out.
  while ((await upload("a.txt")).status !== 201) await sleep(5, undefined, t);
});

test(
  "a disconnect during authentication releases the upload slot",
  { timeout: 5_000 },
  async (t) => {
    const { keys, server, upload, partialUpload } = await start(t, fakeStore(), newFileId, "", 1);
    const authenticate = keys.authenticate.bind(keys);
    const started = Promise.withResolvers<undefined>();
    const disconnected = Promise.withResolvers<undefined>();
    keys.authenticate = async (token) => {
      started.resolve(undefined);
      await disconnected.promise;
      return authenticate(token);
    };
    const connection = once(server, "connection") as Promise<[Socket]>;
    const partial = partialUpload();
    const [socket] = await connection;
    await started.promise;
    const closed = new Promise((resolve) => socket.once("close", resolve));
    partial.destroy();
    await closed;
    disconnected.resolve(undefined);
    keys.authenticate = authenticate;
    assert.equal((await upload("a.txt")).status, 201);
  },
);
