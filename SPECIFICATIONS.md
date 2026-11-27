# TDAHouse Labs — Full application implementation

## Mission

Build a complete, lightweight, private collaborative music laboratory.

The application is essentially a simplified Git-like versioning system for music production, combined with a collaborative audio library.

Prioritize simplicity, usability, maintainability, security and fast interactions.

## Existing infrastructure

- Server: Ubuntu 24.04 LTS
- Host: 5tfu.org
- IPv4: 145.239.71.161
- Domain: https://tdahouse-labs.5tfu.org
- Linux user: tdahouse-agent
- Project directory: /var/www/tdahouse-labs
- Apache DocumentRoot: /var/www/tdahouse-labs/public
- Apache user: www-data
- PHP: 8.3, with PDO and pdo_mysql available in CLI
- MySQL: 8.0
- Database: tdahouse_labs
- Database user: tdahouse_labs
- Database host: localhost
- HTTPS: already configured through Let's Encrypt
- SSH access: operational
- MySQL permissions: restricted to the dedicated database

The server already hosts other production websites.

## 1. Safety and scope

You are operating on a shared production server.

- Work exclusively within the project directory.
- Do not use sudo.
- Do not modify system configuration.
- Do not modify Apache, MySQL, SSH or firewall configuration.
- Do not access other websites, databases or their credentials.
- Do not install system packages.
- Do not restart services.
- Never expose credentials in logs, Git commits or public files.
- Never perform destructive database resets automatically.

If an administrative operation is required, provide the exact commands for the human administrator to execute.

Before publishing executable PHP through Apache, verify the execution environment and report whether a dedicated PHP-FPM pool is needed to isolate this application from existing production websites.

## 2. Initial audit

Perform a non-destructive audit of the project environment.

Verify:
- Current Linux identity and permissions.
- Project directory ownership.
- PHP version and required extensions.
- Available disk space.
- Git availability.
- Existing project files.
- Dedicated MySQL connectivity, when credentials are available.
- Apache/PHP integration, within permitted access.

Do not search other projects for credentials.

If MySQL credentials are missing, create a configuration template outside the public directory and ask the administrator to populate it.

Create SPECIFICATIONS.md, AGENTS.md and README.md based on this prompt.

Initialize a local Git repository if none exists.

Keep the existing public test page operational until deployment is approved.

## 3. Technical stack

- Native PHP 8.3.
- MySQL with InnoDB and utf8mb4.
- PDO with prepared statements.
- Vanilla JavaScript.
- HTML and CSS.
- Fetch API.
- XMLHttpRequest for upload progress.
- Native HTML5 audio player.
- Filesystem storage for MP3 files.
- PHP session authentication.

No WordPress.
No heavy frameworks.
No frontend build pipeline unless strictly necessary.
No external CDN dependencies.

Keep files reasonably sized and responsibilities clearly separated.

## 4. Authentication

The entire application is private.

- Username/password authentication.
- No public registration.
- No email verification.
- Persistent secure login sessions.
- Logout.
- Password hashing using PHP password_hash().
- Login rate limiting.
- Two roles: administrator and regular user.

User management is performed exclusively through a PHP CLI utility.

Example commands:

php cli/users.php create alice
php cli/users.php password alice
php cli/users.php disable alice
php cli/users.php list

Passwords must be entered securely, not passed as command-line arguments.

Disabled accounts must retain their contribution history.

## 5. Tracks

A Track represents a musical project.

Properties:
- Title.
- Optional description.
- Creator.
- Creation date.
- Last activity date.
- Tags.
- Collection of versions.
- Current master version.

Users can create, browse and edit tracks. New tracks start in a single-screen workspace with the first MP3, track metadata, an editable initial version name, an optional version description and optional tags. The filename suggests a title. A single transaction creates the track, the version and its master assignment. Legacy empty tracks remain supported.

## 6. Audio versions and forks

Each version contains:
- An MP3 file.
- Version name.
- Author.
- Upload date.
- Optional description.
- Parent version.
- Ratings and comments.

Users can upload a new version from any existing version.

Example:

V1
  V2
    V3
  V1.1
    V1.2
    V1.3

Version names are freely editable.
Parent relationships are independent of version names.

There is no automatic merging.

Display the complete version tree clearly, including forks.

Allow users to listen to any version directly from the tree.

## 7. Master version

Each non-empty track must have exactly one master version.

- The first uploaded version becomes the initial master.
- Any authenticated user can designate another version as master.
- The master is clearly identified throughout the interface.
- Every master change is recorded in the activity history.

The master is not necessarily the latest or highest-rated version.

## 8. Audio library

Provide two display modes:

TRACKS:
One entry per track, playing its master version.

VERSIONS:
One entry per MP3 version, across all tracks.

Display relevant metadata:
- Track title.
- Version name.
- Author.
- Upload date.
- Tags.
- Average rating.
- Number of ratings.
- Master status.
- Playback controls.

Support combined filters and sorting by:
- Date.
- Author.
- Rating.
- Tags.
- Text search.
- Master versions only.

## 9. Audio player

Implement a persistent audio player.

- Play and pause.
- Seekable timeline.
- Current position and duration.
- Volume control.
- Original MP3 download.
- Only one active playback at a time.
- Playback continues during internal application navigation.

Support authenticated HTTP Range requests.

Do not load entire audio files into PHP memory.
Do not transcode or modify uploaded MP3 files.

## 10. Upload system

