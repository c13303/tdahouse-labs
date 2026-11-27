<?php
declare(strict_types=1);

function drawVideoRecord(?string $artwork, int $size, string $path): void
{
    $record = imagecreatetruecolor($size, $size);
    imagealphablending($record, false);
    $transparent = 127 << 24;
    imagefill($record, 0, 0, $transparent);
    imagesavealpha($record, true);
    if ($artwork !== null) {
        $image = @imagecreatefromwebp(artworkPath($artwork));
        if (!$image) {
            throw new RuntimeException('Artwork could not be read.');
        }
        $width = imagesx($image);
        $height = imagesy($image);
        $crop = min($width, $height);
        // Flatten transparent artwork over the same generic vinyl used by the player.
        $cover = imagecreatetruecolor($size, $size);
        imagealphablending($cover, false);
        imagecopyresampled($cover, $image, 0, 0, intdiv($width-$crop, 2), intdiv($height-$crop, 2), $size, $size, $crop, $crop);
    }
    $center = ($size - 1) / 2;
    $scale = 256 / $size;
    for ($y = 0; $y < $size; $y++) {
        for ($x = 0; $x < $size; $x++) {
            $radius = hypot($x - $center, $y - $center) * $scale;
            if ($radius >= 128 || $radius <= 4) {
                continue;
            }
            $generic = match (true) {
                $radius <= 28.16 => 0xbbb9af,
                $radius <= 34.56 => 0x161616,
                fmod($radius, 4) < 3 => 0x171717,
                default => 0x222222,
            };
            $color = $artwork === null ? $generic : imagecolorat($cover, $x, $y);
            $opacity = 1 - ($color >> 24) / 127;
            $shade = fmod($radius, 8) >= 7 ? 0.867 : 1;
            $alpha = (int) round(127 * (1 - min(1, (128 - $radius) / $scale, ($radius - 4) / 0.6)));
            $pixel = $alpha << 24;
            foreach ([16,8,0] as $shift) {
                $pixel |= (int) round($shade * ($opacity * (($color >> $shift) & 255)
                    + (1 - $opacity) * (($generic >> $shift) & 255))) << $shift;
            }
            imagesetpixel($record, $x, $y, $radius > 127 ? ($alpha << 24) | 0x080808 : $pixel);
        }
    }
    if (!imagepng($record, $path, 3)) {
        throw new RuntimeException('Could not prepare the record image.');
    }
}

function encodeVideo(array $job, string $audio, string $image, string $output, $lock, callable $progress, callable $checkActive): void
{
    [$width, $height] = VIDEO_PRESETS[$job['preset']];
    $size = videoRecordSize($job['preset']);
    $duration = sprintf('%.3F', $job['duration_ms'] / 1000);
    $start = sprintf('%.3F', $job['start_ms'] / 1000);
    $filter = "color=c=0x{$job['background']}:s={$width}x{$height}:r=30[bg];"
        . "[0:v]format=rgba,rotate=2*PI*t/8:ow=$size:oh=$size:fillcolor=none[record];"
        . '[bg][record]overlay=(W-w)/2:(H-h)/2:format=yuv420[video]';
    $command = ['/usr/bin/timeout','-k','5','45m','/usr/bin/nice','-n','15','/usr/bin/ffmpeg',
        '-hide_banner','-loglevel','error','-nostdin','-nostats','-stats_period','1','-progress','pipe:1',
        '-filter_complex_threads','1','-threads','1','-loop','1','-framerate','30','-i',$image,
        '-ss',$start,'-f','mp3','-threads','1','-i',$audio,'-filter_complex',$filter,
        '-map','[video]','-map','1:a:0','-t',$duration,'-shortest','-map_metadata','-1',
        '-c:v','libx264','-threads','2','-preset','ultrafast','-crf','22','-maxrate','8M','-bufsize','8M',
        '-pix_fmt','yuv420p','-c:a','aac','-b:a','320k','-movflags','+faststart','-f','mp4','-n',$output];
    $process = proc_open($command, [0=>['file','/dev/null','r'],1=>['pipe','w'],
        2=>['file','/dev/null','w'],3=>$lock], $pipes);
    if (!is_resource($process)) {
        throw new RuntimeException('FFmpeg could not start.');
    }
    $last = -1;
    $buffer = '';
    $nextCheck = 0;
    stream_set_blocking($pipes[1], false);
    try {
        while (!feof($pipes[1])) {
            $now = hrtime(true);
            if ($now >= $nextCheck) {
                $checkActive();
                $nextCheck = $now + 1000000000;
            }
            $read = [$pipes[1]];
            $write = $except = null;
            $ready = stream_select($read, $write, $except, 1);
            if ($ready === false) {
                throw new RuntimeException('FFmpeg progress could not be read.');
            }
            if ($ready === 0) {
                continue;
            }
            $buffer .= fread($pipes[1], 8192);
            $lines = explode("\n", $buffer);
            $buffer = array_pop($lines);
            foreach ($lines as $line) {
                if (preg_match('/\Aout_time_us=(\d+)/', $line, $match)) {
                    $percent = min(99, (int) floor((int) $match[1] / ($job['duration_ms'] * 10)));
                    if ($percent > $last) {
                        $progress($percent);
                        $last = $percent;
                    }
                }
            }
        }
    } catch (Throwable $error) {
        proc_terminate($process, 15);
        throw $error;
    } finally {
        fclose($pipes[1]);
        $status = proc_close($process);
    }
    if ($status !== 0 || !is_file($output) || filesize($output) === 0) {
        throw new RuntimeException('FFmpeg exited with status ' . $status . '.');
    }
}

function videoRecordSize(string $preset): int
{
    return min(VIDEO_PRESETS[$preset]);
}
