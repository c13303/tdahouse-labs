<?php
declare(strict_types=1);

function artworkPath(string $key): string
{
    if (!preg_match('/\A[a-f0-9]{48}\z/', $key)) {
        throw new RuntimeException('Invalid artwork key');
    }
    return audioDirectory() . '/' . $key . '.webp';
}

function artworkUploadLimit(): int
{
    return min(16 * 1024 * 1024, uploadLimits()['max_bytes']);
}

function storeArtwork(): string
{
    $file = $_FILES['artwork'] ?? [];
    $code = $file['error'] ?? UPLOAD_ERR_NO_FILE;
    if (in_array($code, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)) {
        fail(413, 'The artwork exceeds the server size limit.');
    }
    if ($code !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name'])) {
        fail(422, 'Choose a JPEG, PNG or WebP image.');
    }
    $path = $file['tmp_name'];
    if ($file['size'] > artworkUploadLimit()) {
        fail(413, 'The artwork exceeds the configured size limit.');
    }
    $info = @getimagesize($path);
    $decode = match ($info[2] ?? null) {
        IMAGETYPE_JPEG => 'imagecreatefromjpeg',
        IMAGETYPE_PNG => 'imagecreatefrompng',
        IMAGETYPE_WEBP => 'imagecreatefromwebp',
        default => null,
    };
    if (!$decode || !$info[0] || !$info[1]) {
        fail(422, 'Choose a valid JPEG, PNG or WebP image.');
    }
    [$width, $height] = $info;
    if ($width * $height > 16_000_000 || max($width, $height) > 16_384) {
        fail(422, 'Choose an image with at most 16 megapixels and 16,384 pixels per side.');
    }
    $image = @$decode($path);
    if (!$image) {
        fail(422, 'The artwork could not be decoded.');
    }
    $scale = min(1, 1024 / max($width, $height));
    $w = max(1, (int) round($width * $scale));
    $h = max(1, (int) round($height * $scale));
    $cover = imagecreatetruecolor($w, $h);
    imagealphablending($cover, false);
    imagesavealpha($cover, true);
    imagecopyresampled($cover, $image, 0, 0, 0, 0, $w, $h, $width, $height);
    $key = bin2hex(random_bytes(24));
    $destination = artworkPath($key);
    $mask = umask(0077);
    try {
        $written = @imagewebp($cover, $destination, 88);
    } finally {
        umask($mask);
    }
    if (!$written || !is_file($destination) || filesize($destination) === 0) {
        @unlink($destination);
        fail(507, 'Could not store the artwork.');
    }
    return $key;
}

function streamArtwork(int $track, int $user): void
{
    session_write_close();
    // Open under the same track lock used by replacement, so the file stays readable after unlink.
    db()->beginTransaction();
    try {
        $key = sql('SELECT artwork_key FROM tracks WHERE id=? AND deleted=0 AND (disabled=0 OR creator=?) FOR SHARE', [$track,$user])->fetchColumn();
        $file = $key ? @fopen(artworkPath($key), 'rb') : false;
    } finally {
        db()->commit();
    }
    if (!$file) {
        fail(404, 'Artwork not found.');
    }
    sendArtworkFile($file);
}

function sendArtworkFile($file): void
{
    header('Content-Type: image/webp');
    header('Content-Length: ' . fstat($file)['size']);
    if ($_SERVER['REQUEST_METHOD'] !== 'HEAD') {
        fpassthru($file);
    }
    fclose($file);
}
