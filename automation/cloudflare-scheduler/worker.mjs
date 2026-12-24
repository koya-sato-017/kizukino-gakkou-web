// 起動先とブランチを固定し、外部からのHTTPリクエストでは実行できない。
export const SCHEDULES = Object.freeze({
  "17 * * * *": "update-site.yml",
  "47 */2 * * *": "watch-site.yml",
});
const REPOSITORY = "koya-sato-017/kizukino-gakkou-web";
const API = "https://api.github.com";
const MAX_ATTEMPTS = 3;
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function retryDelay(response, attempt, now) {
  const header = response?.headers.get("retry-after");
  if (!header) return attempt * 2_000;
  const seconds = Number(header);
  const delay = Number.isFinite(seconds)
    ? seconds * 1_000
    : Date.parse(header) - now();
  // 長時間のレート制限を無視した再試行は行わない。
  return Number.isFinite(delay) && delay <= 60_000
    ? Math.max(0, delay)
    : null;
}

const encoder = new TextEncoder();

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

// GitHub App の秘密鍵は Cloudflare の暗号化済み Secret にだけ保存する。
async function appIdentity(credentials, now) {
  if (!credentials) throw new Error("GITHUB_APP_CREDENTIALSが未設定です");
  try {
    const { clientId, installationId, privateKeyPkcs8 } = JSON.parse(credentials);
    if (typeof clientId !== "string" || !/^[a-zA-Z0-9_-]+$/.test(clientId)
      || !Number.isSafeInteger(installationId) || installationId < 1) throw new Error();
    const key = await crypto.subtle.importKey(
      "pkcs8", Uint8Array.from(atob(privateKeyPkcs8), (ch) => ch.charCodeAt(0)),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"],
    );
    const seconds = Math.floor(now() / 1000);
    const encode = (obj) => base64url(encoder.encode(JSON.stringify(obj)));
    const header = encode({ alg: "RS256", typ: "JWT" });
    const claims = encode({ iat: seconds - 60, exp: seconds + 540, iss: clientId });
    const payload = `${header}.${claims}`;
    const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(payload));
    return { jwt: `${payload}.${base64url(new Uint8Array(signature))}`, installationId };
  } catch {
    // JSON/鍵の解析エラーには入力の一部が含まれることがある。
    throw new Error("GitHub Appの設定または署名を確認してください");
  }
}

async function githubPost(path, auth, body, expected, operation, { fetchImpl, sleep, now }) {
  let status = 0;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let response;
    try {
      response = await fetchImpl(API + path, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(20_000),
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${auth}`,
          "Content-Type": "application/json",
          "User-Agent": "kizukino-gakkou-scheduler",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        body: JSON.stringify(body),
      });
    } catch {
      // 例外やレスポンス本文はログへ出さない。
    }
    status = response?.status ?? 0;
    if (status === expected) return { response, attempt };
    await response?.body?.cancel().catch(() => {});
    const transient = !response || status === 429 || status >= 500;
    if (!transient || attempt === MAX_ATTEMPTS) break;
    const delay = retryDelay(response, attempt, now);
    if (delay === null) break;
    await sleep(delay);
  }
  throw new Error(`${operation}に失敗しました: ${status || "network-error"}`);
}

async function installationToken(credentials, deps) {
  const { jwt, installationId } = await appIdentity(credentials, deps.now);
  const { response } = await githubPost(
    `/app/installations/${installationId}/access_tokens`, jwt,
    { repositories: [REPOSITORY.split("/")[1]], permissions: { actions: "write" } },
    201, "GitHub Appのトークン発行", deps,
  );
  try {
    const { token, expires_at } = await response.json();
    if (typeof token === "string" && token.trim() && Date.parse(expires_at) > deps.now()) {
      return token;
    }
  } catch {
    // 発行応答にはトークンが含まれるため、詳細は記録しない。
  }
  throw new Error("GitHub Appのトークン発行応答が無効です");
}

export async function dispatchScheduled(controller, env, dependencies = {}) {
  const workflow = Object.hasOwn(SCHEDULES, controller.cron)
    ? SCHEDULES[controller.cron]
    : undefined;
  if (!workflow) throw new Error("未登録の定期実行です");
  const deps = { fetchImpl: fetch, sleep: defaultSleep, now: Date.now, log: console.log, ...dependencies };
  // 短期トークンは今回の実行にだけ使い、キャッシュや永続ストレージには残さない。
  const token = await installationToken(env.GITHUB_APP_CREDENTIALS, deps);
  const { response, attempt } = await githubPost(
    `/repos/${REPOSITORY}/actions/workflows/${workflow}/dispatches`,
    token, { ref: "main" }, 204, `GitHub定期起動 (${workflow})`, deps,
  );
  const result = {
    event: "github-workflow-dispatched",
    workflow,
    cron: controller.cron,
    scheduledAt: new Date(controller.scheduledTime).toISOString(),
    attempt,
    status: response.status,
  };
  deps.log(JSON.stringify(result));
  return result;
}

export default {
  async scheduled(controller, env) {
    await dispatchScheduled(controller, env);
  },
  fetch() {
    return new Response("Not Found", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  },
};
