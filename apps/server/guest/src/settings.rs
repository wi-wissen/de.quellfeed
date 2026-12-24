//! The operator's settings. The entrypoint writes them from the environment into one JSON file
//! that only this module can read.

use serde::Deserialize;

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Signup {
  /// Anyone with a confirmed address may use the server.
  Open,
  /// Anyone may register, an admin lets them in.
  Approval,
  /// Only an admin creates accounts.
  #[default]
  Closed,
}

impl Signup {
  pub fn name(self) -> &'static str {
    match self {
      Signup::Open => "open",
      Signup::Approval => "approval",
      Signup::Closed => "closed",
    }
  }
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Settings {
  pub signup: Signup,
  pub ai_base_url: String,
  pub ai_api_key: String,
  pub ai_model: String,
  /// Requests per user and day, 0 for no limit.
  pub ai_daily_limit: i64,
  /// For tests only: lets the page fetcher reach this machine.
  pub allow_private_hosts: bool,
}

impl Settings {
  /// Without a readable file everything is off and nobody can register.
  pub fn load() -> Self {
    match trailbase_wasm::fs::read_file("/quell.json") {
      Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|err| {
        eprintln!("[quell] settings are unreadable: {err}");
        Self::default()
      }),
      Err(err) => {
        eprintln!("[quell] no settings: {err}");
        Self::default()
      }
    }
  }

  pub fn has_ai(&self) -> bool {
    !self.ai_base_url.is_empty() && !self.ai_api_key.is_empty() && !self.ai_model.is_empty()
  }
}
