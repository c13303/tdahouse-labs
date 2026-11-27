SET @master_fk = (
 SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS
 WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='tracks' AND CONSTRAINT_NAME='tracks_master_fk'
);
SET @migration = IF(@master_fk=0, 'ALTER TABLE tracks ADD CONSTRAINT tracks_master_fk FOREIGN KEY(master_id) REFERENCES versions(id)', 'DO 0');
PREPARE migration_statement FROM @migration;
EXECUTE migration_statement;
DEALLOCATE PREPARE migration_statement;
