<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/bootstrap.php';
foreach (['audio','artwork','video','video-render'] as $module) {
    require_once ROOT . '/src/' . $module . '.php';
}

function renderVideoJob(array $job, $lock): void
{
    $base = videoDirectory() . '/' . $job['file_key'];
    $final = videoPath($job['file_key']);
    $failure = 'Video generation failed. Try generating it again.';
    try {
        $source = videoSource((int) $job['track_id'], (int) $job['version_id']);
        if ($source['artwork_key'] !== $job['artwork_key']) {
            $failure = 'Track artwork changed. Generate a video with the current artwork.';
            throw new RuntimeException('Artwork changed.');
        }
        // Reserve space for the capped video bitrate, audio and MP4 faststart rewriting.
        if (disk_free_space(videoDirectory()) < 128 * 1024 * 1024 + $job['duration_ms'] * 1100) {
            $failure = 'The server has insufficient space for this export.';
            throw new RuntimeException('Insufficient video storage.');
        }
        drawVideoRecord($job['artwork_key'], videoRecordSize($job['preset']), $base . '.png');
        encodeVideo($job, audioPath($source['file_key']), $base . '.png', $base . '.part', $lock,
            fn(int $percent) => sql("UPDATE video_exports SET progress=? WHERE id=?", [$percent,$job['id']]));
        if (!rename($base . '.part', $final)) {
            throw new RuntimeException('Video publish failed.');
        }
        $previous = completeVideoExport($job);
    } catch (Throwable $error) {
        @unlink($final);
        if ($error instanceof HttpError) {
            $failure = 'The track or audio version is unavailable.';
        }
        error_log('Video export ' . $job['id'] . ' failed (' . $error::class . ', ' . basename($error->getFile()) . ':' . $error->getLine() . ').');
        sql("UPDATE video_exports SET state='failed',error=? WHERE id=?", [$failure,$job['id']]);
    } finally {
        @unlink($base . '.png');
        @unlink($base . '.part');
    }
    foreach ($previous ?? [] as $key) {
        // An open download remains readable; cleanup retries any failed unlink.
        @unlink(videoPath($key));
    }
}

umask(0077);
try {
    $lockPath = videoDirectory() . '/worker.lock';
    $lock = fopen($lockPath, 'c');
    if (!$lock) {
        throw new RuntimeException('Worker lock unavailable.');
    }
    touch($lockPath);
    if (!flock($lock, LOCK_EX | LOCK_NB)) {
        exit(0);
    }
    // Any encoder left behind by a killed PHP worker still holds this same lock.
    sql("UPDATE video_exports SET state='failed',error='Generation was interrupted. Try again.' WHERE state='generating'");
    $deadline = time() + 50;
    while (time() < $deadline && ($job = sql("SELECT * FROM video_exports WHERE state='queued' ORDER BY id LIMIT 1")->fetch())) {
        sql("UPDATE video_exports SET state='generating' WHERE id=?", [$job['id']]);
        renderVideoJob($job, $lock);
    }
} catch (Throwable $error) {
    error_log('Video worker failed (' . $error::class . ', ' . basename($error->getFile()) . ':' . $error->getLine() . ').');
    exit(1);
}
