ALTER TABLE users MODIFY role ENUM('admin','user','house','editeur','auditeur','guest') NOT NULL DEFAULT 'house';
UPDATE users SET role='house' WHERE role IN ('user','admin') AND username<>'masterloveclub';
UPDATE users SET role='admin' WHERE username='masterloveclub';
ALTER TABLE users MODIFY role ENUM('admin','house','editeur','auditeur','guest') NOT NULL DEFAULT 'house';
