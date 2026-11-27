ALTER TABLE tracks ADD CONSTRAINT tracks_master_fk FOREIGN KEY(master_id) REFERENCES versions(id);
