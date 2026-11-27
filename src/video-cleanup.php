<?php
declare(strict_types=1);

function maybeCleanupVideos(): void
{
    $directory = videoDirectory();
    $stamp = $directory . '/cleanup.stamp';
    $last = @filemtime($stamp);
    if ($last !== false && $last > time() - 3600) {
        return;
    }
    $lock = @fopen($directory . '/worker.lock', 'r+');
    if (!$lock) {
        return;
    }
    try {
        if (!flock($lock, LOCK_EX | LOCK_NB)) {
            return;
        }
        clearstatcache(true, $stamp);
        $last = @filemtime($stamp);
        if ($last === false || $last <= time() - 3600) {
            // Throttle repeated failures as well as successful cleanup runs.
            if (touch($stamp)) {
                cleanupVideoExports();
            }
        }
    } catch (Throwable $error) {
        error_log('Video cleanup failed (' . $error::class . ', ' . basename($error->getFile()) . ':' . $error->getLine() . ').');
    } finally {
        fclose($lock);
    }
}

function cleanupVideoExports(): void
{
    db()->beginTransaction();
    try {
        sql('SELECT retention_days FROM video_settings WHERE id=1 FOR UPDATE')->fetchColumn();
        $rows = sql("SELECT e.id,e.file_key FROM video_exports e JOIN tracks t ON t.id=e.track_id
            JOIN versions v ON v.id=e.version_id CROSS JOIN video_settings s WHERE s.id=1 AND e.state <> 'generating'
            AND (t.deleted=1 OR v.deleted=1 OR (e.state='completed' AND NOT (" . videoAvailability() . "))
            OR (e.state='failed' AND e.created_at <= UTC_TIMESTAMP() - INTERVAL 1 DAY))");
        foreach ($rows as $row) {
            $path = videoPath($row['file_key']);
            if (!is_file($path) || @unlink($path)) {
                sql('DELETE FROM video_exports WHERE id=?', [$row['id']]);
            }
        }
        db()->commit();
    } catch (Throwable $error) {
        db()->rollBack();
        throw $error;
    }

    $published = array_fill_keys(sql("SELECT file_key FROM video_exports WHERE state='completed'")
        ->fetchAll(PDO::FETCH_COLUMN), true);
    foreach (new DirectoryIterator(videoDirectory()) as $file) {
        if (!$file->isFile() || !preg_match('/\A([a-f0-9]{48})\.(mp4|part|png)\z/', $file->getFilename(), $match)) {
            continue;
        }
        if ($match[2] !== 'mp4' || !isset($published[$match[1]])) {
            @unlink($file->getPathname());
        }
    }
}
