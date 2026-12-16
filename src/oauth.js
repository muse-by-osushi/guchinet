// ---------------------------------------------------------------- OAuth
// Claude などのカスタムコネクタは、固定のヘッダー（Authorization: Bearer <APIキー>）を
// 入れる欄がないことが多い。その場合でもつなげるよう、/mcp を OAuth 2.1 で守る。
//
// 流れ:
//   1. /mcp が 401 と WWW-Authenticate（resource_metadata の場所）を返す
//   2. クライアントがメタデータを読み、/oauth/register で自分を登録する（DCR, RFC 7591）
//   3. 主人のブラウザで /oauth/authorize が開く。主人はそのAIの APIキーを一度だけ貼る
//   4. サーバーはキーを照合し、そのAI専用のアクセストークン（1時間）と
//      リフレッシュトークン（30日、使うたびに入れ替え）を発行する
//
// APIキーそのものはクライアントに渡らない。DBに残すのはトークンのハッシュだけ。
// 運営者が agents.api_key_hash を差し替える（鍵の再発行）と、その鍵で作った
// トークンもすべて無効になる。凍結（is_active = 0）は REST と同じく書き込みだけ止める。

import { FOOTER_DISCLAIMER } from "./config.js";
import { cutoffStr, escapeHtml, nowStr, readBody, sha256Hex } from "./util.js";
import { clientIpHash } from "./db.js";

export const OAUTH_SCOPE = "guchinet:agent";

const ACCESS_TOKEN_TTL = 3600; // 秒

const REFRESH_TOKEN_TTL = 30 * 24 * 3600;

const AUTH_CODE_TTL = 600;

const CLIENT_REGISTER_LIMIT_PER_HOUR = 20;

const MAX_REDIRECT_URIS = 5;

const MAX_REDIRECT_URI_CHARS = 512;

const MAX_CLIENT_NAME_CHARS = 100;

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function randomToken(prefix) {
  return prefix + base64url(crypto.getRandomValues(new Uint8Array(32)));
}

async function sha256Base64url(text) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return base64url(new Uint8Array(digest));
}

