<?php
declare(strict_types=1);

const VIDEO_PRESETS = ['story'=>[1080,1920], 'post'=>[1080,1080], 'youtube'=>[1920,1080]];
const VIDEO_RENDER_REVISION = 3;
const VIDEO_LIMIT_MS = 1800000;

function videoDirectory(): string
{
    return config()['video_directory'] ?? dirname(audioDirectory()) . '/video';
}

function videoWorkerAvailable(): bool
{
    $directory = videoDirectory();
    $heartbeat = @filemtime($directory . '/worker.lock');
    return $heartbeat !== false && $heartbeat >= time() - 180
        && is_writable($directory) && function_exists('proc_open');
}

function videoPath(string $key): string
{
    if (!preg_match('/\A[a-f0-9]{48}\z/', $key)) {
        throw new RuntimeException('Invalid video key.');
    }
    return videoDirectory() . '/' . $key . '.mp4';
}

function videoAvailability(): string
{
    return 'TIMESTAMPADD(DAY, s.retention_days, e.completed_at) > UTC_TIMESTAMP()';
}

function videoSource(int $track, int $version, bool $lock = false, ?int $user = null): array
{
    $row = sql('SELECT t.artwork_key,v.file_key FROM tracks t JOIN versions v ON v.track_id=t.id
        WHERE t.id=? AND v.id=? AND t.deleted=0 AND v.deleted=0'
        . ($user === null ? '' : ' AND (t.disabled=0 OR t.creator=?)')
        . ($lock ? ' FOR UPDATE' : ''), $user === null ? [$track,$version] : [$track,$version,$user])->fetch();
    if (!$row) {
        fail(404, 'This audio version is unavailable.');
    }
    return $row;
}

function videoAudioLength(string $path): int
{
    if (!is_file($path)) {
        fail(404, 'The original audio file is unavailable.');
    }
    $process = proc_open(['/usr/bin/timeout','-k','1','5','/usr/bin/ffprobe','-v','error','-f','mp3',
        '-select_streams','a:0','-show_entries','stream=duration','-of','csv=p=0',$path],
        [0=>['file','/dev/null','r'],1=>['pipe','w'],2=>['file','/dev/null','w']], $pipes);
    if (!is_resource($process)) {
        fail(503, 'Audio duration could not be checked.');
    }
    $duration = trim(stream_get_contents($pipes[1]));
    fclose($pipes[1]);
    if (proc_close($process) !== 0 || !is_numeric($duration) || (float) $duration <= 0) {
        fail(422, 'The audio duration could not be read.');
    }
    return (int) round((float) $duration * 1000);
}

function videoRangeInfo(array $user): array
{
    requirePermission($user, 'download');
    requirePermission($user, 'manage');
    $source = videoSource(identifier('track', $_GET), identifier('version', $_GET), user: (int) $user['id']);
    return ['length_ms'=>videoAudioLength(audioPath($source['file_key'])), 'limit_ms'=>VIDEO_LIMIT_MS];
}

function videoMilliseconds(string $field): int
{
    $raw = input($field, 12);
    if (!preg_match('/\A\d{1,8}(?:\.\d{1,3})?\z/', $raw)) {
        fail(422, 'Enter time in seconds, with up to three decimal places.');
    }
    return (int) round((float) $raw * 1000);
}

