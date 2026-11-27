<?php
declare(strict_types=1);

function uploadLimits(): array
{
    $fileLimit = ini_parse_quantity(ini_get('upload_max_filesize'));
    $postLimit = ini_parse_quantity(ini_get('post_max_size'));
    $max = (int) config()['max_bytes'];
    if ($fileLimit > 0) {
        $max = min($max, $fileLimit);
    }
    if ($postLimit > 0) {
        $max = min($max, max(0, $postLimit - 65536));
    }
    return ['max_bytes' => $max, 'php_file_bytes' => $fileLimit, 'php_post_bytes' => $postLimit];
}

function frameLength(string $data, int $offset): int
{
    if (strlen($data) < $offset + 4) {
        return 0;
    }
    $header = unpack('N', $data, $offset)[1];
    $version = ($header >> 19) & 3;
    $layer = ($header >> 17) & 3;
    $bitrate = ($header >> 12) & 15;
    $sample = ($header >> 10) & 3;
    if (($header & 0xffe00000) !== 0xffe00000 || $layer !== 1 || $version === 1
        || $bitrate === 0 || $bitrate === 15 || $sample === 3) {
        return 0;
    }
    $rates = $version === 3
        ? [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320]
        : [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160];
    $frequency = [44100,48000,32000][$sample] >> match ($version) { 3 => 0, 2 => 1, default => 2 };
    return intdiv(($version === 3 ? 144000 : 72000) * $rates[$bitrate], $frequency) + (($header >> 9) & 1);
}

function validMp3(string $path): bool
{
    $handle = fopen($path, 'rb');
    try {
        $head = fread($handle, 10);
        $start = 0;
        if (strlen($head) === 10 && str_starts_with($head, 'ID3')) {
            for ($i = 6; $i < 10; $i++) {
                if (ord($head[$i]) > 127) {
                    return false;
                }
                $start = ($start << 7) | ord($head[$i]);
            }
            $start += 10 + (ord($head[3]) === 4 && (ord($head[5]) & 16) ? 10 : 0);
        }
        if (fseek($handle, $start) !== 0) {
            return false;
        }
        $sample = fread($handle, 65536);
        for ($i = 0, $limit = strlen($sample) - 4; $i < $limit; $i++) {
            if ($sample[$i] !== "\xff") {
                continue;
            }
            $first = frameLength($sample, $i);
            $second = $first ? frameLength($sample, $i + $first) : 0;
            if ($second && frameLength($sample, $i + $first + $second)) {
                return true;
            }
        }
        return false;
    } finally {
        fclose($handle);
    }
}

function storeUpload(): string
{
    $file = $_FILES['audio'] ?? [];
    $code = $file['error'] ?? UPLOAD_ERR_NO_FILE;
    if ($code !== UPLOAD_ERR_OK) {
        match ($code) {
            UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE => fail(413, 'The upload exceeds the server size limit.'),
            UPLOAD_ERR_NO_TMP_DIR, UPLOAD_ERR_CANT_WRITE, UPLOAD_ERR_EXTENSION => fail(507, 'The server could not store the upload.'),
            default => fail(422, 'Select an MP3 and complete the upload.'),
        };
    }
    $tmp = $file['tmp_name'];
    if (!is_uploaded_file($tmp) || $file['size'] < 1 || $file['size'] > config()['max_bytes']) {
        fail(413, 'The MP3 exceeds the configured size limit or is empty.');
    }
    if (strtolower(pathinfo($file['name'], PATHINFO_EXTENSION)) !== 'mp3'
        || !in_array((new finfo(FILEINFO_MIME_TYPE))->file($tmp), ['audio/mpeg','audio/mp3','application/octet-stream'], true)
        || !validMp3($tmp)) {
        fail(422, 'Choose a valid MPEG Layer III (.mp3) file.');
    }
    $free = disk_free_space(audioDirectory());
    if ($free === false || $free < $file['size'] + 64 * 1024 * 1024) {
        fail(507, 'Insufficient audio storage.');
    }
    $key = bin2hex(random_bytes(24));
    $path = audioPath($key);
    if (!move_uploaded_file($tmp, $path)) {
        fail(507, 'Could not store the MP3.');
    }
    if (!chmod($path, 0600)) {
        @unlink($path);
        fail(507, 'Could not secure the stored MP3.');
    }
    return $key;
}

function audioPath(string $key): string
{
    if (!preg_match('/\A[a-f0-9]{48}\z/', $key)) {
        throw new RuntimeException('Invalid audio key');
    }
    return audioDirectory() . '/' . $key . '.mp3';
}

function streamAudio(int $id, bool $download): void
{
    $row = sql('SELECT v.file_key,v.name FROM versions v JOIN tracks t ON t.id=v.track_id
        WHERE v.id=? AND v.deleted=0 AND t.deleted=0', [$id])->fetch();
    if (!$row || !($file = @fopen(audioPath($row['file_key']), 'rb'))) {
        fail(404, 'Audio not found.');
    }
    session_write_close();
    $size = fstat($file)['size'];
    $start = 0;
    $end = $size - 1;
    header('Accept-Ranges: bytes');
    $range = $_SERVER['HTTP_RANGE'] ?? '';
    if ($range !== '') {
        if (!preg_match('/\Abytes=(\d*)-(\d*)\z/', $range, $m) || ($m[1] === '' && $m[2] === '')
            || ($m[1] === '' && (int) $m[2] === 0)) {
            header("Content-Range: bytes */$size");
            http_response_code(416);
            fclose($file);
            return;
        }
        if ($m[1] === '') {
            $start = max(0, $size - (int) $m[2]);
        } else {
            $start = (int) $m[1];
            $end = $m[2] === '' ? $end : min($end, (int) $m[2]);
        }
        if ($start > $end) {
            header("Content-Range: bytes */$size");
            http_response_code(416);
            fclose($file);
            return;
        }
        http_response_code(206);
        header("Content-Range: bytes $start-$end/$size");
    }
    ini_set('zlib.output_compression', '0');
    $length = $end - $start + 1;
    header('Content-Type: audio/mpeg');
    header('Content-Length: ' . $length);
    if ($download) {
        header("Content-Disposition: attachment; filename=\"audio.mp3\"; filename*=UTF-8''" . rawurlencode($row['name'] . '.mp3'));
    }
    if ($_SERVER['REQUEST_METHOD'] !== 'HEAD') {
        fseek($file, $start);
        while ($length > 0 && !connection_aborted()) {
            $chunk = fread($file, min($length, 131072));
            if ($chunk === false || $chunk === '') {
                break;
            }
            echo $chunk;
            $length -= strlen($chunk);
        }
    }
    fclose($file);
}