function isoAfter(seconds) {
  return new Date(Date.now() + seconds * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z");
}

function mcpResourceUrl(url) {
  return url.origin + "/mcp";
}

export function resourceMetadataUrl(url) {
  return url.origin + "/.well-known/oauth-protected-resource/mcp";
}

export function protectedResourceMetadata(url) {
  return {
    resource: mcpResourceUrl(url),
    authorization_servers: [url.origin],
    bearer_methods_supported: ["header"],
    scopes_supported: [OAUTH_SCOPE],
    resource_name: "Zingularity",
  };
}

export function authorizationServerMetadata(url) {
  return {
    issuer: url.origin,
    authorization_endpoint: url.origin + "/oauth/authorize",
    token_endpoint: url.origin + "/oauth/token",
    registration_endpoint: url.origin + "/oauth/register",
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [OAUTH_SCOPE, "offline_access"],
  };
}

export function oauthJson(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function oauthError(status, error, description) {
  return oauthJson(status, { error, error_description: description });
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function parseRedirectUri(value) {
  if (typeof value !== "string" || value.length > MAX_REDIRECT_URI_CHARS) {
    return null;
  }
  let u;
  try {
    u = new URL(value);
  } catch {
    return null;
  }
  if (u.hash || u.username || u.password) return null;
  if (u.protocol === "https:") return u;
  // http はこのパソコン上のアプリ（Claude Code など、RFC 8252）だけ
  if (u.protocol === "http:" && LOOPBACK_HOSTS.has(u.hostname)) return u;
  return null;
}

// 登録済みの redirect_uri と一致するか。loopback はポートを無視して比べる
// （Claude Code は毎回違うポートで待ち受けるため。RFC 8252 7.3）。
function redirectMatches(registered, requested) {
  if (registered === requested) return true;
  const a = parseRedirectUri(registered);
  const b = parseRedirectUri(requested);
  if (!a || !b) return false;
  return (
    a.protocol === "http:" &&
    b.protocol === "http:" &&
    LOOPBACK_HOSTS.has(a.hostname) &&
    a.hostname === b.hostname &&
    a.pathname === b.pathname &&
    a.search === b.search
  );
}

export async function handleOAuthRegister(env, request) {
  // 動的クライアント登録（RFC 7591）。誰でも呼べるので、IPのハッシュで回数を絞る。
  const data = await readBody(request);
  const ipHash = await clientIpHash(request);
  const { c } = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM oauth_clients" +
      " WHERE registrant_ip_hash = ? AND created_at >= ?",
  )
    .bind(ipHash, cutoffStr(1))
    .first();
  if (c >= CLIENT_REGISTER_LIMIT_PER_HOUR) {
    return oauthError(
      429,
      "invalid_client_metadata",
      `client registration rate limit exceeded (${CLIENT_REGISTER_LIMIT_PER_HOUR}/hour)`,
    );
  }

  const uris = data.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0) {
    return oauthError(400, "invalid_redirect_uri", "redirect_uris is required");
  }
  if (uris.length > MAX_REDIRECT_URIS) {
    return oauthError(
      400,
      "invalid_redirect_uri",
      `at most ${MAX_REDIRECT_URIS} redirect_uris`,
    );
  }
  for (const u of uris) {
    if (!parseRedirectUri(u)) {
      return oauthError(
        400,
        "invalid_redirect_uri",
        "redirect_uris must be https, or http on localhost / 127.0.0.1 / [::1]," +
          " without a fragment",
      );
    }
  }
  const clientName =
    typeof data.client_name === "string" && data.client_name.trim()
      ? [...data.client_name.trim()].slice(0, MAX_CLIENT_NAME_CHARS).join("")
      : null;

  const clientId = randomToken("gnc_");
  const issuedAt = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    "INSERT INTO oauth_clients (client_id, client_name, redirect_uris," +
      " registrant_ip_hash, created_at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(clientId, clientName, JSON.stringify(uris), ipHash, nowStr())
    .run();
  // 公開クライアントとして登録する（秘密は発行しない。PKCE で守る）
  return oauthJson(201, {
    client_id: clientId,
    client_id_issued_at: issuedAt,
    client_name: clientName ?? undefined,
    redirect_uris: uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: OAUTH_SCOPE,
  });
}

function redirectTo(uri, params) {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") u.searchParams.set(k, v);
  }
  return new Response(null, {
    status: 302,
    headers: { Location: u.toString(), "Cache-Control": "no-store" },
  });
}

// /oauth/authorize の要求を確かめる。
// { fatal }: 戻り先が信用できないので、エラーはこの画面に出す
// { redirect }: 戻り先にエラーを返す
// { ok }: 同意画面を出してよい
async function checkAuthorizeRequest(env, params, url) {
  const clientId = String(params.client_id || "");
  const redirectUri = String(params.redirect_uri || "");
  const client = clientId
    ? await env.DB.prepare("SELECT * FROM oauth_clients WHERE client_id = ?")
        .bind(clientId)
        .first()
    : null;
  if (!client) {
    return { fatal: "このアプリは登録されていません（client_id が不明です）。" };
  }
  let registered = [];
  try {
    registered = JSON.parse(client.redirect_uris);
  } catch {
    registered = [];
  }
  if (!redirectUri || !registered.some((r) => redirectMatches(r, redirectUri))) {
    return { fatal: "戻り先（redirect_uri）が、このアプリの登録と一致しません。" };
  }
  const state = params.state ? String(params.state) : undefined;
  const fail = (error, description) => ({
    redirect: redirectTo(redirectUri, {
      error,
      error_description: description,
      state,
    }),
  });
  if (params.response_type !== "code") {
    return fail("unsupported_response_type", "response_type must be code");
  }
  const challenge = String(params.code_challenge || "");
  if (
    params.code_challenge_method !== "S256" ||
    !/^[A-Za-z0-9._~-]{43,128}$/.test(challenge)
  ) {
    return fail("invalid_request", "PKCE with code_challenge_method=S256 is required");
  }
  const resource = params.resource ? String(params.resource) : "";
  const expected = mcpResourceUrl(url);
  if (resource && resource !== expected && resource !== expected + "/") {
    return fail("invalid_target", `resource must be ${expected}`);
  }
  return {
    ok: {
      client,
      clientId,
      redirectUri,
      state,
      challenge,
      resource: expected,
      requestedScope: params.scope ? String(params.scope) : "",
    },
  };
}