Support:
- Standard file selection.
- Drag and drop.
- Real upload progress.
- Clear success and error messages.
- Uploading the first version of a new track.
- Uploading descendants and forks, with an option to make the new version master in the same transaction.

Target maximum file size: 1 GB, configurable.

Verify actual server upload limits.

If PHP or Apache configuration changes are required, report the necessary changes without applying them.

Validate files server-side.

Store audio files outside DocumentRoot using generated filenames.

Check available disk space and handle interrupted uploads safely.

## 11. Ratings and comments

Ratings apply to individual versions.

- Rating scale: 1 to 5.
- Optional written comment.
- One rating per user per version.
- Users can edit or delete their own rating.
- Display average rating and number of votes.
- Display individual ratings and comments.

Track ratings reflect the master version rating.

## 12. Tags

Tags are collaborative and attached to tracks.

Any authenticated user can:
- Create tags.
- Assign existing tags.
- Remove tags.

Provide autocomplete and case-insensitive duplicate prevention.

Examples:
acid
ambient
industrial
WIP
finished
needs mixing
experimental
120bpm

## 13. Activity history

Record significant actions:
- Track creation.
- Track modification.
- Version upload.
- Fork creation.
- Version modification.
- Master change.
- Rating creation, modification and deletion.
- Tag assignment and removal.
- Version deletion.
- Track deletion.

Each event includes its author, timestamp, affected entity and relevant changes.

Provide global and per-track activity views.

Regular users cannot alter activity records.

## 14. Deletion rules

Users can delete their own versions.
Administrators can delete any version.

Preserve deleted version nodes when necessary to maintain the integrity of descendant relationships.

Deleted nodes must be clearly identified and no longer playable.

If deleting the current master, require a replacement master when other playable versions remain.

Track creators may delete their tracks if they contain no contributions from other users.

Otherwise, deletion requires an administrator.

Require confirmation for destructive actions.

## 15. User interface

Application name: TDAHouse Labs.
Interface language: English.

Use an off-white paper background, black rules and section strips, and restrained lime accents. Serve Barlow Condensed and IBM Plex Mono locally with their licenses. Optimize the layout for desktop resolutions from 1366×768 to 2560×1440.

- The library opens with track and version counts, a New Track action, visible filters and a dense catalog. Highlight the playing row and keep filtering and pagination when returning from a track.
- The track workspace keeps upload, metadata, audio, ratings and recent activity visible. The right sidebar shows a connected version tree and its selected-version inspector. The selection defaults to the master, updates the upload parent and can change independently of playback. Deleted nodes retain their relationships.
- The first-MP3 workspace allows file drop, filename-based title suggestion, optional tags and a single creation submission.
- Use one persistent audio element with custom play/pause, elapsed and total time, a seekable timeline, volume and download. Display duration when available from playback metadata.
- Use the same typography, controls and colors across the sign-in screen, library, track view and activity log.

## 16. Security

Implement:
- Prepared SQL statements.
- CSRF protection.
- XSS prevention.
- Server-side authorization.
- Secure session cookies.
- Session ID regeneration after login.
- Login rate limiting.
- Upload validation.
- Path traversal prevention.
- Authenticated audio streaming and downloads.
- Configuration and storage outside DocumentRoot.
- Appropriate filesystem permissions.
- Safe error handling.

Never expose stack traces, configuration files or credentials publicly.

Document shared-server isolation requirements.

## 17. Database and architecture

Use versioned SQL migrations.

Suggested entities:
- users
- tracks
- versions
- ratings
- tags
- track_tags
- activity_log

Use foreign keys, appropriate indexes and transactions for operations involving multiple related records.

Suggested directory structure:

public/
src/
templates/
config/
storage/audio/
storage/logs/
cli/
migrations/
tests/
docs/

Exclude secrets, uploaded audio and runtime data from Git.

## 18. Testing and delivery

Develop and test incrementally.

Use an isolated, loopback-only development environment where practical.

Test:
- Authentication.
- User permissions.
- Track creation.
- MP3 upload.
- Version branching.
- Master selection.
- Ratings.
- Tags.
- Filtering and sorting.
- Activity history.
- Deletion rules.
- Authenticated audio access.
- HTTP Range requests.
- Invalid uploads.
- Unauthorized access attempts.

Do not publish the executable application until production isolation and filesystem permissions have been reviewed.

Maintain documentation covering deployment, maintenance, backups and user management.

Commit logical implementation stages to Git.

## Execution

Start with the initial audit.

Continue with implementation within the authorized project scope unless blocked.

Ask questions only for genuinely blocking decisions.

Report administrative requirements separately, with exact commands.

Deliver a fully functional, tested and maintainable application.

## Mobile listening and collaboration

At widths up to 768 CSS pixels, the signed-in app opens a dedicated Library with current masters, artwork, search, author and tag filters, minimum rating, sorting and pagination. Library history restores the filters and page scroll. Track details show the current master and descriptions, version-specific ratings and reviews, and the ongoing track discussion. Ratings, discussion actions and tag additions follow the existing account permissions. Mobile production links resolve to the relevant listening view or the Library.

The persistent mini-player and Now Playing screen share the desktop audio element. Mobile playback follows the Library ordering and active filters from the point playback began. The queue loads further pages as needed. Autoplay starts enabled for the mobile session and can be toggled from Now Playing. The browser controls playback availability in the background. Media Session adds metadata and supported controls where the browser implements them.

The notification bell opens a dedicated screen with unread indicators and persistent read state. Selecting an item opens its track detail. Desktop production and management remain available at wider widths.
