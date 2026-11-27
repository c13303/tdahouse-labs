# Environment audit

Audited on November 27, 2026 from `/var/www/tdahouse-labs`.

| Check | Result |
| --- | --- |
| Linux identity | `tdahouse-agent` (UID 1009), primary group `tdahouse-agent`, supplementary group `users`. |
| Project permissions | Project root was `0710`, owned by `tdahouse-agent:www-data`. Public directory was `2750` with the same ownership. |
| Initial project files | Only `public/index.html` existed. The file is committed as the initial baseline. |
| PHP CLI | PHP 8.3.6, with PDO, PDO MySQL, session, fileinfo and mbstring. |
| Disk | Approximately 80 GiB available at audit time. |
| Git | Git 2.43.0 available. Initialized a local repository. |
| MySQL | MySQL 8.0.46 and a running server process were visible. Dedicated database authentication remains unverified. Created an ignored, mode-0600 template at `config/local.php`. |
| Isolated MySQL test | The host daemon executable failed to create a project-local data directory with permission denied. No system settings were changed. |
| Apache | Loopback HTTPS with the target hostname returned the 32-byte test page and reported Apache 2.4.58. An enabled `php8.3.load` symlink was visible, Apache workers ran as `www-data`, and no FPM process was visible. The site-specific PHP handler remains unverified. |
| Upload settings | CLI reported 2M `upload_max_filesize` and 8M `post_max_size`. Effective Apache/FPM request limits remain unverified. |
| Verification | Anonymous HTTP, CSRF, PHP syntax, JavaScript module syntax and MP3 signature acceptance/rejection passed. Database-backed smoke checks and browser interaction checks remain pending. |

The administrator subsequently approved the shared mod_php runtime. The HTTPS application was published with targeted POSIX ACLs. A disposable account verified login, database access, MP3 upload, full audio streaming and an HTTP 206 Range response through the production virtual host over loopback TLS. The test account was disabled, and its test track and audio deleted. The corresponding history remains. Requests for private configuration, storage, Git and Codex paths were blocked. Web PHP reports a 2 MiB file limit and an 8 MiB POST limit. Approximately 80 GiB were free at deployment.
