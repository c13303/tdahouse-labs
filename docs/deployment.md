# Deployment and maintenance

The staged web root is `app-public/`. The existing Apache document root is `public/`. Review Apache identity, FPM routing, filesystem permissions and upload limits before authorizing publication. Run the commands below as the administrator only after reviewing the host's existing configuration.

## Review Apache and provision the runtime

Inspect the loaded modules and target virtual host locally. Verify which other applications, if any, can execute under Apache's identity.

```sh
apache2ctl -M
apache2ctl -S
systemctl status php8.3-fpm
```

Provision PHP 8.3 FPM with PDO MySQL, mbstring and fileinfo if absent. On Ubuntu with the PHP 8.3 packages available, the administrator can run:

```sh
apt-get install php8.3-fpm php8.3-mysql php8.3-mbstring acl
a2enmod proxy_fcgi setenvif
```

Use a dedicated runtime user. This example assumes a new system identity. Grant only traversal of the project root, read access to code and configuration, and write access to designated runtime directories. Keep configuration and application files owned by the deployment operator.

```sh
useradd --system --user-group --no-create-home --shell /usr/sbin/nologin tdahouse-runtime
cd /var/www/tdahouse-labs
install -d -o tdahouse-runtime -g tdahouse-runtime -m 0700 storage/audio storage/sessions storage/logs storage/uploads
# Allow the deployment operator to maintain the private runtime directories.
setfacl -m u:tdahouse-agent:rwx storage/audio storage/sessions storage/logs storage/uploads
setfacl -d -m u:tdahouse-agent:rwx storage/audio storage/sessions storage/logs storage/uploads
setfacl -m u:tdahouse-runtime:--x . storage
setfacl -R -m u:tdahouse-runtime:rX src config
setfacl -m d:u:tdahouse-runtime:r-x config src
runuser -u www-data -- test ! -r config/local.php
runuser -u www-data -- test ! -x storage
runuser -u tdahouse-runtime -- test -r config/local.php
runuser -u tdahouse-runtime -- test -w storage/audio
```

The MP3 files are explicitly chmodded to `0600`. Perform backups using an administrator with appropriate read access. Reapply and verify the configuration ACL after replacing the local credentials file. For production, keep `secure_cookie` set to `true`.

After confirming exclusive trust of the Apache identity for socket access, create `/etc/php/8.3/fpm/pool.d/tdahouse-labs.conf` using the following administrator command:

```sh
cat > /etc/php/8.3/fpm/pool.d/tdahouse-labs.conf <<'POOL'
[tdahouse-labs]
user = tdahouse-runtime
group = tdahouse-runtime
listen = /run/php/tdahouse-labs.sock
listen.owner = www-data
listen.group = www-data
listen.mode = 0600
pm = ondemand
pm.max_children = 6
pm.process_idle_timeout = 15s
request_terminate_timeout = 2h
clear_env = yes
security.limit_extensions = .php
php_admin_flag[display_errors] = off
php_admin_flag[log_errors] = on
php_admin_value[error_log] = /var/www/tdahouse-labs/storage/logs/php.log
php_admin_value[upload_tmp_dir] = /var/www/tdahouse-labs/storage/uploads
php_admin_value[upload_max_filesize] = 1024M
php_admin_value[post_max_size] = 1030M
php_admin_value[max_input_time] = 3600
php_admin_value[max_execution_time] = 3600
POOL
php-fpm8.3 -tt
systemctl reload php8.3-fpm
```

Add this inside the **target HTTPS virtual host**. Confirm that any other ProxyTimeout, RequestReadTimeout, reverse proxy, or request-body limit in the serving path supports the intended upload size and expected client connection speeds. Avoid changing those directives globally.

```apache
<Directory "/var/www/tdahouse-labs/public">
    Options -Indexes -ExecCGI -MultiViews
    AllowOverride None
    Require all granted
    DirectoryIndex index.html index.php
    LimitRequestBody 1080033280
    <FilesMatch "^(index|api)\.php$">
        SetHandler "proxy:unix:/run/php/tdahouse-labs.sock|fcgi://localhost/"
    </FilesMatch>
</Directory>
```

```sh
apache2ctl configtest
systemctl reload apache2
```

Verify effective web upload and request settings within the dedicated pool and confirm via authenticated testing on a review instance. The application caps each MP3 at 1 GiB by default. PHP request limits must allow multipart overhead. Budget temporary and final disk space and enforce an appropriate worker and connection budget.

## Publish after approval

Populate the dedicated database configuration using a private editor, run the migrations and CLI account creation, and run the smoke suite using a separate review instance. Once isolation and deployment are approved, install the staged files. Take the test page out of the web root last to switch the default index.

```sh
cd /var/www/tdahouse-labs
runuser -u tdahouse-agent -- php cli/migrate.php
runuser -u tdahouse-agent -- php cli/users.php create alice admin
install -o tdahouse-agent -g www-data -m 0640 app-public/* public/
setfacl -m u:tdahouse-runtime:--x public
setfacl -m u:tdahouse-runtime:r-- public/index.php public/api.php
install -d -m 0700 storage/deployment
mv public/index.html storage/deployment/index.html
```

Verify that HTTPS returns the sign-in shell, an unauthenticated audio URL returns 401, session cookies carry Secure and HttpOnly, and an authenticated small MP3 accepts a Range request. Check that the intended large upload is accepted from a representative connection. Restore the saved test page and move the staged browser assets and PHP entry points out of the document root if rollback is required. Specifically, the deployed set is `index.php`, `api.php`, `app.js`, `track.js`, `ui.js` and `style.css`.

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