function queueVideo(array $user): array
{
    requirePermission($user, 'download');
    requirePermission($user, 'manage');
    if (!videoWorkerAvailable()) {
        fail(503, 'Video export is currently unavailable.');
    }
    $track = identifier('track');
    $version = identifier('version');
    $preset = required('preset', 12);
    $background = strtolower(required('background', 7));
    $full = input('full', 1);
    if (!isset(VIDEO_PRESETS[$preset]) || !preg_match('/\A#[0-9a-f]{6}\z/', $background)
        || !in_array($full, ['', '1'], true)) {
        fail(422, 'Choose valid video settings.');
    }
    $source = videoSource($track, $version, user: (int) $user['id']);
    $length = videoAudioLength(audioPath($source['file_key']));
    $start = $full ? 0 : videoMilliseconds('start');
    $duration = $full ? $length : videoMilliseconds('duration');
    if ($duration < 100 || $duration > VIDEO_LIMIT_MS || $start + $duration > $length) {
        fail(422, 'Choose a range within the audio (' . ($length / 1000) . ' seconds). Exports can run from 0.1 seconds to 30 minutes.');
    }
    $background = substr($background, 1);
    db()->beginTransaction();
    try {
        $source = videoSource($track, $version, true, (int) $user['id']);
        $fingerprint = hash('sha256', json_encode([VIDEO_RENDER_REVISION,$source,$preset,$start,$duration,$background], JSON_THROW_ON_ERROR));
        $rows = sql("SELECT e.id,e.state,e.file_key,e.fingerprint FROM video_exports e JOIN versions v ON v.id=e.version_id CROSS JOIN video_settings s
            WHERE s.id=1 AND e.track_id=? AND e.preset=?
            AND (e.export_slot=1 OR (e.export_slot=2 AND v.deleted=0 AND " . videoAvailability() . '))
            ORDER BY e.export_slot', [$track,$preset]);
        foreach ($rows as $row) {
            if ($row['state'] === 'completed' && !is_file(videoPath($row['file_key']))) {
                continue;
            }
            if ($row['fingerprint'] !== $fingerprint) {
                fail(409, $row['state'] === 'completed'
                    ? 'Delete the existing export for this format before generating another.'
                    : 'An export for this format is already queued or generating on this track.');
            }
            db()->commit();
            return ['id'=>$row['id'], 'state'=>$row['state']];
        }
        sql('INSERT INTO video_exports(track_id,version_id,artwork_key,fingerprint,preset,start_ms,duration_ms,background,file_key)
            VALUES (?,?,?,?,?,?,?,?,?)', [$track,$version,$source['artwork_key'],$fingerprint,$preset,$start,$duration,$background,bin2hex(random_bytes(24))]);
        $id = db()->lastInsertId();
        db()->commit();
        return ['id'=>(int) $id, 'state'=>'queued'];
    } catch (Throwable $error) {
        db()->rollBack();
        throw $error;
    }
}

final class VideoExportCanceled extends RuntimeException {}

function cancelVideo(array $user): array
{
    requirePermission($user, 'download');
    requirePermission($user, 'manage');
    $id = identifier('id');
    $track = identifier('track');
    if (sql("DELETE e FROM video_exports e JOIN tracks t ON t.id=e.track_id
        WHERE e.id=? AND e.track_id=? AND (t.disabled=0 OR t.creator=?) AND e.state IN ('queued','generating')",
        [$id,$track,$user['id']])->rowCount() === 0) {
        fail(409, 'This export is no longer queued or generating.');
    }
    return ['id'=>$id];
}

function deleteVideo(array $user): array
{
    requirePermission($user, 'download');
    requirePermission($user, 'manage');
    confirmDeletion();
    $id = identifier('id');
    $track = identifier('track');
    $key = sql("SELECT e.file_key FROM video_exports e JOIN tracks t ON t.id=e.track_id
        WHERE e.id=? AND e.track_id=? AND (t.disabled=0 OR t.creator=?) AND e.state='completed'",
        [$id,$track,$user['id']])->fetchColumn();
    if (!$key || !sql("DELETE e FROM video_exports e JOIN tracks t ON t.id=e.track_id
        WHERE e.id=? AND e.track_id=? AND (t.disabled=0 OR t.creator=?) AND e.state='completed'",
        [$id,$track,$user['id']])->rowCount()) {
        fail(404, 'This video is no longer available.');
    }
    @unlink(videoPath($key));
    return ['id'=>$id];
}

function completeVideoExport(array $job): array
{
    db()->beginTransaction();
    try {
        videoSource((int) $job['track_id'], (int) $job['version_id'], true);
        $params = [$job['track_id'],$job['preset']];
        $previous = sql('SELECT file_key FROM video_exports WHERE track_id=? AND preset=? AND export_slot=2 FOR UPDATE',
            $params)->fetchAll(PDO::FETCH_COLUMN);
        sql('DELETE FROM video_exports WHERE track_id=? AND preset=? AND export_slot=2', $params);
        if (sql("UPDATE video_exports SET state='completed',progress=100,completed_at=UTC_TIMESTAMP()
            WHERE id=? AND state='generating'", [$job['id']])->rowCount() === 0) {
            throw new VideoExportCanceled();
        }
        db()->commit();
        return $previous;
    } catch (Throwable $error) {
        db()->rollBack();
        throw $error;
    }
}

function listVideos(array $user): array
{
    requirePermission($user, 'download');
    $track = identifier('track', $_GET);
    $version = identifier('version', $_GET, true);
    $rows = sql("SELECT e.id,e.version_id,e.preset,e.start_ms,e.duration_ms,e.background,e.state,e.progress,e.error,e.file_key,t.master_id,v.name AS version_name,
            CAST(e.artwork_key AS BINARY) <=> CAST(t.artwork_key AS BINARY) AS current_artwork,
            TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), TIMESTAMPADD(DAY, s.retention_days, e.completed_at)) AS remaining
        FROM video_exports e JOIN tracks t ON t.id=e.track_id JOIN versions v ON v.id=e.version_id
        CROSS JOIN video_settings s WHERE s.id=1 AND t.id=? AND t.deleted=0 AND (t.disabled=0 OR t.creator=?)
        AND (e.state IN ('queued','generating')
        OR (v.deleted=0 AND (v.id=t.master_id OR v.id=?) AND e.state='failed' AND e.created_at > UTC_TIMESTAMP() - INTERVAL 1 DAY)
        OR (v.deleted=0 AND e.state='completed' AND " . videoAvailability() . ')) ORDER BY e.id DESC', [$track,$user['id'],$version]);
    $jobs = [];
    $master = null;
    foreach ($rows as $row) {
        if ($row['state'] === 'completed' && !is_file(videoPath($row['file_key']))) {
            continue;
        }
        $master = $row['master_id'];
        unset($row['file_key'], $row['master_id']);
        $jobs[] = $row;
    }
    return ['jobs'=>$jobs, 'master'=>$master, 'enabled'=>videoWorkerAvailable()];
}

function downloadVideo(array $user): void
{
    requirePermission($user, 'download');
    $row = sql("SELECT e.file_key,e.preset,v.name FROM video_exports e JOIN tracks t ON t.id=e.track_id
        JOIN versions v ON v.id=e.version_id CROSS JOIN video_settings s WHERE s.id=1 AND e.id=?
        AND t.deleted=0 AND (t.disabled=0 OR t.creator=?) AND v.deleted=0 AND e.state='completed' AND " . videoAvailability(), [identifier('id', $_GET),$user['id']])->fetch();
    if (!$row || !($file = @fopen(videoPath($row['file_key']), 'rb'))) {
        fail(404, 'This video is unavailable or has expired.');
    }
    // An open file descriptor keeps an in-flight download intact if cleanup unlinks the file.
    ini_set('zlib.output_compression', '0');
    header('Content-Type: video/mp4');
    header('Content-Length: ' . fstat($file)['size']);
    header("Content-Disposition: attachment; filename=\"video.mp4\"; filename*=UTF-8''" .
        rawurlencode($row['name'] . '-' . $row['preset'] . '.mp4'));
    if ($_SERVER['REQUEST_METHOD'] !== 'HEAD') {
        fpassthru($file);
    }
    fclose($file);
}

function purgeVideos(array $user): array
{
    requirePermission($user, 'admin');
    confirmDeletion();
    db()->beginTransaction();
    try {
        $rows = sql("SELECT id,file_key FROM video_exports WHERE state='completed' FOR UPDATE")->fetchAll();
        foreach (array_chunk(array_column($rows, 'id'), 500) as $ids) {
            $placeholders = implode(',', array_fill(0, count($ids), '?'));
            sql("DELETE FROM video_exports WHERE id IN ($placeholders)", $ids);
        }
        db()->commit();
    } catch (Throwable $error) {
        db()->rollBack();
        throw $error;
    }

    $pending = 0;
    foreach ($rows as $row) {
        $path = videoPath($row['file_key']);
        if (!@unlink($path) && is_file($path)) {
            $pending++;
        }
    }
    return videoSettings($user) + ['purged'=>count($rows), 'pending'=>$pending];
}

function videoSettings(array $user, bool $save = false): array
{
    requirePermission($user, 'admin');
    if ($save) {
        $days = identifier('days');
        if ($days > 30) {
            fail(422, 'Choose a retention period between 1 and 30 days.');
        }
        sql('UPDATE video_settings SET retention_days=? WHERE id=1', [$days]);
    }
    $count = $bytes = 0;
    foreach (sql("SELECT file_key FROM video_exports WHERE state='completed'") as $row) {
        $size = @filesize(videoPath($row['file_key']));
        if ($size !== false) {
            $count++;
            $bytes += $size;
        }
    }
    return ['days'=>(int) sql('SELECT retention_days FROM video_settings WHERE id=1')->fetchColumn(),
        'count'=>$count, 'bytes'=>$bytes];
}
