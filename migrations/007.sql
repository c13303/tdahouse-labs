CREATE TABLE IF NOT EXISTS notifications (
 recipient_id BIGINT UNSIGNED NOT NULL,
 activity_id BIGINT UNSIGNED NOT NULL,
 read_at DATETIME NULL,
 PRIMARY KEY (recipient_id, activity_id),
 INDEX (recipient_id, read_at),
 FOREIGN KEY (recipient_id) REFERENCES users(id),
 FOREIGN KEY (activity_id) REFERENCES activity_log(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
