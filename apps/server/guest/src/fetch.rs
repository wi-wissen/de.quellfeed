//! Fetches a feed or an article for the web app, which a browser would not let it do itself.
//! The apps for phones and the extension fetch on their own and never come here.

use trailbase_wasm::http::{HttpError, Request, Response, StatusCode};
use url::Url;
use wstd::future::FutureExt;
use wstd::http::{Client, Request as Outgoing};
use wstd::time::Duration;

use crate::settings::Settings;
use crate::{access, fail, guard, internal};

const MAX_REDIRECTS: usize = 5;
const MAX_PAGE: usize = 8 * 1024 * 1024;
const TIMEOUT_SECS: u64 = 20;

pub async fn page(req: Request) -> Result<Response, HttpError> {
  access::admitted(&req).await?;
  let allow_private = Settings::load().allow_private_hosts;
  let mut url = req
    .query_param("url")
    .and_then(|url| Url::parse(&url).ok())
    .ok_or_else(|| fail(StatusCode::BAD_REQUEST, "invalid_url"))?;

  for _ in 0..=MAX_REDIRECTS {
    if !allow_private && !(guard::looks_public(&url) && guard::resolves_public(&url).unwrap_or(false)) {
      return Err(fail(StatusCode::FORBIDDEN, "blocked_address"));
    }

    let mut outgoing = Outgoing::get(url.as_str())
      .header("user-agent", "Mozilla/5.0 (compatible; QuellFeed/1.0; +https://quellfeed.de)");
    for name in ["accept", "accept-language"] {
      if let Some(value) = req.header(name) {
        outgoing = outgoing.header(name, value);
      }
    }
    let outgoing = outgoing.body(()).map_err(|_| fail(StatusCode::BAD_REQUEST, "invalid_url"))?;
    let answer = Client::new()
      .send(outgoing)
      .timeout(Duration::from_secs(TIMEOUT_SECS))
      .await
      .map_err(|_| fail(StatusCode::GATEWAY_TIMEOUT, "timeout"))?
      .map_err(|_| fail(StatusCode::BAD_GATEWAY, "unreachable"))?;

    let header = |name: &str| answer.headers().get(name).and_then(|v| v.to_str().ok()).map(String::from);
    if answer.status().is_redirection()
      && let Some(next) = header("location")
    {
      url = url.join(&next).map_err(|_| fail(StatusCode::BAD_GATEWAY, "unreachable"))?;
      continue;
    }

    let kind = header("content-type").unwrap_or_else(|| "text/html".into());
    if !["text/", "xml", "json"].iter().any(|part| kind.contains(part)) {
      return Err(fail(StatusCode::UNSUPPORTED_MEDIA_TYPE, "not_a_page"));
    }
    let status = answer.status();
    let bytes = read(answer.into_body())
      .timeout(Duration::from_secs(TIMEOUT_SECS))
      .await
      .map_err(|_| fail(StatusCode::GATEWAY_TIMEOUT, "timeout"))??;

    // `nosniff` and the sandbox: a fetched page opened directly must never run as ours.
    return Response::builder()
      .status(StatusCode::OK)
      .header("content-type", "text/plain")
      .header("x-quell-type", kind)
      .header("x-quell-status", status.as_u16().to_string())
      .header("x-quell-url", url.as_str())
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "sandbox; default-src 'none'")
      .header("cache-control", "no-store")
      .body(bytes.into())
      .map_err(internal);
  }
  Err(fail(StatusCode::BAD_GATEWAY, "too_many_redirects"))
}

async fn read(body: wstd::http::Body) -> Result<Vec<u8>, HttpError> {
  use wstd::http::BodyExt;
  let mut body = body.into_boxed_body();
  let mut page = Vec::new();
  while let Some(frame) = body.frame().await {
    let frame = frame.map_err(|_| fail(StatusCode::BAD_GATEWAY, "unreachable"))?;
    if let Some(data) = frame.data_ref() {
      if page.len() + data.len() > MAX_PAGE {
        return Err(fail(StatusCode::BAD_GATEWAY, "too_large"));
      }
      page.extend_from_slice(data);
    }
  }
  Ok(page)
}
