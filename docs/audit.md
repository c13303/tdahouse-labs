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

A dedicated PHP-FPM pool with its own Unix identity is required for the proposed deployment on this shared host. Establish that the shared Apache identity cannot run other sites’ untrusted PHP or CGI before exposing the pool socket to that identity. If that condition cannot be met, have the administrator isolate the frontend process as well.
