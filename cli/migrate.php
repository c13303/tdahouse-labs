<?php
require __DIR__ . '/../src/bootstrap.php';
try {
    if (!(int) sql("SELECT GET_LOCK(CONCAT(DATABASE(), ':migrate'), 10)")->fetchColumn()) {
        throw new RuntimeException('Migration lock unavailable.');
    }
    db()->exec('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(100) PRIMARY KEY, applied_at DATETIME DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB');
    foreach (glob(ROOT . '/migrations/*.sql') as $path) {
        $name = basename($path);
        if (sql('SELECT 1 FROM schema_migrations WHERE name=?', [$name])->fetchColumn()) {
            continue;
        }
        foreach (explode(';', file_get_contents($path)) as $query) {
            if (trim($query) !== '') {
                db()->exec($query);
            }
        }
        sql('INSERT INTO schema_migrations (name) VALUES (?)', [$name]);
        echo "Applied $name\n";
    }
} catch (Throwable $error) {
    fwrite(STDERR, "Migration failed. Check the database configuration and migration state.\n");
    exit(1);
}
