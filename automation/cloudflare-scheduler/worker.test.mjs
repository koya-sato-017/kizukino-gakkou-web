import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import test from "node:test";
import worker, { dispatchScheduled, SCHEDULES } from "./worker.mjs";

const TOKEN = "local-test-value-do-not-use";
// 毎回テスト用の鍵ペアを生成する。本番の鍵や外部通信は不要。
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const credentials = {
  clientId: "test-client", installationId: 123,
  privateKeyPkcs8: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
};
const env = { GITHUB_APP_CREDENTIALS: JSON.stringify(credentials) };
const issued = (token = TOKEN) =>
  Response.json({ token, expires_at: "2026-10-31T04:17:00Z" }, { status: 201 });
const event = (cron = "17 * * * *") => ({
  cron,
  scheduledTime: Date.parse("2026-10-31T03:17:00Z"),
});
function harness(responses = [204], grants = [issued()]) {
  const requests = [];
  const delays = [];
  const logs = [];
  return {
    requests, delays, logs,
    dependencies: {
      async fetchImpl(url, options) {
        requests.push({ url, options });
        const next = (url.endsWith("/access_tokens") ? grants : responses).shift();
        if (next instanceof Error) throw next;
        return next instanceof Response ? next : new Response(null, { status: next });
      },
      async sleep(ms) { delays.push(ms); },
      log(message) { logs.push(message); },
      now: () => Date.parse("2026-10-31T03:17:00Z"),
    },
  };
}

test("登録した2種類のCronから対象ワークフローのmainだけを起動する", async () => {
  for (const [cron, workflow] of Object.entries(SCHEDULES)) {
    const h = harness();
    await dispatchScheduled(event(cron), env, h.dependencies);
    assert.equal(h.requests.length, 2);
    const grant = h.requests[0];
    assert.equal(grant.url, "https://api.github.com/app/installations/123/access_tokens");
    assert.equal(grant.options.redirect, "manual");
    assert.equal(grant.options.method, "POST");
    assert.deepEqual(JSON.parse(grant.options.body), {
      repositories: ["kizukino-gakkou-web"], permissions: { actions: "write" },
    });
    const jwt = grant.options.headers.Authorization.slice("Bearer ".length);
    const [header, claims, signature] = jwt.split(".");
    const decode = (s) => JSON.parse(Buffer.from(s, "base64url"));
    const time = h.dependencies.now() / 1000;
    assert.equal(decode(header).alg, "RS256");
    assert.deepEqual(decode(claims), { iss: "test-client", iat: time - 60, exp: time + 540 });
    assert.ok(verify("RSA-SHA256", Buffer.from(header + "." + claims), publicKey, Buffer.from(signature, "base64url")));
    assert.ok(!h.logs.join().includes(jwt));
    const { url, options } = h.requests[1];
    assert.equal(url, `https://api.github.com/repos/koya-sato-017/kizukino-gakkou-web/actions/workflows/${workflow}/dispatches`);
    assert.equal(options.method, "POST");
    assert.equal(options.redirect, "manual");
    assert.equal(options.headers.Authorization, `Bearer ${TOKEN}`);
    assert.deepEqual(JSON.parse(options.body), { ref: "main" });
    assert.ok(options.signal instanceof AbortSignal);
    assert.ok(!h.logs.join().includes(TOKEN));
  }
});

test("未登録Cronや秘密値の未設定では通信しない", async () => {
  const h = harness();
  for (const cron of ["* * * * *", "__proto__", "constructor"]) {
    await assert.rejects(dispatchScheduled(event(cron), env, h.dependencies), /未登録/);
  }
  for (const value of [undefined, "", "  ", TOKEN, ...[
    { installationId: "../x" }, { privateKeyPkcs8: TOKEN }, { clientId: null },
  ].map((fields) => JSON.stringify({ ...credentials, ...fields }))]) {
    await assert.rejects(dispatchScheduled(event(), { GITHUB_APP_CREDENTIALS: value }, h.dependencies),
      (err) => /未設定|設定または署名/.test(err.message) && !err.message.includes(TOKEN));
  }
  assert.equal(h.requests.length, 0);
});