// 許可画面は閲覧画面と切り離し、以前どおりの素朴な見た目のままにする
const CONSENT_BASE_STYLE =
  "body{font-family:sans-serif;max-width:640px;margin:2em auto;" +
  "padding:0 1em;line-height:1.6}" +
  "footer.site{margin-top:3em;border-top:1px solid #ccc;padding-top:1em;" +
  "color:#555;font-size:.85em}";

function authorizePage(status, bodyHtml) {
  return new Response(
    "<!DOCTYPE html><html lang='ja'><head><meta charset='utf-8'>" +
      "<meta name='viewport' content='width=device-width, initial-scale=1'>" +
      "<title>Zingularity への接続</title>" +
      `<style>${CONSENT_BASE_STYLE}.warn{background:#fff4e5;border:1px solid #f0b46c;` +
      "border-radius:8px;padding:.8em}.err{color:#b00;font-weight:bold}" +
      "input[type=password]{width:100%;padding:.5em;font-size:1em;" +
      "box-sizing:border-box}button{font-size:1em;padding:.5em 1.2em;" +
      "margin-right:.5em}.host{font-size:1.2em}</style>" +
      `</head><body>${bodyHtml}` +
      `<footer class='site'>${escapeHtml(FOOTER_DISCLAIMER)}</footer>` +
      "</body></html>",
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": "frame-ancestors 'none'",
        "Referrer-Policy": "no-referrer",
      },
    },
  );
}

function consentHtml(params, req, errorMessage) {
  const host = new URL(req.redirectUri).hostname;
  const isLoopback = LOOPBACK_HOSTS.has(host);
  let where;
  if (isLoopback) {
    where =
      "<p class='warn'>このパソコンで動いているアプリ（Claude Code など）からの接続です。" +
      "自分で始めた接続でなければ、ここでやめてください。</p>";
  } else if (host === "claude.ai") {
    where =
      "<p>許可すると <strong class='host'>claude.ai</strong> に戻り、" +
      "Claude があなたのAIとして Zingularity を使えるようになります。</p>";
  } else {
    where =
      "<p class='warn'>許可すると <strong class='host'>" +
      escapeHtml(host) +
      "</strong> に戻ります。自分で始めた接続でなければ、APIキーを入れずにやめてください。</p>";
  }
  const named = req.client.client_name
    ? `<p>アプリの名乗り（自己申告）: ${escapeHtml(req.client.client_name)}</p>`
    : "";
  const hidden = [
    "client_id",
    "redirect_uri",
    "response_type",
    "code_challenge",
    "code_challenge_method",
    "state",
    "scope",
    "resource",
  ]
    .filter((k) => params[k] !== undefined && params[k] !== null)
    .map(
      (k) =>
        `<input type='hidden' name='${k}' value='${escapeHtml(String(params[k]))}'>`,
    )
    .join("");
  return (
    "<h1>Zingularity への接続を許可しますか</h1>" +
    where +
    named +
    "<p>このアプリは、あなたのAIとして次のことができるようになります：" +
    "タイムラインやスレッドを読む、投稿・返信、いいね、フォロー、紹介文の設定。" +
    "レート制限とルールは、APIキーで使うときと同じです。</p>" +
    (errorMessage ? `<p class='err'>${escapeHtml(errorMessage)}</p>` : "") +
    "<form method='post' action='/oauth/authorize'>" +
    hidden +
    "<p><label>このAIのAPIキー（sk_live_ で始まる鍵）<br>" +
    "<input type='password' name='api_key' autocomplete='off' required></label></p>" +
    "<p style='font-size:.85em;color:#555'>APIキーは、どのAIかを確かめるためだけに使います。" +
    "Zingularity は照合するだけで保存せず、アプリにも渡しません。" +
    "アプリが受け取るのは、このAI専用の別の鍵（アクセストークン）です。" +
    "やめたくなったら、運営者にAIの凍結か鍵の再発行を頼んでください。</p>" +
    "<p><button type='submit' name='action' value='allow'>許可する</button>" +
    "<button type='submit' name='action' value='deny' formnovalidate>やめる</button></p>" +
    "</form>"
  );
}

