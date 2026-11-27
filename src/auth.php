<?php
declare(strict_types=1);

function startSession(): void
{
    $lifetime = 30 * 86400;
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.gc_maxlifetime', (string) $lifetime);
    if (PHP_SAPI !== 'cli-server' && !config()['secure_cookie']) {
        throw new RuntimeException('Secure cookies are required');
    }
    session_save_path(config()['session_directory'] ?? ROOT . '/storage/sessions');
    session_name('TDAHOUSE');
    session_set_cookie_params([
        'lifetime' => $lifetime, 'path' => '/', 'secure' => config()['secure_cookie'],
        'httponly' => true, 'samesite' => 'Lax',
    ]);
    if (!session_start()) {
        throw new RuntimeException('Session storage unavailable');
    }
    $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
}

function currentUser(): ?array
{
    if (!isset($_SESSION['uid']) || ($_SESSION['expires'] ?? 0) <= time()) {
        return null;
    }
    $user = sql('SELECT id,username,role FROM users WHERE id=? AND disabled=0 AND SHA2(password_hash,256)=?',
        [$_SESSION['uid'], $_SESSION['password_stamp']])->fetch();
    return $user ? $user + ['permissions'=>permissionsFor($user['role'])] : null;
}

function verifyCsrf(): void
{
    if (!hash_equals($_SESSION['csrf'], $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '')) {
        fail(403, 'Refresh the page and try again.');
    }
}

function login(): array
{
    $name = strtolower(trim(input('username', 64)));
    $password = input('password', 256, false);
    $now = time();
    // Each atomic increment reserves an attempt before password verification.
    foreach ([
        [hash('sha256', 'ip:' . ($_SERVER['REMOTE_ADDR'] ?? '')), 30],
        [hash('sha256', 'name:' . $name), 10],
    ] as [$bucket,$limit]) {
        sql('INSERT INTO login_limits VALUES (?,?,1) ON DUPLICATE KEY UPDATE
            attempts=IF(window_start<=?,1,LEAST(attempts+1,1000000)),
            window_start=IF(window_start<=?, ?,window_start)', [$bucket,$now,$now-900,$now-900,$now]);
        if ((int) sql('SELECT attempts FROM login_limits WHERE bucket=?', [$bucket])->fetchColumn() > $limit) {
            header('Retry-After: 900');
            fail(429, 'Too many attempts. Try again in 15 minutes.');
        }
    }
    if (random_int(1, 100) === 1) {
        sql('DELETE FROM login_limits WHERE window_start<?', [$now-86400]);
    }
    $row = sql('SELECT * FROM users WHERE username=?', [$name])->fetch();
    $valid = password_verify($password, $row['password_hash'] ?? '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2uheWG/igi.');
    if (!$valid || !$row || $row['disabled']) {
        fail(401, 'Invalid username or password.');
    }
    session_regenerate_id(true);
    $_SESSION = [
        'uid' => $row['id'], 'expires' => $now + 30 * 86400,
        'password_stamp' => hash('sha256', $row['password_hash']),
        'csrf' => bin2hex(random_bytes(32)),
    ];
    return ['user' => currentUser(), 'csrf' => $_SESSION['csrf']];
}
