//! The library: every feed and article of a user, one row each. The merge is the app's
//! business (packages/core/src/syncState.js); the server makes sure that nobody writes on top
//! of a state they have not seen.

use serde::{Deserialize, Serialize};
use serde_json::json;
use serde_json::value::RawValue;
use trailbase_wasm::db::{Transaction, Value, query};
use trailbase_wasm::http::{HttpError, Request, Response, StatusCode};

use crate::{access, fail, internal, json};

const MAX_ITEMS_PER_PUSH: usize = 500;
const MAX_ITEMS_PER_USER: i64 = 50_000;
const MAX_URL: usize = 4096;
const MAX_BODY: usize = 64 * 1024;
const MAX_REQUEST: usize = 2 * 1024 * 1024;

#[derive(Serialize)]
struct Row {
  kind: String,
  url: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  body: Option<Box<RawValue>>,
  #[serde(skip_serializing_if = "Option::is_none")]
  deleted: Option<String>,
}

#[derive(Serialize)]
struct Library {
  rev: i64,
  items: Vec<Row>,
  snapshots: Vec<(String, String)>,
}

#[derive(Deserialize)]
struct Push {
  rev: i64,
  items: Vec<Change>,
}

/// With `body` the item is stored, with `deleted` it becomes a grave, with neither the row
/// goes away without a trace (an expired grave, an old unsaved article).
#[derive(Deserialize)]
struct Change {
  kind: String,
  url: String,
  body: Option<Box<RawValue>>,
  deleted: Option<String>,
}

impl Change {
  fn is_valid(&self) -> bool {
    (self.kind == "feed" || self.kind == "article")
      && self.url.len() <= MAX_URL
      && (self.url.starts_with("https://") || self.url.starts_with("http://"))
      && !(self.body.is_some() && self.deleted.is_some())
      && self.body.as_ref().is_none_or(|b| b.get().len() <= MAX_BODY && b.get().starts_with('{'))
      && self.deleted.as_ref().is_none_or(|d| d.len() <= 40)
  }
}

fn text(value: Option<&Value>) -> Option<String> {
  match value {
    Some(Value::Text(text)) => Some(text.clone()),
    _ => None,
  }
}

fn integer(rows: &[Vec<Value>]) -> i64 {
  match rows.first().and_then(|row| row.first()) {
    Some(Value::Integer(n)) => *n,
    _ => 0,
  }
}

pub async fn pull(req: Request) -> Result<Response, HttpError> {
  let owner = Value::Blob(access::admitted(&req).await?);

  // The revision first: if someone writes in between, it is too old and the next push is
  // turned down, which is the safe direction.
  let rev =
    integer(&query("SELECT rev FROM library WHERE owner = ?1", vec![owner.clone()]).await.map_err(internal)?);
  let rows = query(
    "SELECT kind, url, body, deleted FROM item WHERE owner = ?1 ORDER BY kind, url",
    vec![owner.clone()],
  )
  .await
  .map_err(internal)?;
  let snapshots = query("SELECT url, uuid_text(id) FROM snapshot WHERE owner = ?1 ORDER BY url", vec![owner])
    .await
    .map_err(internal)?;

  let items = rows
    .iter()
    .filter_map(|row| {
      Some(Row {
        kind: text(row.first())?,
        url: text(row.get(1))?,
        body: text(row.get(2)).and_then(|body| RawValue::from_string(body).ok()),
        deleted: text(row.get(3)),
      })
    })
    .collect();
  let snapshots = snapshots.iter().filter_map(|row| Some((text(row.first())?, text(row.get(1))?))).collect();

  json(StatusCode::OK, &Library { rev, items, snapshots })
}

pub async fn push(mut req: Request) -> Result<Response, HttpError> {
  let owner = Value::Blob(access::admitted(&req).await?);
  let bytes = req.body().contents().await.map_err(internal)?;
  if bytes.len() > MAX_REQUEST {
    return Err(fail(StatusCode::PAYLOAD_TOO_LARGE, "too_large"));
  }
  let push: Push =
    serde_json::from_slice(bytes).map_err(|_| fail(StatusCode::BAD_REQUEST, "invalid_payload"))?;
  if push.items.len() > MAX_ITEMS_PER_PUSH || !push.items.iter().all(Change::is_valid) {
    return Err(fail(StatusCode::BAD_REQUEST, "invalid_payload"));
  }

  let mut tx = Transaction::begin().map_err(|err| internal(format!("{err:?}")))?;
  match store(&mut tx, &owner, &push) {
    Ok(Outcome::Stored(rev)) => {
      tx.commit().map_err(|err| internal(format!("{err:?}")))?;
      json(StatusCode::OK, &json!({ "rev": rev }))
    }
    // Dropping the transaction rolls it back.
    Ok(Outcome::Stale) => Err(fail(StatusCode::CONFLICT, "conflict")),
    Ok(Outcome::Full) => Err(fail(StatusCode::INSUFFICIENT_STORAGE, "library_full")),
    Err(err) => Err(internal(err)),
  }
}

enum Outcome {
  Stored(i64),
  Stale,
  Full,
}

fn store(tx: &mut Transaction, owner: &Value, push: &Push) -> Result<Outcome, String> {
  let err = |err| format!("{err:?}");
  let own = || vec![owner.clone()];

  tx.execute("INSERT INTO library (owner) VALUES (?1) ON CONFLICT DO NOTHING", &own()).map_err(err)?;
  let advanced = tx
    .execute(
      "UPDATE library SET rev = rev + 1 WHERE owner = ?1 AND rev = ?2",
      &[owner.clone(), Value::Integer(push.rev)],
    )
    .map_err(err)?;
  if advanced == 0 {
    return Ok(Outcome::Stale);
  }

  let optional = |value: Option<&str>| value.map_or(Value::Null, |v| Value::Text(v.to_string()));
  for item in &push.items {
    let mut params = vec![owner.clone(), Value::Text(item.kind.clone()), Value::Text(item.url.clone())];
    if item.body.is_none() && item.deleted.is_none() {
      tx.execute("DELETE FROM item WHERE owner = ?1 AND kind = ?2 AND url = ?3", &params).map_err(err)?;
    } else {
      params.push(optional(item.body.as_ref().map(|b| b.get())));
      params.push(optional(item.deleted.as_deref()));
      tx.execute(
        "INSERT INTO item (owner, kind, url, body, deleted) VALUES (?1, ?2, ?3, ?4, ?5)
           ON CONFLICT (owner, kind, url) DO UPDATE SET body = excluded.body, deleted = excluded.deleted",
        &params,
      )
      .map_err(err)?;
    }
    // The page goes with the article.
    if item.kind == "article" && item.body.is_none() {
      tx.execute(
        "DELETE FROM snapshot WHERE owner = ?1 AND url = ?2",
        &[owner.clone(), Value::Text(item.url.clone())],
      )
      .map_err(err)?;
    }
  }

  let count = integer(&tx.query("SELECT COUNT(*) FROM item WHERE owner = ?1", &own()).map_err(err)?);
  if count > MAX_ITEMS_PER_USER {
    return Ok(Outcome::Full);
  }
  Ok(Outcome::Stored(push.rev + 1))
}
