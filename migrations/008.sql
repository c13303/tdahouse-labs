CREATE TABLE IF NOT EXISTS video_settings (
 id TINYINT UNSIGNED PRIMARY KEY,
 retention_days TINYINT UNSIGNED NOT NULL
) ENGINE=InnoDB;

INSERT IGNORE INTO video_settings VALUES (1,3);

CREATE TABLE IF NOT EXISTS video_exports (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 track_id BIGINT UNSIGNED NOT NULL,
 version_id BIGINT UNSIGNED NOT NULL,
 artwork_key CHAR(48) NULL,
 fingerprint CHAR(64) NOT NULL,
 preset VARCHAR(12) NOT NULL,
 start_ms INT UNSIGNED NOT NULL,
 duration_ms INT UNSIGNED NOT NULL,
 background CHAR(6) NOT NULL,
 file_key CHAR(48) NOT NULL UNIQUE,
 state ENUM('queued','generating','completed','failed') NOT NULL DEFAULT 'queued',
 progress TINYINT UNSIGNED NOT NULL DEFAULT 0,
 error VARCHAR(160) NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 completed_at DATETIME NULL,
 INDEX(state,id),
 INDEX(track_id,version_id,fingerprint,state,id),
 FOREIGN KEY(version_id) REFERENCES versions(id),
 FOREIGN KEY(track_id) REFERENCES tracks(id)
) ENGINE=InnoDB;
