<?php
declare(strict_types=1);

ini_set('display_errors', '0');
require_once __DIR__ . '/../src/bootstrap.php';
require ROOT . '/src/write.php';
require ROOT . '/src/read.php';
require ROOT . '/src/messages.php';
require ROOT . '/src/audio.php';
require ROOT . '/src/artwork.php';
require ROOT . '/src/roles.php';
require ROOT . '/src/auth.php';
require ROOT . '/src/video.php';
require ROOT . '/src/video-cleanup.php';
require ROOT . '/src/homepage-player.php';

header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');

function jsonResponse(array $data, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE);
}

try {
    $method = $_SERVER['REQUEST_METHOD'];
    $action = input('action', 40, true, $_GET);
    if ($method === 'GET' && $action === 'homepage_player_config') {
        jsonResponse(homepagePlayerSettings());
        return;
    }
    if ($method === 'GET' && $action === 'homepage_playlist') {
        jsonResponse(homepagePlaylist(identifier('track', $_GET, true)));
        return;
    }
    if (in_array($method, ['GET', 'HEAD'], true) && in_array($action, ['homepage_audio', 'homepage_artwork'], true)) {
        streamHomepageMedia($action);
        return;
    }
    startSession();
    if ($method === 'POST') {
        verifyCsrf();
        if ($action === 'login') {
            jsonResponse(login());
            return;
        }
    }
    $user = currentUser();
    if ($method === 'GET' && $action === 'session') {
        jsonResponse(['user'=>$user, 'csrf'=>$_SESSION['csrf'], 'artwork_max_bytes'=>artworkUploadLimit()] + uploadLimits());
        return;
    }
    if (!$user) {
        fail(401, 'Sign in to continue.');
    }
    if ($method === 'POST') {
        if ($action === 'logout') {
            $_SESSION = [];
            session_destroy();
            $cookie = session_get_cookie_params();
            setcookie(session_name(), '', ['expires'=>1,'path'=>$cookie['path'],'secure'=>$cookie['secure'],'httponly'=>true,'samesite'=>'Lax']);
            jsonResponse([]);
            return;
        }
        if ($action === 'reset_user_password') {
            jsonResponse(resetAccountPassword($user));
            return;
        }
        session_write_close();
        if ($action === 'read_notification' || $action === 'read_all_notifications') {
            jsonResponse(readNotifications((int) $user['id'], $action === 'read_notification' ? identifier('id') : null));
            return;
        }
        if ($action === 'create_user') {
            jsonResponse(createAccount($user), 201);
            return;
        }
        if ($action === 'update_user_role') {
            jsonResponse(updateAccountRole($user));
            return;
        }
        if (in_array($action, ['upload', 'create_with_audio', 'set_artwork'], true) && !$_POST && !$_FILES && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 0) {
            fail(413, 'The upload exceeds the PHP request limit.');
        }
        if ($action === 'save_homepage_player_settings') {
            jsonResponse(homepagePlayerSettings($user, true));
            return;
        }
        if ($action === 'queue_video' || $action === 'save_video_settings') {
            jsonResponse($action === 'queue_video' ? queueVideo($user) : videoSettings($user, true));
            return;
        }
        if ($action === 'cancel_video' || $action === 'delete_video') {
            jsonResponse($action === 'cancel_video' ? cancelVideo($user) : deleteVideo($user));
            return;
        }
        if ($action === 'purge_videos') {
            jsonResponse(purgeVideos($user));
            return;
        }
        jsonResponse(mutate($action, $user));
        return;
    }
    if ($action === 'audio' && in_array($method, ['GET','HEAD'], true)) {
        $download = ($_GET['download'] ?? '') === '1';
        if ($download) {
            requirePermission($user, 'download');
        }
        streamAudio(identifier('version', $_GET), $download, (int) $user['id']);
        return;
    }
    if ($action === 'artwork' && in_array($method, ['GET','HEAD'], true)) {
        streamArtwork(identifier('track', $_GET), (int) $user['id']);
        return;
    }
    session_write_close();
    if ($action === 'video_download' && in_array($method, ['GET','HEAD'], true)) {
        downloadVideo($user);
        return;
    }
    if ($method !== 'GET') {
        fail(405, 'Method not allowed.');
    }
    if (in_array($action, ['library','track','video_exports','video_settings'], true)) {
        maybeCleanupVideos();
    }
    jsonResponse(match ($action) {
        'video_range' => videoRangeInfo($user),
        'video_exports' => listVideos($user),
        'video_settings' => videoSettings($user),
        'homepage_player_settings' => homepagePlayerSettings($user),
        'admin_users' => editableAccounts($user),
        'library' => library((int) $user['id']),
        'library_target' => library((int) $user['id'], identifier('track', $_GET)),
        'notification_count' => unreadNotifications((int) $user['id']),
        'notifications' => notifications((int) $user['id'], identifier('before', $_GET, true)),
        'track_messages' => trackMessages(identifier('track', $_GET), identifier('before_message', $_GET, true), (int) $user['id']),
        'master_discussion' => masterDiscussion(identifier('track', $_GET), (int) $user['id']),
        'track' => trackDetail(identifier('track', $_GET), (int) $user['id']),
        'activity' => activity(identifier('track', $_GET, true), (int) $user['id']),
        'tags' => ['rows'=>sql('SELECT name FROM tags WHERE LOCATE(?,name)>0 OR ?=\'\' ORDER BY name LIMIT 25',
            [$q=input('q',64,true,$_GET),$q])->fetchAll(PDO::FETCH_COLUMN)],
        'authors' => ['rows'=>sql('SELECT username FROM users WHERE disabled=0 AND hidden_from_authors=0 ORDER BY username')->fetchAll(PDO::FETCH_COLUMN)],
        default => fail(404, 'Unknown action.'),
    });
} catch (HttpError $error) {
    jsonResponse(['error'=>$error->getMessage()], $error->getCode());
} catch (Throwable $error) {
    error_log('TDAHouse request failed: ' . $error::class . ' at ' . basename($error->getFile()) . ':' . $error->getLine());
    jsonResponse(['error'=>'The server could not complete the request.'], 500);
}
