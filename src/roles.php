<?php
declare(strict_types=1);

const USER_ROLES = ['admin', 'house', 'editeur', 'auditeur', 'guest'];

function permissionsFor(string $role): array
{
    return match ($role) {
        'admin' => ['admin','manage','tag','review','download'],
        'house' => ['manage','tag','review','download'],
        'editeur' => ['tag','review','download'],
        'auditeur' => ['review'],
        default => [],
    };
}

function requirePermission(array $user, string $permission): void
{
    if (!in_array($permission, permissionsFor($user['role']), true)) {
        fail(403, 'You do not have permission to do that.');
    }
}

function createAccount(array $admin): array
{
    requirePermission($admin, 'admin');
    $name = strtolower(required('username', 64));
    $role = required('role', 16);
    if (!preg_match('/\A[a-z0-9_.-]{1,64}\z/', $name) || !in_array($role, USER_ROLES, true)) {
        fail(422, 'Enter a valid username and select a role.');
    }
    $password = bin2hex(random_bytes(18));
    try {
        sql('INSERT INTO users(username,password_hash,role) VALUES (?,?,?)',
            [$name,password_hash($password, PASSWORD_DEFAULT),$role]);
    } catch (PDOException $error) {
        if ((int) ($error->errorInfo[1] ?? 0) === 1062) {
            fail(409, 'That username already exists.');
        }
        throw $error;
    }
    return ['username'=>$name, 'password'=>$password];
}

function editableAccounts(array $admin): array
{
    requirePermission($admin, 'admin');
    return ['rows'=>sql('SELECT id,username,role FROM users
        WHERE disabled=0 AND hidden_from_authors=0 ORDER BY username')->fetchAll()];
}

function updateAccountRole(array $admin): array
{
    requirePermission($admin, 'admin');
    $id = identifier('user_id');
    $role = required('role', 16);
    if (!in_array($role, USER_ROLES, true)) {
        fail(422, 'Select a valid role.');
    }
    $account = sql("SELECT username FROM users WHERE id=? AND disabled=0 AND hidden_from_authors=0", [$id])->fetch();
    if (!$account) {
        fail(404, 'Account not found.');
    }
    if ($account['username'] === 'masterloveclub' || $id === (int) $admin['id']) {
        fail(403, 'This account’s role cannot be changed here.');
    }
    sql("UPDATE users SET role=? WHERE id=? AND disabled=0 AND hidden_from_authors=0", [$role,$id]);
    return ['user_id'=>$id, 'role'=>$role];
}

function resetAccountPassword(array $admin): array
{
    requirePermission($admin, 'admin');
    $name = strtolower(required('username', 64));
    $password = input('password', 256, false);
    if ($password === '') {
        fail(422, 'Enter a new password.');
    }
    $account = sql('SELECT id,username FROM users WHERE username=?', [$name])->fetch();
    if (!$account) {
        fail(404, 'Account not found.');
    }
    $hash = password_hash($password, PASSWORD_ARGON2ID);
    sql('UPDATE users SET password_hash=? WHERE id=?', [$hash,$account['id']]);
    if ((int) $account['id'] === (int) $admin['id']) {
        $_SESSION['password_stamp'] = hash('sha256', $hash);
    }
    return ['username'=>$account['username']];
}
