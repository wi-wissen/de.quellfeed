//! What Quell Feed adds to TrailBase: who may use the server, the library sync, the AI relay
//! and the page fetcher for the web app. Accounts, passwords, e-mails, files and the admin
//! interface are TrailBase's own.

mod access;
mod ai;
mod fetch;
mod guard;
mod library;
mod settings;

use serde::Serialize;
use trailbase_wasm::http::{HttpError, HttpRoute, Response, StatusCode, routing};
use trailbase_wasm::{Guest, export};

struct Quell;

impl Guest for Quell {
  fn http_handlers() -> Vec<HttpRoute> {
    vec![
      routing::get("/quell/info", access::info),
      routing::get("/quell/me", access::me),
      routing::get("/quell/library", library::pull),
      routing::post("/quell/library", library::push),
      routing::post("/quell/ai/chat/completions", ai::relay),
      routing::get("/quell/fetch", fetch::page),
    ]
  }
}

export!(Quell);

/// Errors are a status and a short code. Details stay in the server's log.
pub fn fail(status: StatusCode, code: &str) -> HttpError {
  HttpError::message(status, code)
}

pub fn internal(err: impl std::fmt::Display) -> HttpError {
  eprintln!("[quell] {err}");
  fail(StatusCode::INTERNAL_SERVER_ERROR, "server_error")
}

pub fn json(status: StatusCode, value: &impl Serialize) -> Result<Response, HttpError> {
  let body = serde_json::to_vec(value).map_err(internal)?;
  trailbase_wasm::http::Response::builder()
    .status(status)
    .header("content-type", "application/json")
    .header("cache-control", "no-store")
    .body(body.into())
    .map_err(internal)
}
