CREATE TABLE IF NOT EXISTS homepage_player_settings (
 id TINYINT UNSIGNED PRIMARY KEY,
 enabled BOOLEAN NOT NULL DEFAULT 0,
 minimum_rating DECIMAL(2,1) NOT NULL DEFAULT 4.0,
 CHECK (id = 1),
 CHECK (minimum_rating BETWEEN 0 AND 5)
) ENGINE=InnoDB;

INSERT IGNORE INTO homepage_player_settings (id) VALUES (1);
