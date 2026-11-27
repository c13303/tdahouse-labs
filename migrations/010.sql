DELETE older FROM video_exports older JOIN video_exports newer
 ON newer.track_id=older.track_id AND newer.preset=older.preset
 AND newer.state='completed' AND (newer.completed_at>older.completed_at
 OR (newer.completed_at=older.completed_at AND newer.id>older.id))
 WHERE older.state='completed';

DELETE older FROM video_exports older JOIN video_exports newer
 ON newer.track_id=older.track_id AND newer.preset=older.preset
 AND (newer.state='generating' OR (newer.state='queued' AND newer.id>older.id))
 WHERE older.state='queued';

ALTER TABLE video_exports
 ADD COLUMN export_slot TINYINT GENERATED ALWAYS AS
 (CASE WHEN state IN ('queued','generating') THEN 1 WHEN state='completed' THEN 2 END) STORED,
 ADD UNIQUE KEY video_export_slot (track_id,preset,export_slot);
