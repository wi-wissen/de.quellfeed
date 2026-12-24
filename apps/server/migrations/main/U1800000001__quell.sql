-- Who may use this server. The row appears when a confirmed user signs in for the first
-- time (see guest/src/access.rs); in approval mode an admin sets `approved` to 1 here.
CREATE TABLE access (
  user      BLOB PRIMARY KEY NOT NULL REFERENCES _user(id) ON DELETE CASCADE,
  email     TEXT NOT NULL,
  approved  INTEGER NOT NULL DEFAULT 0 CHECK (approved IN (0, 1)),
  requested INTEGER NOT NULL DEFAULT (UNIXEPOCH())
) STRICT;

-- One counter per library. Every write names the revision it was based on, so two devices
-- can never overwrite each other's changes unseen.
CREATE TABLE library (
  owner BLOB PRIMARY KEY NOT NULL REFERENCES _user(id) ON DELETE CASCADE,
  rev   INTEGER NOT NULL DEFAULT 0
) STRICT;

-- Feeds and articles, identified by their address. `body` is the app's own JSON; the server
-- stores it and does not interpret it. A row with `deleted` is a grave: it tells the other
-- devices that something is gone.
CREATE TABLE item (
  owner   BLOB NOT NULL REFERENCES _user(id) ON DELETE CASCADE,
  kind    TEXT NOT NULL CHECK (kind IN ('feed', 'article')),
  url     TEXT NOT NULL,
  body    TEXT,
  deleted TEXT,
  PRIMARY KEY (owner, kind, url)
) STRICT, WITHOUT ROWID;

-- The readable text of a saved page, as the browser extension saw it. The file itself is in
-- the uploads folder, or in S3 when that is switched on.
CREATE TABLE snapshot (
  id      BLOB PRIMARY KEY NOT NULL CHECK (is_uuid_v7(id)) DEFAULT (uuid_v7()),
  owner   BLOB NOT NULL REFERENCES _user(id) ON DELETE CASCADE,
  url     TEXT NOT NULL,
  page    TEXT NOT NULL CHECK (jsonschema('std.FileUpload', page)),
  created INTEGER NOT NULL DEFAULT (UNIXEPOCH())
) STRICT;
CREATE UNIQUE INDEX snapshot_owner_url ON snapshot (owner, url);
-- A page saved again replaces the old one.
CREATE TRIGGER snapshot_replace BEFORE INSERT ON snapshot BEGIN
  DELETE FROM snapshot WHERE owner = NEW.owner AND url = NEW.url;
END;

-- How often each user has used the AI today.
CREATE TABLE ai_usage (
  user  BLOB NOT NULL REFERENCES _user(id) ON DELETE CASCADE,
  day   INTEGER NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user, day)
) STRICT, WITHOUT ROWID;
