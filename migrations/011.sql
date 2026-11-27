ALTER TABLE tracks
 ADD COLUMN disabled BOOLEAN NOT NULL DEFAULT 0,
 ADD INDEX tracks_creator_disabled (creator, disabled, deleted);
