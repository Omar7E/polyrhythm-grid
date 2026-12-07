CREATE TABLE players (
  id UUID PRIMARY KEY,
  token_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  home TEXT,
  xp INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE progress (
  player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE scores (
  id BIGSERIAL PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,
  variant TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL,
  accuracy REAL,
  duration_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX scores_board ON scores (mode, variant, score DESC);
CREATE INDEX scores_time ON scores (created_at);

-- How often each country is answered right or wrong, across everyone.
CREATE TABLE country_stats (
  code TEXT NOT NULL,
  skill TEXT NOT NULL,
  right_count INTEGER NOT NULL DEFAULT 0,
  wrong_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (code, skill)
);

CREATE TABLE daily_results (
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  puzzle TEXT NOT NULL,
  guesses JSONB NOT NULL DEFAULT '[]',
  done BOOLEAN NOT NULL DEFAULT FALSE,
  solved BOOLEAN NOT NULL DEFAULT FALSE,
  score INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (player_id, day, puzzle)
);
CREATE INDEX daily_board ON daily_results (day, puzzle, done);

CREATE TABLE challenges (
  code TEXT PRIMARY KEY,
  creator_id UUID REFERENCES players(id) ON DELETE SET NULL,
  mode TEXT NOT NULL,
  settings JSONB NOT NULL,
  seed BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE challenge_results (
  code TEXT NOT NULL REFERENCES challenges(code) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  score INTEGER NOT NULL,
  accuracy REAL,
  duration_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (code, player_id)
);