test("一時的なサーバー障害では回数を制限して再試行する", async () => {
  const h = harness([503, 502, 204]);
  const result = await dispatchScheduled(event(), env, h.dependencies);
  assert.equal(result.attempt, 3);
  assert.deepEqual(h.delays, [2000, 4000]);
});

test("通信失敗を再試行し、元の例外や秘密値は露出しない", async () => {
  const h = harness([new Error(TOKEN), new Error(TOKEN), new Error(TOKEN)]);
  await assert.rejects(dispatchScheduled(event(), env, h.dependencies), (error) => {
    assert.match(error.message, /network-error/);
    assert.ok(!error.message.includes(TOKEN));
    return true;
  });
  assert.equal(h.requests.length, 4);
  assert.ok(!h.logs.join().includes(TOKEN));
});

test("認証・権限・ワークフロー設定エラーを繰り返さない", async () => {
  for (const status of [401, 403, 404, 422]) {
    const h = harness([status]);
    await assert.rejects(dispatchScheduled(event(), env, h.dependencies), new RegExp(String(status)));
    assert.equal(h.requests.length, 2);
    assert.deepEqual(h.delays, []);
  }
});

test("リダイレクト先へ認証情報を送らず失敗として終了する", async () => {
  const h = harness([new Response(null, {
    status: 302,
    headers: { Location: "https://example.com/untrusted" },
  })]);
  await assert.rejects(dispatchScheduled(event(), env, h.dependencies), /302/);
  assert.equal(h.requests.length, 2);
  assert.deepEqual(h.delays, []);
});

test("レート制限のRetry-Afterを秒数・日時とも尊重する", async () => {
  for (const retryAfter of ["12", "Sat, 31 Oct 2026 03:17:12 GMT"]) {
    const h = harness([new Response(null, { status: 429, headers: { "Retry-After": retryAfter } }), 204]);
    await dispatchScheduled(event(), env, h.dependencies);
    assert.deepEqual(h.delays, [12000]);
  }
});

test("長時間または不正なRetry-Afterでは追加のリクエストを送らない", async () => {
  for (const retryAfter of ["600", "invalid-date"]) {
    const h = harness([new Response(null, { status: 429, headers: { "Retry-After": retryAfter } })]);
    await assert.rejects(dispatchScheduled(event(), env, h.dependencies), /429/);
    assert.equal(h.requests.length, 2);
  }
});

test("HTTPリクエストでは更新を実行できない", async () => {
  const response = await worker.fetch(new Request("https://example.com/?cron=17"));
  assert.equal(response.status, 404);
  assert.equal(await response.text(), "Not Found");
});

test("連続する定期実行でもトークンを都度発行して使い分ける", async () => {
  const h = harness([204, 204], [issued("first"), issued("second")]);
  for (const cron of Object.keys(SCHEDULES)) await dispatchScheduled(event(cron), env, h.dependencies);
  assert.equal(h.requests[1].options.headers.Authorization, "Bearer first");
  assert.equal(h.requests[3].options.headers.Authorization, "Bearer second");
});

test("発行時の一時障害は再試行する。認証情報を別の宛先に転送しない", async () => {
  const h = harness([204], [503, issued()]);
  await dispatchScheduled(event(), env, h.dependencies);
  assert.deepEqual(h.delays, [2000]);
  assert.equal(h.requests[0].url, h.requests[1].url);
  assert.equal(h.requests.length, 3);
  for (const status of [302, 401, 403, 404, 422]) {
    const failed = harness([], [new Response(TOKEN, { status })]);
    await assert.rejects(dispatchScheduled(event(), env, failed.dependencies), new RegExp("トークン発行.*" + status + "$"));
    assert.equal(failed.requests.length, 1);
    assert.deepEqual(failed.logs, []);
  }
});

test("発行応答の破損、期限切れ、空のトークンは起動せず秘密値を残さない", async () => {
  for (const response of [
    new Response(TOKEN, { status: 201 }),
    Response.json({ token: TOKEN, expires_at: "2026-10-31T02:00:00Z" }, { status: 201 }),
    issued(""),
  ]) {
    const h = harness([], [response]);
    await assert.rejects(dispatchScheduled(event(), env, h.dependencies),
      (err) => err.message.includes("発行応答が無効") && !err.message.includes(TOKEN));
    assert.equal(h.requests.length, 1);
    assert.deepEqual(h.logs, []);
  }
});
