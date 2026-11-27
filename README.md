# TDAHouse Labs

Private music production workspace for collaborative MP3 versioning. Tracks organize versions into a tree. The master controls what plays in Tracks mode, while Versions mode lists every playable version. Audio continues during internal navigation.

## Project layout

- `app-public/` contains the staged PHP entry points and browser assets.
- `public/` serves the deployed application through Apache.
- `src/` contains authentication, queries, mutations and MP3 handling.
- `migrations/` contains ordered MySQL migrations.
- `config/` contains the example configuration and ignored local credentials.
- `storage/` holds private MP3 files, sessions and test data.

## Database and accounts

Populate `config/local.php` with credentials for the dedicated MySQL database. Run these commands from the project directory with an account authorized to read the configuration.

```sh
php cli/migrate.php
php cli/users.php create alice admin
php cli/users.php create bob
php cli/users.php list
php cli/users.php password alice
php cli/users.php disable bob
php cli/users.php enable bob
php cli/users.php role bob admin
```

Password entry requires a terminal. Add `--generate` as the last argument to generate and display a password once in an interactive terminal, for example `php cli/users.php create alice admin --generate` or `php cli/users.php password alice --generate`. Disabling an account or changing its password invalidates its active sessions and preserves contribution history. Roles and disabled status are checked on every authenticated request. Passwords require 12–72 bytes.

## Loopback verification

Use a disposable MySQL 8 database with three disposable accounts, including one administrator. Copy `config/example.php` into `storage/test/config.php` and set the disposable credentials and absolute paths for `audio_directory` and `session_directory`. Keep the file mode at `0600`. Set `secure_cookie` to `false` only for loopback PHP CLI development. Generate or supply a small MP3.

```sh
mkdir -p -m 700 storage/test/audio storage/test/sessions
TDAHOUSE_TEST_CONFIG="$PWD/storage/test/config.php" php cli/migrate.php
TDAHOUSE_TEST_CONFIG="$PWD/storage/test/config.php" php cli/users.php create smoke-creator
TDAHOUSE_TEST_CONFIG="$PWD/storage/test/config.php" php cli/users.php create smoke-contributor
TDAHOUSE_TEST_CONFIG="$PWD/storage/test/config.php" php cli/users.php create smoke-admin admin
TDAHOUSE_TEST_CONFIG="$PWD/storage/test/config.php" php -d display_errors=0 -d upload_max_filesize=1024M -d post_max_size=1030M -S 127.0.0.1:18081 -t app-public
```

In another terminal:

```sh
python3 tests/smoke.py
python3 tests/smoke.py --mp3 storage/test/tone.mp3 --users smoke-creator smoke-contributor smoke-admin
```

The first command exercises anonymous HTTP access and CSRF without a database. The second also exercises authenticated workflows and asks for test passwords through the terminal. Use a browser on loopback to verify keyboard navigation, drag and drop, upload progress, and cross-view playback.

See [deployment and maintenance](docs/deployment.md) and the [environment audit](docs/audit.md).

## Source archive for review

On Windows with Git installed, run `zip.bat` from the project checkout. It creates `tdahouse-labs-source.zip` at the root using the current commit. Commit any changes you want included. The archive includes the source, migrations, tests, setup and deployment docs, and example configuration. Local credentials, uploaded audio, runtime files and Git history stay outside the export.
