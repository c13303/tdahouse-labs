<?php
declare(strict_types=1);

const ROOT = __DIR__ . '/..';

function config(): array
{
    static $settings;
    return $settings ??= require (PHP_SAPI === 'cli' || PHP_SAPI === 'cli-server'
        ? (getenv('TDAHOUSE_TEST_CONFIG') ?: ROOT . '/config/local.php')
        : ROOT . '/config/local.php');
}

function db(): PDO
{
    static $pdo;
    if (!$pdo) {
        $c = config();
        $pdo = new PDO($c['dsn'], $c['user'], $c['password'], [
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
        $pdo->exec("SET time_zone = '+00:00'");
    }
    return $pdo;
}

function sql(string $query, array $params = []): PDOStatement
{
    $statement = db()->prepare($query);
    $statement->execute($params);
    return $statement;
}

function audioDirectory(): string
{
    return config()['audio_directory'] ?? ROOT . '/storage/audio';
}

final class HttpError extends RuntimeException {}

function fail(int $code, string $message): never
{
    throw new HttpError($message, $code);
}
