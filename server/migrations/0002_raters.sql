-- Who poured a tea: the nickname a device wants to be shown with next to its ratings. One name for all houses, so
-- changing or removing it works everywhere at once. A rating whose device has no row here counts without a name.
CREATE TABLE raters (
  device   text     PRIMARY KEY,                     -- HMAC of the device id, the same as ratings.voter
  nick     text     NOT NULL,
  place    text,                                     -- plate '1'..'81' or one of REGIONS (app/api/types.ts)
  ai       smallint NOT NULL DEFAULT 0,              -- like designs.ai
  reviewed boolean  NOT NULL DEFAULT false,          -- an admin approved this nickname
  updated  bigint   NOT NULL
);
CREATE INDEX raters_queue  ON raters (updated) WHERE NOT reviewed;

-- the order of the list under a house; voter must not leave the server, so it cannot serve as the page mark
ALTER TABLE ratings ADD COLUMN n bigint GENERATED ALWAYS AS IDENTITY;
CREATE INDEX ratings_list  ON ratings (design, n);
CREATE INDEX ratings_voter ON ratings (voter);
