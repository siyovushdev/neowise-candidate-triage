import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { server } from "../server.mjs";

let endpoint;
before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  endpoint = `http://127.0.0.1:${server.address().port}/api/triage`;
});
after(() => new Promise((resolve, reject) => {
  server.close((err) => err ? reject(err) : resolve());
}));

async function post(body) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  return { status: response.status, data: await response.json() };
}

test("invalid request bodies return 400", async () => {
  for (const body of ["", "{", "null", "[]", "{}", '{"text":17}', '{"text":""}', '{"text":"  "}']) {
    assert.deepEqual(await post(body), { status: 400, data: { status: "invalid_input" } }, body);
  }
});

test("valid requests return a topic and a usable draft", async () => {
  for (const [text, topic] of [[" Доставка? ", "delivery"], ["Цена?", "pricing"], ["Здравствуйте", "other"]]) {
    const reply = await post(JSON.stringify({ text }));
    assert.equal(reply.status, 200);
    assert.equal(reply.data.status, "ready");
    assert.equal(reply.data.topic, topic);
    assert.ok(reply.data.draft.trim());
  }
});

for (const marker of ["[error]", "[bad-json]", "[bad-topic]", "[empty-draft]", "[timeout]"]) {
  test(`${marker} returns manual review with neither a topic nor a draft`, async () => {
    const start = performance.now();
    const reply = await post(JSON.stringify({ text: marker }));
    assert.deepEqual(reply, {
      status: 200,
      data: { status: "manual_review", topic: null, draft: null },
    });
    if (marker === "[timeout]") {
      // Allow scheduling overhead while distinguishing the deadline from the mock's 1,200 ms delay.
      assert.ok(performance.now() - start < 1000, "the API waited for the slow model");
    }
  });
}