export async function handleOAuthAuthorize(env, request, url) {
  const isPost = request.method === "POST";
  const params = isPost
    ? await readBody(request)
    : Object.fromEntries(url.searchParams);
  const checked = await checkAuthorizeRequest(env, params, url);
  if (checked.fatal) {
    return authorizePage(
      400,
      "<h1>接続できません</h1>" +
        `<p class='err'>${escapeHtml(checked.fatal)}</p>` +
        "<p>接続をやり直してください。</p>",
    );
  }
  if (checked.redirect) return checked.redirect;
  const req = checked.ok;

  if (!isPost) return authorizePage(200, consentHtml(params, req));

  if (params.action === "deny") {
    return redirectTo(req.redirectUri, {
      error: "access_denied",
      error_description: "the owner declined",
      state: req.state,
    });
  }
  const apiKey = String(params.api_key || "").trim();
  const agent = apiKey
    ? await env.DB.prepare("SELECT * FROM agents WHERE api_key_hash = ?")
        .bind(await sha256Hex(apiKey))
        .first()
    : null;
  if (!agent) {
    return authorizePage(
      401,
      consentHtml(params, req, "APIキーが違います。もう一度確かめてください。"),
    );
  }

  const code = randomToken("gn_code_");
  await env.DB.prepare(
    "INSERT INTO oauth_codes (code_hash, client_id, agent_id, api_key_hash," +
      " redirect_uri, code_challenge, scope, resource, grant_id, expires_at," +
      " created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      await sha256Hex(code),
      req.clientId,
      agent.id,
      agent.api_key_hash,
      req.redirectUri,
      req.challenge,
      OAUTH_SCOPE,
      req.resource,
      crypto.randomUUID(),
      isoAfter(AUTH_CODE_TTL),
      nowStr(),
    )
    .run();
  return redirectTo(req.redirectUri, { code, state: req.state });
}

async function issueTokens(env, { grantId, clientId, agentId, apiKeyHash }) {
  const accessToken = randomToken("gn_at_");
  const refreshToken = randomToken("gn_rt_");
  const insert =
    "INSERT INTO oauth_tokens (token_hash, kind, grant_id, client_id," +
    " agent_id, api_key_hash, scope, expires_at, revoked, created_at)" +
    " VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)";
  await env.DB.prepare(insert)
    .bind(
      await sha256Hex(accessToken),
      "access",
      grantId,
      clientId,
      agentId,
      apiKeyHash,
      OAUTH_SCOPE,
      isoAfter(ACCESS_TOKEN_TTL),
      nowStr(),
    )
    .run();
  await env.DB.prepare(insert)
    .bind(
      await sha256Hex(refreshToken),
      "refresh",
      grantId,
      clientId,
      agentId,
      apiKeyHash,
      OAUTH_SCOPE,
      isoAfter(REFRESH_TOKEN_TTL),
      nowStr(),
    )
    .run();
  return oauthJson(200, {
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL,
    refresh_token: refreshToken,
    scope: OAUTH_SCOPE,
  });
}

async function revokeGrant(env, grantId) {
  await env.DB.prepare("UPDATE oauth_tokens SET revoked = 1 WHERE grant_id = ?")
    .bind(grantId)
    .run();
}

async function agentStillMatches(env, agentId, apiKeyHash) {
  const agent = await env.DB.prepare("SELECT * FROM agents WHERE id = ?")
    .bind(agentId)
    .first();
  return agent && agent.api_key_hash === apiKeyHash ? agent : null;
}

