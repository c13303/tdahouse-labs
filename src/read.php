<?php
declare(strict_types=1);

function versionRatingSummarySql(string $filter = ''): string
{
    return 'SELECT version_id, AVG(score) average, COUNT(*) votes FROM ratings '
        . $filter . ' GROUP BY version_id';
}

function library(int $user, ?int $target = null): array
{
    $filters = $target === null ? $_GET : [];
    $tracks = ($filters['mode'] ?? '') !== 'versions';
    $includeDisabled = $target !== null || ($filters['disabled'] ?? '') === '1';
    $visibility = $includeDisabled ? '(t.disabled=0 OR t.creator=?)' : 't.disabled=0';
    $params = $includeDisabled ? [$user] : [];
    $where = ['t.deleted=0', $visibility];
    $mobile = ($_GET['presentation'] ?? '') === 'mobile';
    if ($tracks) {
        $join = 'LEFT JOIN versions v ON v.id=t.master_id AND v.deleted=0';
    } else {
        $join = 'JOIN versions v ON v.track_id=t.id AND v.deleted=0';
    }
    $search = trim(input('q', 200, true, $filters));
    if ($search !== '') {
        $where[] = '(LOCATE(?,t.title)>0 OR LOCATE(?,t.description)>0 OR LOCATE(?,v.name)>0 OR LOCATE(?,v.description)>0
            OR EXISTS (SELECT 1 FROM track_tags st JOIN tags sg ON sg.id=st.tag_id WHERE st.track_id=t.id AND LOCATE(?,sg.name)>0))';
        array_push($params, $search, $search, $search, $search, $search);
    }
    $author = input('author', 64, true, $filters);
    if ($author !== '') {
        $where[] = 'u.username=?';
        $params[] = $author;
    }
    foreach (['after' => '>=', 'before' => '<'] as $field => $operator) {
        $date = input($field, 10, true, $filters);
        if ($date !== '') {
            if (!preg_match('/\A(\d{4})-(\d{2})-(\d{2})\z/', $date, $matches)
                || !checkdate((int) $matches[2], (int) $matches[3], (int) $matches[1])) {
                fail(422, 'Enter a valid date.');
            }
            $where[] = $field === 'before' ? 'v.created_at < DATE_ADD(?, INTERVAL 1 DAY)' : "v.created_at $operator ?";
            $params[] = $date;
        }
    }
    $tagFilter = input('tags', 512, true, $filters);
    foreach (array_unique(array_map('trim', explode(',', $tagFilter))) as $tag) {
        if ($tag === '') {
            continue;
        }
        $where[] = 'EXISTS (SELECT 1 FROM track_tags ft JOIN tags f ON f.id=ft.tag_id WHERE ft.track_id=t.id AND f.name=?)';
        $params[] = $tag;
    }
    $minimum = input('rating', 1, true, $filters);
    if ($minimum !== '') {
        if (!in_array($minimum, ['1','2','3','4','5'], true)) {
            fail(422, 'Choose a rating from 1 to 5.');
        }
        $where[] = 'r.average >= ?';
        $params[] = (int) $minimum;
    }
    if (($filters['master'] ?? '') === '1') {
        $where[] = $mobile && $tracks ? '(v.id=t.master_id OR t.disabled=1)' : 'v.id=t.master_id';
    }
    $sortDate = $tracks ? 't.updated_at' : 'v.created_at';
    $order = match ($filters['sort'] ?? '') {
        'oldest' => "$sortDate ASC",
        'author' => 'u.username ASC',
        'rating' => 'average DESC, votes DESC',
        'title' => 't.title ASC',
        'tags' => 'first_tag IS NULL, first_tag ASC',
        default => "$sortDate DESC",
    };
    if ($target !== null) {
        $where[] = 't.id=?';
        $params[] = $target;
    }
    $page = $target === null ? page() : 1;
    $offset = ($page - 1) * 50;
    $reviewState = $tracks ? ', ' . updatedSinceRatingSql() . ' AS updated_since_rating' : '';
    if ($tracks) {
        array_unshift($params, $user, $user);
    }
    $mobileFields = $mobile ? ', SHA2(t.artwork_key,256) AS artwork, v.description AS description' : '';
    $ratingSummary = versionRatingSummarySql();
    $rows = sql("SELECT t.id AS track_id,t.title,t.description AS track_description,t.updated_at,t.master_id,t.disabled,v.id AS version_id,v.name,
        (SELECT COUNT(*) FROM versions cv WHERE cv.track_id=t.id AND cv.deleted=0) AS version_count,
        v.created_at,u.username,r.average,COALESCE(r.votes,0) votes$reviewState$mobileFields,
        (SELECT MIN(g.name) FROM track_tags tt JOIN tags g ON g.id=tt.tag_id WHERE tt.track_id=t.id) first_tag
        FROM tracks t $join LEFT JOIN users u ON u.id=COALESCE(v.author,t.creator)
        LEFT JOIN ($ratingSummary) r ON r.version_id=t.master_id
        WHERE " . implode(' AND ', $where) . " ORDER BY $order,t.id DESC,v.id DESC LIMIT 51 OFFSET $offset", $params)->fetchAll();
    $more = count($rows) > 50;
    $rows = array_slice($rows, 0, 50);
    $ids = array_unique(array_column($rows, 'track_id'));
    $tags = trackTags($ids);
    $counts = $tracks ? messageCounts($ids) : [];
    foreach ($rows as &$row) {
        $row['message_count'] = $counts[$row['track_id']] ?? 0;
        $row['tags'] = $tags[$row['track_id']] ?? [];
    }
    if ($target !== null) {
        return ['row'=>$rows[0] ?? null];
    }
    $totals = sql("SELECT
        (SELECT COUNT(*) FROM tracks t WHERE t.deleted=0 AND $visibility) AS tracks,
        (SELECT COUNT(*) FROM versions v JOIN tracks t ON t.id=v.track_id
            WHERE v.deleted=0 AND t.deleted=0 AND $visibility) AS versions,
        EXISTS(SELECT 1 FROM tracks WHERE creator=? AND disabled=1 AND deleted=0) AS has_disabled",
        $includeDisabled ? [$user,$user,$user] : [$user])->fetch();
    $hasDisabled = (bool) $totals['has_disabled'];
    unset($totals['has_disabled']);
    return ['rows' => $rows, 'more' => $more, 'totals' => $totals, 'has_disabled' => $hasDisabled];
}

