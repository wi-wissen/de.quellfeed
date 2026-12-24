//! Keeps the page fetcher out of the operator's own network.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use url::{Host, Url};

use trailbase_wasm::__wasi::sockets::instance_network::instance_network;
use trailbase_wasm::__wasi::sockets::ip_name_lookup::resolve_addresses;
use trailbase_wasm::__wasi::sockets::network::{ErrorCode, IpAddress};

pub fn is_public_v4(ip: Ipv4Addr) -> bool {
  let [a, b, c, _] = ip.octets();
  !(ip.is_private()
    || ip.is_loopback()
    || ip.is_link_local()
    || ip.is_broadcast()
    || ip.is_documentation()
    || ip.is_multicast()
    || a == 0
    || a >= 240
    || (a == 100 && (64..128).contains(&b))
    || (a == 192 && b == 0 && c == 0)
    || (a == 198 && (b == 18 || b == 19)))
}

pub fn is_public_v6(ip: Ipv6Addr) -> bool {
  if let Some(v4) = ip.to_ipv4_mapped() {
    return is_public_v4(v4);
  }
  let s = ip.segments();
  // Only global unicast, minus what tunnels an IPv4 address or is reserved.
  (s[0] & 0xe000) == 0x2000 && s[0] != 0x2002 && !(s[0] == 0x2001 && (s[1] == 0 || s[1] == 0xdb8))
}

pub fn is_public(ip: IpAddr) -> bool {
  match ip {
    IpAddr::V4(ip) => is_public_v4(ip),
    IpAddr::V6(ip) => is_public_v6(ip),
  }
}

/// What can be told from the address alone.
pub fn looks_public(url: &Url) -> bool {
  if !matches!(url.scheme(), "http" | "https") || !url.username().is_empty() || url.password().is_some() {
    return false;
  }
  if !matches!(url.port_or_known_default(), Some(80 | 443)) {
    return false;
  }
  match url.host() {
    Some(Host::Ipv4(ip)) => is_public_v4(ip),
    Some(Host::Ipv6(ip)) => is_public_v6(ip),
    Some(Host::Domain(name)) => {
      let name = name.trim_end_matches('.').to_ascii_lowercase();
      // A name without a dot is a neighbour, e.g. another container.
      name.contains('.')
        && ![".localhost", ".local", ".internal", ".lan", ".home.arpa"].iter().any(|end| name.ends_with(end))
    }
    None => false,
  }
}

/// Every address the name stands for has to be a public one.
pub fn resolves_public(url: &Url) -> Result<bool, String> {
  let Some(Host::Domain(name)) = url.host() else {
    return Ok(true);
  };
  let stream = resolve_addresses(&instance_network(), name).map_err(|err| format!("{err:?}"))?;
  let mut found = false;
  loop {
    match stream.resolve_next_address() {
      Ok(None) => return Ok(found),
      Ok(Some(address)) => {
        found = true;
        let ip = match address {
          IpAddress::Ipv4((a, b, c, d)) => IpAddr::V4(Ipv4Addr::new(a, b, c, d)),
          IpAddress::Ipv6((a, b, c, d, e, f, g, h)) => IpAddr::V6(Ipv6Addr::new(a, b, c, d, e, f, g, h)),
        };
        if !is_public(ip) {
          return Ok(false);
        }
      }
      Err(ErrorCode::WouldBlock) => stream.subscribe().block(),
      Err(err) => return Err(format!("{err:?}")),
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn refuses_the_neighbourhood() {
    for url in [
      "http://localhost/",
      "http://127.0.0.1/",
      "http://127.1/",
      "http://2130706433/",
      "http://0x7f.1/",
      "http://10.0.0.1/",
      "http://172.20.0.2/",
      "http://192.168.1.1/",
      "http://169.254.169.254/latest/",
      "http://100.64.0.1/",
      "http://0.0.0.0/",
      "http://[::1]/",
      "http://[fd00::1]/",
      "http://[fe80::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://[64:ff9b::7f00:1]/",
      "http://silo/",
      "http://db.internal/",
      "http://printer.local/",
      "http://example.com:9000/",
      "http://user:pw@example.com/",
      "file:///etc/passwd",
      "ftp://example.com/",
    ] {
      assert!(!looks_public(&Url::parse(url).unwrap()), "{url}");
    }
  }

  #[test]
  fn lets_the_web_through() {
    for url in [
      "https://example.com/feed",
      "http://example.com/",
      "https://93.184.215.14/",
      "https://[2606:4700::1111]/",
    ] {
      assert!(looks_public(&Url::parse(url).unwrap()), "{url}");
    }
  }
}
