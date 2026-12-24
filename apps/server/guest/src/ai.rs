//! Passes AI requests on to the operator's provider, with the operator's key, and hands the
//! answer back piece by piece. Address, key and model are the operator's choice; the app only
//! sends the conversation.

use serde::Deserialize;
use serde_json::{Value as Json, json};
use trailbase_wasm::db::{Value, query};
use trailbase_wasm::http::{HttpError, Request, Response, StatusCode};
use wstd::http::{Client, Request as Outgoing};

use crate::settings::Settings;
use crate::{access, fail, internal};

const MAX_REQUEST: usize = 512 * 1024;
const MAX_TOKENS: u64 = 16_000;

#[derive(Deserialize)]
struct Ask {
  messages: Vec<Json>,
  max_tokens: Option<u64>,
  temperature: Option<f64>,
  #[serde(default)]
  stream: bool,
}

pub async fn relay(mut req: Request) -> Result<Response, HttpError> {
  let user = access::admitted(&req).await?;
  let settings = Settings::load();
  if !settings.has_ai() {
    return Err(fail(StatusCode::NOT_FOUND, "ai_off"));
  }

  let bytes = req.body().contents().await.map_err(internal)?;
  if bytes.len() > MAX_REQUEST {
    return Err(fail(StatusCode::PAYLOAD_TOO_LARGE, "too_large"));
  }
  let ask: Ask =
    serde_json::from_slice(bytes).map_err(|_| fail(StatusCode::BAD_REQUEST, "invalid_payload"))?;
  if !count(user, settings.ai_daily_limit).await? {
    return Err(fail(StatusCode::TOO_MANY_REQUESTS, "rate_limited"));
  }

  let base = settings.ai_base_url.trim_end_matches('/');
  let mut body = json!({
    "model": settings.ai_model,
    "messages": ask.messages,
    "max_tokens": ask.max_tokens.unwrap_or(400).min(MAX_TOKENS),
    "temperature": ask.temperature.unwrap_or(0.3),
    "stream": ask.stream,
  });
  // The same switches as in packages/core/src/ai.js: these jobs need no hidden thinking.
  if base.contains("openrouter.ai") {
    body["reasoning"] = json!({ "effort": "none" });
  } else if base.contains("api.openai.com") {
    body["reasoning_effort"] = json!("minimal");
  }

  let outgoing = Outgoing::post(format!("{base}/chat/completions"))
    .header("content-type", "application/json")
    .header("authorization", format!("Bearer {}", settings.ai_api_key))
    .body(serde_json::to_vec(&body).map_err(internal)?)
    .map_err(internal)?;
  let answer = Client::new().send(outgoing).await.map_err(|err| {
    eprintln!("[quell] AI provider unreachable: {err}");
    fail(StatusCode::BAD_GATEWAY, "ai_unreachable")
  })?;

  let status = answer.status();
  if !status.is_success() {
    eprintln!("[quell] AI provider answered {status}");
    // 401 and 402 are about the operator's key and must not look like the user's login.
    return Err(match status.as_u16() {
      429 => fail(StatusCode::TOO_MANY_REQUESTS, "rate_limited"),
      _ => fail(StatusCode::BAD_GATEWAY, "ai_failed"),
    });
  }

  let kind = answer.headers().get("content-type").cloned();
  let mut response = Response::builder().status(StatusCode::OK).header("cache-control", "no-store");
  // Tells nginx and others not to collect the stream before passing it on.
  response = response.header("x-accel-buffering", "no");
  if let Some(kind) = kind {
    response = response.header("content-type", kind);
  }
  response.body(answer.into_body()).map_err(internal)
}

/// Counts one request and says whether it is still within the day's allowance.
async fn count(user: Vec<u8>, limit: i64) -> Result<bool, HttpError> {
  let rows = query(
    "INSERT INTO ai_usage (user, day, calls) VALUES (?1, UNIXEPOCH() / 86400, 1)
       ON CONFLICT (user, day) DO UPDATE SET calls = calls + 1
       RETURNING calls",
    vec![Value::Blob(user)],
  )
  .await
  .map_err(internal)?;
  let calls = match rows.first().and_then(|row| row.first()) {
    Some(Value::Integer(n)) => *n,
    _ => 0,
  };
  Ok(limit <= 0 || calls <= limit)
}
