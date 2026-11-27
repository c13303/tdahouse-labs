<?php
require __DIR__ . '/../src/bootstrap.php';
require ROOT . '/src/roles.php';

function passwordPrompt(string $label): string
{
    if (!stream_isatty(STDIN)) {
        throw new RuntimeException('A terminal is required.');
    }
    system('stty -echo', $status);
    if ($status !== 0) {
        throw new RuntimeException('Could not disable terminal echo.');
    }
    try {
        fwrite(STDERR, $label);
        return rtrim((string) fgets(STDIN), "\r\n");
    } finally {
        system('stty echo');
        fwrite(STDERR, "\n");
    }
}

try {
    $command = $argv[1] ?? '';
    $name = $argv[2] ?? '';
    if ($command === 'list') {
        foreach (sql('SELECT username,role,disabled FROM users ORDER BY username') as $user) {
            echo implode("\t", [$user['username'], $user['role'], $user['disabled'] ? 'disabled' : 'active']) . PHP_EOL;
        }
        exit;
    }
    $generate = in_array($command, ['create', 'password'], true) && end($argv) === '--generate';
    $arguments = $generate ? array_slice($argv, 0, -1) : $argv;
    $count = count($arguments);
    $role = $arguments[3] ?? 'house';
    if (!preg_match('/\A[a-zA-Z0-9_.-]{1,64}\z/', $name)
        || !in_array($command, ['create', 'password', 'disable', 'enable', 'role'], true)
        || !in_array($role, USER_ROLES, true) || $count > 4
        || ($count === 4 && !in_array($command, ['create', 'role'], true))
        || ($command === 'role' && $count !== 4)) {
        throw new RuntimeException('Usage: users.php list | create USER [admin|house|editeur|auditeur|guest] [--generate] | password USER [--generate] | disable USER | enable USER | role USER admin|house|editeur|auditeur|guest');
    }
    $exists = sql('SELECT id FROM users WHERE username=?', [$name])->fetchColumn();
    if (($command === 'create') === (bool) $exists) {
        throw new RuntimeException($exists ? 'User already exists.' : 'User not found.');
    }
    if (in_array($command, ['create', 'password'], true)) {
        if ($generate) {
            if (!stream_isatty(STDOUT)) {
                throw new RuntimeException('Password generation requires an interactive output terminal.');
            }
            $password = bin2hex(random_bytes(18));
        } else {
            $password = passwordPrompt('Password: ');
            if (strlen($password) < 12 || strlen($password) > 72 || str_contains($password, "\0")
                || $password !== passwordPrompt('Confirm password: ')) {
                throw new RuntimeException('Passwords must match and contain 12–72 bytes.');
            }
        }
        $hash = password_hash($password, PASSWORD_DEFAULT);
        $command === 'create'
            ? sql('INSERT INTO users (username,password_hash,role) VALUES (?,?,?)', [$name,$hash,$role])
            : sql('UPDATE users SET password_hash=? WHERE id=?', [$hash,$exists]);
    } elseif ($command === 'role') {
        sql('UPDATE users SET role=? WHERE id=?', [$role,$exists]);
    } else {
        sql('UPDATE users SET disabled=? WHERE id=?', [(int) ($command === 'disable'),$exists]);
    }
    echo "Updated $name.\n";
    if ($generate) {
        echo "Generated password: $password\n";
    }
} catch (Throwable $error) {
    fwrite(STDERR, ($error instanceof PDOException ? 'Database operation failed.' : $error->getMessage()) . PHP_EOL);
    exit(1);
}
