<?php
declare(strict_types=1);

function homepagePlayerSettings(?array $user = null, bool $save = false): array
{
    if ($user !== null) {
        requirePermission($user, 'admin');
    }
    if ($save) {
        $enabled = input('enabled', 1);
        $minimum = input('minimum_rating', 16);
        if (!in_array($enabled, ['', '1'], true) || !preg_match('/\A(?:[0-4](?:\.[0-9])?|5(?:\.0)?)\z/', $minimum)) {
            fail(422, 'Choose a minimum rating from 0 to 5 in steps of 0.1.');
        }
        sql('UPDATE homepage_player_settings SET enabled=?, minimum_rating=? WHERE id=1',
            [(int) $enabled, $minimum]);
    }
    $row = sql('SELECT enabled,minimum_rating FROM homepage_player_settings WHERE id=1')->fetch();
    $settings = ['enabled'=>(bool) ($row['enabled'] ?? false)];
    if ($user !== null) {
        $settings['minimum_rating'] = number_format((float) ($row['minimum_rating'] ?? 4), 1, '.', '');
    }
    return $settings;
}

function homepageEligibleTracks(?int $track = null, ?int $master = null, ?int $priority = null): PDOStatement
{
    $ratings = versionRatingSummarySql($track === null ? '' : 'WHERE version_id=?');
    $target = $track === null ? '' : 'AND t.id=? AND v.id=?';
    $priorityOrder = $priority === null ? '' : '(t.id=?) DESC,';
    $params = $track === null ? [] : [$master,$track,$master];
    if ($priority !== null) {
        $params[] = $priority;
    }
    return sql("SELECT t.id,t.title,t.artwork_key,v.id AS master_id,v.file_key,v.name
        FROM homepage_player_settings s
        JOIN tracks t ON t.deleted=0 AND t.disabled=0
        JOIN versions v ON v.id=t.master_id AND v.track_id=t.id AND v.deleted=0
        JOIN ($ratings) r ON r.version_id=v.id AND r.average>=s.minimum_rating
        WHERE s.id=1 AND s.enabled=1 $target
        ORDER BY $priorityOrder t.updated_at DESC,t.id DESC", $params);
}

function homepageHasAudio(string $key): bool
{
    $file = @fopen(audioPath($key), 'rb');
    if (!$file) {
        return false;
    }
    try {
        return mp3FrameStart($file) !== null;
    } finally {
        fclose($file);
    }
}

function homepagePlaylist(?int $requestedTrack = null): array
{
    $tracks = [];
    if (!homepagePlayerSettings()['enabled']) {
        return ['tracks'=>$tracks];
    }
    foreach (homepageEligibleTracks(priority: $requestedTrack) as $row) {
        if (!homepageHasAudio($row['file_key'])) {
            continue;
        }
        $query = http_build_query(['track'=>$row['id'], 'master'=>$row['master_id']]);
        $tracks[] = [
            'id'=>(string) $row['id'],
            'title'=>$row['title'],
            'audio'=>'api.php?action=homepage_audio&' . $query,
            'download'=>'api.php?action=homepage_audio&' . $query . '&download=1',
            'artwork'=>$row['artwork_key'] ? 'api.php?action=homepage_artwork&' . $query : null,
        ];
        if (count($tracks) === 200) {
            break;
        }
    }
    return ['tracks'=>$tracks];
}

function streamHomepageMedia(string $action): void
{
    $row = homepageEligibleTracks(identifier('track', $_GET), identifier('master', $_GET))->fetch();
    if (!$row) {
        fail(404, 'Media not found.');
    }
    if ($action === 'homepage_audio') {
        $download = ($_GET['download'] ?? '') === '1';
        streamAudioFile($row['file_key'], $download ? $row['title'] . ' - ' . $row['name'] : null, public: true);
        return;
    }
    $file = $row['artwork_key'] && homepageHasAudio($row['file_key'])
        ? @fopen(artworkPath($row['artwork_key']), 'rb') : false;
    if (!$file) {
        fail(404, 'Media not found.');
    }
    sendArtworkFile($file);
}
