-- Registers the primary 3D Skill Gomoku prototype ranked score board.
-- Additive and retry-safe.
INSERT INTO game_lb_boards (
  namespace, id, rules_version, direction,
  min_score, max_score, min_duration_ms, max_duration_ms, `open`
)
VALUES (
  'production', 'match-score-v1', 'v1', 'desc',
  0, 100000, 3000, 1800000, TRUE
)
ON DUPLICATE KEY UPDATE
  rules_version = VALUES(rules_version),
  direction = VALUES(direction),
  min_score = VALUES(min_score),
  max_score = VALUES(max_score),
  min_duration_ms = VALUES(min_duration_ms),
  max_duration_ms = VALUES(max_duration_ms),
  `open` = VALUES(`open`);