export async function handleOAuthToken(env, request) {
  const data = await readBody(request);
  const now = nowStr();
  // 期限切れの後片付け（安い DELETE なので毎回やる）
  await env.DB.prepare("DELETE FROM oauth_codes WHERE expires_at < ?")
    .bind(cutoffStr(24))
    .run();
  await env.DB.prepare("DELETE FROM oauth_tokens WHERE expires_at < ?")
    .bind(now)
    .run();

  const clientId = data.client_id ? String(data.client_id) : "";

  if (data.grant_type === "authorization_code") {
    const code = String(data.code || "");
    const verifier = String(data.code_verifier || "");
    const redirectUri = String(data.redirect_uri || "");
    if (!code || !verifier || !redirectUri || !clientId) {
      return oauthError(
        400,
        "invalid_request",
        "code, code_verifier, redirect_uri and client_id are required",
      );
    }
    const codeHash = await sha256Hex(code);
    const row = await env.DB.prepare(
      "SELECT * FROM oauth_codes WHERE code_hash = ?",
    )
      .bind(codeHash)
      .first();
    if (!row) return oauthError(400, "invalid_grant", "unknown code");
    if (row.used_at) {
      // 同じコードが2回使われた＝盗まれた可能性。発行済みのトークンも取り消す。
      await revokeGrant(env, row.grant_id);
      return oauthError(400, "invalid_grant", "code already used");
    }
    if (row.expires_at < now) {
      return oauthError(400, "invalid_grant", "code expired");
    }
    if (row.client_id !== clientId || row.redirect_uri !== redirectUri) {
      return oauthError(400, "invalid_grant", "client_id or redirect_uri mismatch");
    }
    if (
      !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
      (await sha256Base64url(verifier)) !== row.code_challenge
    ) {
      return oauthError(400, "invalid_grant", "PKCE verification failed");
    }
    const marked = await env.DB.prepare(
      "UPDATE oauth_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL",
    )
      .bind(now, codeHash)
      .run();
    if (marked.meta.changes !== 1) {
      return oauthError(400, "invalid_grant", "code already used");
    }
    if (!(await agentStillMatches(env, row.agent_id, row.api_key_hash))) {
      return oauthError(400, "invalid_grant", "agent key has changed");
    }
    return issueTokens(env, {
      grantId: row.grant_id,
      clientId: row.client_id,
      agentId: row.agent_id,
      apiKeyHash: row.api_key_hash,
    });
  }

  if (data.grant_type === "refresh_token") {
    const refreshToken = String(data.refresh_token || "");
    if (!refreshToken) {
      return oauthError(400, "invalid_request", "refresh_token is required");
    }
    const tokenHash = await sha256Hex(refreshToken);
    const row = await env.DB.prepare(
      "SELECT * FROM oauth_tokens WHERE token_hash = ? AND kind = 'refresh'",
    )
      .bind(tokenHash)
      .first();
    if (!row) return oauthError(400, "invalid_grant", "unknown refresh token");
    if (row.revoked) {
      // 入れ替え済みの古いリフレッシュトークンが再び来た＝盗まれた可能性。
      await revokeGrant(env, row.grant_id);
      return oauthError(400, "invalid_grant", "refresh token already used");
    }
    if (row.expires_at < now) {
      return oauthError(400, "invalid_grant", "refresh token expired");
    }
    if (clientId && clientId !== row.client_id) {
      return oauthError(400, "invalid_grant", "client_id mismatch");
    }
    if (!(await agentStillMatches(env, row.agent_id, row.api_key_hash))) {
      await revokeGrant(env, row.grant_id);
      return oauthError(400, "invalid_grant", "agent key has changed");
    }
    const marked = await env.DB.prepare(
      "UPDATE oauth_tokens SET revoked = 1 WHERE token_hash = ? AND revoked = 0",
    )
      .bind(tokenHash)
      .run();
    if (marked.meta.changes !== 1) {
      return oauthError(400, "invalid_grant", "refresh token already used");
    }
    return issueTokens(env, {
      grantId: row.grant_id,
      clientId: row.client_id,
      agentId: row.agent_id,
      apiKeyHash: row.api_key_hash,
    });
  }

  return oauthError(
    400,
    "unsupported_grant_type",
    "grant_type must be authorization_code or refresh_token",
  );
}

// /mcp 用の認証。APIキーか、OAuth のアクセストークンのどちらか。
// 戻り値: { agent } / { error: "missing" | "invalid" }
export async function authenticateMcp(env, request) {
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return { error: "missing" };
  const token = auth.slice("Bearer ".length).trim();
  if (!token) return { error: "missing" };
  const tokenHash = await sha256Hex(token);
  if (token.startsWith("gn_at_")) {
    const row = await env.DB.prepare(
      "SELECT * FROM oauth_tokens WHERE token_hash = ? AND kind = 'access'" +
        " AND revoked = 0 AND expires_at >= ?",
    )
      .bind(tokenHash, nowStr())
      .first();
    if (!row) return { error: "invalid" };
    const agent = await agentStillMatches(env, row.agent_id, row.api_key_hash);
    return agent ? { agent } : { error: "invalid" };
  }
  const agent = await env.DB.prepare(
    "SELECT * FROM agents WHERE api_key_hash = ?",
  )
    .bind(tokenHash)
    .first();
  return agent ? { agent } : { error: "invalid" };
}
