//! Who is asking, and may they.

use base64::prelude::*;
use serde_json::json;
use trailbase_wasm::db::{Value, execute, query};
use trailbase_wasm::http::{HttpError, Request, Response, StatusCode};

use crate::settings::{Settings, Signup};
use crate::{fail, internal, json};

/// The signed-in user's id. Only a bearer token counts: a cookie travels along with requests
/// that a foreign website triggers.
pub fn signed_in(req: &Request) -> Result<Vec<u8>, HttpError> {
  let unauthorized = || fail(StatusCode::UNAUTHORIZED, "unauthorized");
  req.header("authorization").ok_or_else(unauthorized)?;
  let user = req.user().ok_or_else(unauthorized)?;
  BASE64_URL_SAFE.decode(&user.id).map_err(|_| unauthorized())
}

/// The signed-in user's id, if they have been let in.
pub async fn admitted(req: &Request) -> Result<Vec<u8>, HttpError> {
  let user = signed_in(req)?;
  if enter(&user, Settings::load().signup).await?.1 {
    Ok(user)
  } else {
    Err(fail(StatusCode::FORBIDDEN, "not_approved"))
  }
}

/// Looks the user up and registers them on their first visit. Returns address and verdict.
async fn enter(user: &[u8], signup: Signup) -> Result<(String, bool), HttpError> {
  let id = || Value::Blob(user.to_vec());
  let find = "SELECT email, approved FROM access WHERE user = ?1";

  if let Some(row) = query(find, vec![id()]).await.map_err(internal)?.first() {
    return Ok(read(row));
  }
  // In approval mode everyone waits, except an admin. In the other two modes the account
  // itself is the permission: the address is confirmed, or an admin created it.
  let approved = i64::from(signup != Signup::Approval);
  execute(
    "INSERT INTO access (user, email, approved)
       SELECT id, COALESCE(email, username, ''), MAX(?2, admin) FROM _user WHERE id = ?1
       ON CONFLICT (user) DO NOTHING",
    vec![id(), Value::Integer(approved)],
  )
  .await
  .map_err(internal)?;

  let rows = query(find, vec![id()]).await.map_err(internal)?;
  // A token outlives a deleted account by up to an hour.
  rows.first().map(|row| read(row)).ok_or_else(|| fail(StatusCode::UNAUTHORIZED, "unauthorized"))
}

fn read(row: &[Value]) -> (String, bool) {
  let email = match row.first() {
    Some(Value::Text(email)) => email.clone(),
    _ => String::new(),
  };
  (email, matches!(row.get(1), Some(Value::Integer(1))))
}

/// What the app needs to know before anyone signs in.
pub async fn info(_req: Request) -> Result<Response, HttpError> {
  let settings = Settings::load();
  json(
    StatusCode::OK,
    &json!({ "name": "quell-feed", "api": 1, "signup": settings.signup.name(), "ai": settings.has_ai() }),
  )
}

pub async fn me(req: Request) -> Result<Response, HttpError> {
  let user = signed_in(&req)?;
  let settings = Settings::load();
  let (email, approved) = enter(&user, settings.signup).await?;
  json(StatusCode::OK, &json!({ "email": email, "approved": approved, "ai": settings.has_ai() }))
}