// Both catalog queries use the same version-relative status, including reviews of deleted versions.
function updatedSinceRatingSql(): string
{
    return 'v.id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM ratings own WHERE own.version_id=v.id AND own.user_id=?)
        AND EXISTS (SELECT 1 FROM versions previous JOIN ratings old ON old.version_id=previous.id
            WHERE previous.track_id=t.id AND previous.id<>v.id AND old.user_id=?)';
}

function masterDiscussion(int $id, int $user): array
{
    // Read the master and its discussion in a single snapshot.
    $rows = sql('SELECT t.updated_at,v.id AS version_id,v.name,u.username AS author,
        ' . updatedSinceRatingSql() . ' AS updated_since_rating,
        r.user_id,r.score,r.comment,reviewer.username,
        (SELECT a.created_at FROM activity_log a WHERE a.track_id=t.id AND a.version_id=v.id
            AND a.actor=r.user_id AND a.action IN (\'rating_added\',\'rating_edited\')
            ORDER BY a.id DESC LIMIT 1) AS reviewed_at
        FROM tracks t LEFT JOIN versions v ON v.id=t.master_id AND v.deleted=0
        LEFT JOIN users u ON u.id=COALESCE(v.author,t.creator)
        LEFT JOIN ratings r ON r.version_id=t.master_id LEFT JOIN users reviewer ON reviewer.id=r.user_id
        WHERE t.id=? AND t.deleted=0 AND (t.disabled=0 OR t.creator=?) ORDER BY reviewed_at DESC,reviewer.username', [$user,$user,$id,$user])->fetchAll();
    if (!$rows) {
        fail(404, 'Track not found.');
    }
    $master = array_intersect_key($rows[0], array_flip(['updated_at','version_id','name','author','updated_since_rating']));
    $ratings = [];
    $own = null;
    foreach ($rows as $row) {
        if ($row['user_id'] !== null) {
            $rating = array_intersect_key($row, array_flip(['user_id','score','comment','username','reviewed_at']));
            $ratings[] = $rating;
            if ((int) $rating['user_id'] === $user) {
                $own = $rating;
            }
        }
    }
    $votes = count($ratings);
    return $master + ['ratings'=>$ratings, 'own'=>$own, 'votes'=>$votes,
        'average'=>$votes ? array_sum(array_column($ratings, 'score')) / $votes : null];
}

function page(): int
{
    return max(1, min(100000, (int) input('page', 10, true, $_GET)));
}

function trackTags(array $ids): array
{
    if (!$ids) {
        return [];
    }
    $holders = implode(',', array_fill(0, count($ids), '?'));
    $rows = sql("SELECT tt.track_id,g.id,g.name FROM track_tags tt JOIN tags g ON g.id=tt.tag_id
        WHERE tt.track_id IN ($holders) ORDER BY g.name", array_values($ids))->fetchAll();
    $tags = [];
    foreach ($rows as $row) {
        $tags[$row['track_id']][] = ['id' => $row['id'], 'name' => $row['name']];
    }
    return $tags;
}

function trackDetail(int $id, int $user): array
{
    $track = sql('SELECT t.*,u.username FROM tracks t JOIN users u ON u.id=t.creator WHERE t.id=? AND t.deleted=0 AND (t.disabled=0 OR t.creator=?)', [$id,$user])->fetch();
    if (!$track) {
        fail(404, 'Track not found.');
    }
    $track['artwork'] = $track['artwork_key'] === null ? null : hash('sha256', $track['artwork_key']);
    unset($track['artwork_key']);
    $versions = sql('SELECT v.id,v.parent_id,v.author,v.name,v.description,v.created_at,v.deleted,u.username
        FROM versions v JOIN users u ON u.id=v.author WHERE v.track_id=? ORDER BY v.id', [$id])->fetchAll();
    $contributed = sql('SELECT 1 FROM activity_log WHERE track_id=? AND actor<>? LIMIT 1', [$id,$track['creator']])->fetchColumn();
    return ['track' => $track, 'versions' => $versions,
        'recent' => activity($id, $user, 6)['rows'], 'tags' => trackTags([$id])[$id] ?? [], 'has_other_contributions' => (bool) $contributed];
}

function activity(?int $track, int $user, int $limit = 50): array
{
    $offset = (page() - 1) * $limit;
    $fetch = $limit + 1;
    $rows = sql('SELECT a.*,u.username,t.title,t.deleted AS track_deleted,v.name AS version_name FROM activity_log a
        JOIN users u ON u.id=a.actor JOIN tracks t ON t.id=a.track_id
        LEFT JOIN versions v ON v.id=a.version_id'
        . ' WHERE (t.disabled=0 OR t.creator=?)'
        . (anonymousPresentation() ? " AND a.action NOT IN ('rating_added','rating_edited','rating_deleted',
            'message_posted','message_edited','message_deleted')" : '')
        . ($track ? ' AND a.track_id=?' : '') . " ORDER BY a.id DESC LIMIT $fetch OFFSET $offset",
        $track ? [$user,$track] : [$user])->fetchAll();
    return ['rows' => array_slice($rows, 0, $limit), 'more' => count($rows) > $limit];
}

function anonymousPresentation(): bool
{
    return ($_GET['presentation'] ?? '') === 'anonymous';
}

// Active tracks are visible to every authenticated role, as in the Library.
function notificationScope(): string
{
    return 'FROM notifications n JOIN activity_log a ON a.id=n.activity_id
        JOIN tracks t ON t.id=a.track_id WHERE n.recipient_id=? AND t.deleted=0 AND (t.disabled=0 OR t.creator=n.recipient_id)'
        . (anonymousPresentation() ? " AND a.action='version_uploaded'" : '');
}

function unreadNotifications(int $recipient): array
{
    return ['unread'=>(int) sql('SELECT COUNT(*) ' . notificationScope()
        . ' AND n.read_at IS NULL', [$recipient])->fetchColumn()];
}

function notifications(int $recipient, ?int $before): array
{
    $rows = sql("SELECT n.activity_id AS id,n.read_at,a.action,a.track_id,a.created_at,
        u.username,t.title,CASE WHEN m.deleted_at IS NULL THEN LEFT(m.message,160) END AS preview,m.reply_to_id,
        v.name AS version_name,JSON_EXTRACT(a.details,'$.score') AS score
        FROM notifications n JOIN activity_log a ON a.id=n.activity_id
        JOIN tracks t ON t.id=a.track_id JOIN users u ON u.id=a.actor
        LEFT JOIN versions v ON v.id=a.version_id AND v.deleted=0
        LEFT JOIN track_messages m ON a.action='message_posted' AND m.track_id=t.id
            AND m.id=JSON_UNQUOTE(JSON_EXTRACT(a.details,'$.message_id'))
        WHERE n.recipient_id=? AND t.deleted=0 AND (t.disabled=0 OR t.creator=n.recipient_id)"
        . (anonymousPresentation() ? " AND a.action='version_uploaded'" : '')
        . ($before === null ? '' : ' AND n.activity_id<?')
        . ' ORDER BY n.activity_id DESC LIMIT 21', $before === null ? [$recipient] : [$recipient,$before])->fetchAll();
    return ['rows'=>array_slice($rows, 0, 20), 'more'=>count($rows) > 20];
}

function readNotifications(int $recipient, ?int $id): array
{
    sql('UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE recipient_id=? AND read_at IS NULL'
        . (anonymousPresentation() ? " AND activity_id IN (SELECT id FROM activity_log WHERE action='version_uploaded')" : '')
        . ($id === null ? '' : ' AND activity_id=?'), $id === null ? [$recipient] : [$recipient,$id]);
    return unreadNotifications($recipient);
}
