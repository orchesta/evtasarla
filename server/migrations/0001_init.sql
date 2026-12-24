-- evtasarla, PostgreSQL. Times are unix seconds. Enumerations are explained next to their column.

CREATE TABLE designs (
  id        text     PRIMARY KEY,                    -- 10 chars, [0-9a-z]
  key_hash  text     NOT NULL,                       -- SHA-256 of the edit key
  owner     text     NOT NULL,                       -- HMAC of the device id, 'seed' for the ready houses
  name      text     NOT NULL,
  author    text     NOT NULL,                       -- nickname, may be ''
  province  smallint,                                -- plate 1..81
  style     text     NOT NULL,
  parent    text,                                    -- remix source; kept even if the source is deleted, so no foreign key
  lang      text     NOT NULL,                       -- 'tr' | 'en', default language of the share page
  house     text     NOT NULL,                       -- validated House as JSON, always read and written as a whole
  usta      smallint,                                -- computed on the server
  og_img    text,                                    -- file keys
  thumb_img text,
  created   bigint   NOT NULL,
  updated   bigint   NOT NULL,
  week      integer  NOT NULL,                       -- Monday based week number, Turkey time
  listed    boolean  NOT NULL DEFAULT true,          -- false = link only
  status    smallint NOT NULL DEFAULT 0,             -- 0 visible, 1 hidden by reports or the AI moderator, 2 hidden by an admin
  pub       boolean  GENERATED ALWAYS AS (listed AND status = 0) STORED,
  reviewed  boolean  NOT NULL DEFAULT false,         -- an admin approved the current name and pictures
  ai        smallint NOT NULL DEFAULT 0,             -- what the AI moderator said: 0 not looked at, 1 fine, 2 a person should look
  rn        integer  NOT NULL DEFAULT 0,             -- rating count
  rsum      integer  NOT NULL DEFAULT 0,             -- rating sum
  bayes     double precision NOT NULL DEFAULT 3.5,
  hot       double precision NOT NULL DEFAULT 0,
  views     integer  NOT NULL DEFAULT 0,
  remixes   integer  NOT NULL DEFAULT 0,
  nrep      integer  NOT NULL DEFAULT 0              -- report count
);
-- One index per list. All are partial, so hidden and unlisted rows cost nothing.
CREATE INDEX designs_hot   ON designs (hot, id)               WHERE pub;
CREATE INDEX designs_new   ON designs (created, id)           WHERE pub;
CREATE INDEX designs_week  ON designs (week, bayes, id)       WHERE pub;
CREATE INDEX designs_top   ON designs (bayes, id)             WHERE pub AND rn >= 3;
CREATE INDEX designs_pnew  ON designs (province, created, id) WHERE pub;
CREATE INDEX designs_ptop  ON designs (province, bayes, id)   WHERE pub AND rn >= 3;
CREATE INDEX designs_snew  ON designs (style, created, id)    WHERE pub;
CREATE INDEX designs_stop  ON designs (style, bayes, id)      WHERE pub AND rn >= 3;
CREATE INDEX designs_remix ON designs (parent, created, id)   WHERE pub;
CREATE INDEX designs_owner ON designs (owner);
-- the lists of the admin page and of the AI moderator
CREATE INDEX designs_queue    ON designs (created, id) WHERE NOT reviewed;
CREATE INDEX designs_reported ON designs (nrep, id)    WHERE nrep > 0;
CREATE INDEX designs_hidden   ON designs (updated, id) WHERE status > 0;
CREATE INDEX designs_unread   ON designs (updated, id) WHERE ai = 0 AND NOT reviewed;
CREATE INDEX designs_flagged  ON designs (updated, id) WHERE ai = 2 AND NOT reviewed;

CREATE TABLE ratings (
  design text     NOT NULL REFERENCES designs ON DELETE CASCADE,
  voter  text     NOT NULL,                          -- HMAC of the device id
  net    text     NOT NULL,                          -- HMAC of (design, network): cannot be followed across designs
  stars  smallint NOT NULL CHECK (stars BETWEEN 1 AND 5),
  at     bigint   NOT NULL,
  PRIMARY KEY (design, voter)
);
CREATE INDEX ratings_net ON ratings (design, net);

CREATE TABLE reports (
  design text   NOT NULL REFERENCES designs ON DELETE CASCADE,
  voter  text   NOT NULL,
  net    text   NOT NULL,
  reason text   NOT NULL,
  note   text   NOT NULL DEFAULT '',
  at     bigint NOT NULL,
  PRIMARY KEY (design, voter)
);

CREATE TABLE limits (                                -- fixed window counters
  k   text    NOT NULL,
  win bigint  NOT NULL,                              -- end of the window
  n   integer NOT NULL,
  PRIMARY KEY (k, win)
);
CREATE TABLE bans (                                  -- devices that may no longer publish, rate, report or send photos
  device text   PRIMARY KEY,
  at     bigint NOT NULL
);

-- Province league per calendar month (Turkey time), rebuilt by a timer (league.ts).
CREATE TABLE league (
  month    text     NOT NULL,                        -- 'YYYY-MM'
  province smallint NOT NULL,
  designs  integer  NOT NULL,
  score    double precision NOT NULL,
  best     text,
  PRIMARY KEY (month, province)
);
CREATE TABLE league_run (
  month   text   PRIMARY KEY,
  updated bigint NOT NULL
);

CREATE TABLE counters (                              -- anonymous daily event counts, nothing else
  day   text    NOT NULL,                            -- 'YYYY-MM-DD', Turkey time
  event text    NOT NULL,
  n     integer NOT NULL,
  PRIMARY KEY (day, event)
);
CREATE TABLE settings (
  k text PRIMARY KEY,
  v text NOT NULL
);

-- Photos of real village houses, models for new parts. Never public, see photos.ts.
CREATE TABLE photo_sets (
  id       text     PRIMARY KEY,
  key_hash text     NOT NULL,                        -- SHA-256 of the key that takes the photos back
  owner    text     NOT NULL,                        -- HMAC of the device id
  province smallint,
  place    text     NOT NULL,                        -- district or village
  story    text     NOT NULL,
  credit   text     NOT NULL,                        -- how the sender wants to be named, '' = not at all
  lang     text     NOT NULL,
  consent  smallint NOT NULL,                        -- version of the permission text that was accepted
  created  bigint   NOT NULL,
  status   smallint NOT NULL DEFAULT 0               -- 0 waiting, 1 looked at: photos gone, text kept, 9 being deleted
);
CREATE INDEX photo_sets_status ON photo_sets (status, created, id);
CREATE INDEX photo_sets_owner  ON photo_sets (owner);
CREATE TABLE photos (
  set_id text     NOT NULL REFERENCES photo_sets ON DELETE CASCADE,
  n      smallint NOT NULL,                          -- the file is <set_id>/<n>.jpg
  bytes  integer  NOT NULL,
  PRIMARY KEY (set_id, n)
);

-- People who may open /yonetim (auth.ts).
CREATE TABLE admins (
  name     text   PRIMARY KEY,
  password text   NOT NULL,                          -- scrypt, see auth.ts
  created  bigint NOT NULL
);
CREATE TABLE admin_sessions (
  token_hash text   PRIMARY KEY,
  admin      text   NOT NULL REFERENCES admins ON DELETE CASCADE,
  created    bigint NOT NULL,
  seen       bigint NOT NULL
);
CREATE TABLE admin_log (
  id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at     bigint NOT NULL,
  admin  text   NOT NULL,
  action text   NOT NULL,
  target text   NOT NULL DEFAULT ''
);
