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
