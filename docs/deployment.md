# Deployment and maintenance

TDAHouse Labs runs under the existing Apache mod_php runtime as `www-data`, with the administrator's approval. Use the dedicated MySQL database and restricted database user. Keep application secrets, sessions and MP3s outside `public/`. Other PHP applications running under the same Unix identity share its access to these paths.

## Filesystem access

The project root allows the existing `www-data` group to traverse it. The web root is readable by that group, and the deployment files are mode `0640`, owned by `tdahouse-agent:www-data`. Named POSIX ACLs grant `www-data` traversal of `src`, `config` and `storage`, read access to the PHP source and `config/local.php`, and read/write/traversal rights to `storage/audio` and `storage/sessions`. The runtime receives no write access to source or credentials. MP3s are stored with mode `0600`.

If permissions need reapplying and `setfacl` is available, run from the project directory as the owner:

```sh
setfacl -m u:www-data:--x src config storage
setfacl -m u:www-data:r-- src/*.php config/local.php
setfacl -m u:www-data:rwx storage/audio storage/sessions
```

If the credentials file is replaced, reapply its ACL. Keep Codex credentials outside the project and outside the document root.

## Publish an update

```sh
cd /var/www/tdahouse-labs
php cli/migrate.php
install -d -m 2750 public/fonts
install -m 0640 app-public/fonts/* public/fonts/
install -m 0640 app-public/*.js app-public/*.css app-public/*.php app-public/favicon.png public/
```

Verify the HTTPS login page and an authenticated upload, streaming request and Range response. The original Online page is archived at `storage/deployment/index.html` on the deployment host.

## Optional 1 GiB upload limit

The active HTTPS virtual host was tested with PHP limits of 2 MiB per file and 8 MiB per request. The interface shows the effective PHP limit. To raise it only for this application, an administrator can run:

```sh
sudoedit /etc/apache2/sites-available/tdahouse-labs.5tfu.org-le-ssl.conf
```

Add the following inside the existing `<Directory /var/www/tdahouse-labs/public>` block:

```apache
php_admin_value upload_max_filesize 1024M
php_admin_value post_max_size 1030M
php_admin_value max_input_time 3600
LimitRequestBody 1080033280
```

Then validate and reload Apache:

```sh
sudo apache2ctl configtest && sudo systemctl reload apache2
```

Recheck the web limits and test on a representative connection. Budget space for PHP's temporary upload and final storage, including concurrent uploads.

## Backups and maintenance

Pause application writes for a matched database and audio backup. Keep the backup location outside the document root, protected by administrator-only permissions. Use a protected MySQL option file or a terminal password prompt. For example, from the project directory:

```sh
install -d -m 0700 storage/backups
umask 077
mysqldump --single-transaction --no-tablespaces --user=tdahouse_labs -p tdahouse_labs > storage/backups/database.sql
tar -C storage -czf storage/backups/audio.tar.gz audio
```

Copy verified backups to private off-host storage. Restore into a separate database and audio directory first and compare representative downloads with the originals. Keep a protected copy of the deployment configuration through your secret management process. Sessions can be recreated by sign-in after a restore.

Monitor free space and access-controlled PHP logs. The database marks deletions before the application removes original files. A worker interruption or ambiguous commit can leave an unreferenced file. With writes paused and a verified backup, compare stored keys with live version rows before removing orphaned files. Keep historical rows and activity records. Rotate private logs and backups under the host's normal retention process.

## Social media video exports

The desktop Track Manage dialog provides draggable excerpt boundaries and
audio preview. Track Manage queues exports in MySQL. Its panel polls for FFmpeg
progress and lists selected-version and current-master exports. Downloads use
the existing download permission and an authenticated endpoint. The export
fingerprint includes the audio version, artwork identity, preset, time range,
background color and render revision. Each track has one completed export and one pending job per output format.
Track managers can delete a completed export to make its format available
for a new export.

Migration `008.sql` creates the queue and initializes retention to three days.
Admin can set a period from 1 to 30 days. The application computes availability
from each file's completion time and the current setting. Cleanup permanently
removes expired files, so a later retention increase can only extend files that
still exist. Admin can use **Purge all videos** to delete all completed
exports immediately. Queued and active jobs continue. Export limits are 30 minutes per video, one pending job per format per track,
and one active encoder across this host.

The private directory defaults to `video` alongside the configured audio
directory. On production that is `/var/www/tdahouse-labs/storage/video`. To
recreate its targeted ACL, have an administrator run the following if the
directory and ACL are missing. Use an equivalent ACL tool if `setfacl` is absent.

```sh
sudo install -d -m 0700 -o tdahouse-agent -g tdahouse-agent /var/www/tdahouse-labs/storage/video
sudo setfacl -m u:www-data:rwx /var/www/tdahouse-labs/storage/video
sudo setfacl -m u:www-data:r-- /var/www/tdahouse-labs/src/video.php /var/www/tdahouse-labs/src/video-render.php /var/www/tdahouse-labs/src/video-cleanup.php
```

Enable the CLI worker from the existing cron daemon. An administrator can run
`sudo crontab -u www-data -e` and add this line, preserving other entries.

```cron
* * * * * /usr/bin/nice -n 10 /usr/bin/php8.3 /var/www/tdahouse-labs/cli/video-worker.php
```

The worker runs as the same Unix identity as Apache so it can read existing
mode-0600 audio and artwork. It also creates its output files with mode 0600.
It prepares one high-resolution GD PNG, renders with bounded FFmpeg threads and
an execution timeout, then atomically renames the MP4 before marking it
available. The worker's filesystem lock prevents overlapping encodes and is
inherited by FFmpeg to cover worker interruption. A later invocation marks an
abandoned job failed so it can be retried. Canceling a queued or active export
removes the job, stops FFmpeg if running and removes its scratch files. Failures go to CLI stderr, which cron
can deliver through the host's configured cron logging or mail.

Authenticated library, track and video settings or export reads can trigger
cleanup at most once per hour. The read skips cleanup if the encoder holds its
filesystem lock. Expired exports are unavailable immediately and the files
are removed on a later qualifying read, along with abandoned scratch files
and exports of deleted tracks or audio versions. Existing open download
handles continue reading even when a file is removed.

The panel enables generation after it sees a worker heartbeat from the last
three minutes. For a local development instance, create its own private video
directory and run the worker with the same `TDAHOUSE_TEST_CONFIG` as the app.

## Public homepage player

Migration `009.sql` keeps the player disabled by default and sets the minimum
rating to `4.0`. An administrator can change both values under **Admin →
Public homepage player**. Settings apply to subsequent requests. When enabled,
the homepage queues up to 200 playable, rated current masters in most recently
active order. A playlist with no eligible tracks shows the centered sign-in
form.

Public media responses use `Cache-Control: no-store` and recheck the enabled
setting, the current master and its rating on every request, including Range
requests. Previously delivered bytes can remain buffered in a listener's
browser. The streaming endpoint serves the eligible MP3 inline and omits common ID3
and APE tags. Visitors can retain the bytes they receive. Review source
material for sensitive content before enabling public playback. The private audio, artwork and download
endpoints still require sign-in.
