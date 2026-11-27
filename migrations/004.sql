CREATE TABLE IF NOT EXISTS track_messages (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 track_id BIGINT UNSIGNED NOT NULL,
 author_id BIGINT UNSIGNED NOT NULL,
 master_version_id BIGINT UNSIGNED NULL,
 master_name VARCHAR(160) NULL,
 reply_to_id BIGINT UNSIGNED NULL,
 message TEXT NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at DATETIME NULL,
 deleted_at DATETIME NULL,
 INDEX(track_id,deleted_at,id),
 FOREIGN KEY (track_id) REFERENCES tracks(id),
 FOREIGN KEY (author_id) REFERENCES users(id),
 FOREIGN KEY (master_version_id) REFERENCES versions(id),
 FOREIGN KEY (reply_to_id) REFERENCES track_messages(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
