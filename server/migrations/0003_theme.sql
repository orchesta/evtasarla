-- The theme of the week (app/core/theme.ts): does the house belong to the one of the week it was published in?
ALTER TABLE designs ADD COLUMN themed boolean NOT NULL DEFAULT false;
CREATE INDEX designs_theme ON designs (week, bayes, id) WHERE pub AND themed;
