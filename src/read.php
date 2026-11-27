<?php
declare(strict_types=1);

function library(): array
{
    $tracks = ($_GET['mode'] ?? '') !== 'versions';
    $params = [];
    $where = ['t.deleted=0'];
    if ($tracks) {
        $join = 'LEFT JOIN versions v ON v.id=t.master_id AND v.deleted=0';
    } else {
        $join = 'JOIN versions v ON v.track_id=t.id AND v.deleted=0';
    }
    $search = trim(input('q', 200, true, $_GET));
    if ($search !== '') {
        $where[] = '(LOCATE(?,t.title)>0 OR LOCATE(?,t.description)>0 OR LOCATE(?,v.name)>0 OR LOCATE(?,v.description)>0)';
        array_push($params, $search, $search, $search, $search);
    }
    $author = input('author', 64, true, $_GET);
    if ($author !== '') {
        $where[] = 'u.username=?';
        $params[] = $author;
    }
    foreach (['after' => '>=', 'before' => '<'] as $field => $operator) {
        $date = input($field, 10, true, $_GET);
        if ($date !== '') {
            if (!preg_match('/\A(\d{4})-(\d{2})-(\d{2})\z/', $date, $matches)
                || !checkdate((int) $matches[2], (int) $matches[3], (int) $matches[1])) {
                fail(422, 'Enter a valid date.');
            }
            $where[] = $field === 'before' ? 'v.created_at < DATE_ADD(?, INTERVAL 1 DAY)' : "v.created_at $operator ?";
            $params[] = $date;
        }
    }
    $tagFilter = input('tags', 512, true, $_GET);
    foreach (array_unique(array_filter(array_map('trim', explode(',', $tagFilter)))) as $tag) {
        $where[] = 'EXISTS (SELECT 1 FROM track_tags ft JOIN tags f ON f.id=ft.tag_id WHERE ft.track_id=t.id AND f.name=?)';
        $params[] = $tag;
    }
    $minimum = input('rating', 1, true, $_GET);
    if ($minimum !== '') {
        if (!in_array($minimum, ['1','2','3','4','5'], true)) {
            fail(422, 'Choose a rating from 1 to 5.');
        }
        $where[] = 'r.average >= ?';
        $params[] = (int) $minimum;
    }
    if (($_GET['master'] ?? '') === '1') {
        $where[] = 'v.id=t.master_id';
    }
    $order = match ($_GET['sort'] ?? '') {
        'oldest' => 'COALESCE(v.created_at,t.created_at) ASC',
        'author' => 'u.username ASC',
        'rating' => 'average DESC, votes DESC',
        'title' => 't.title ASC',
        'tags' => 'first_tag IS NULL, first_tag ASC',
        default => 'COALESCE(v.created_at,t.created_at) DESC',
    };
    $page = page();
    $offset = ($page - 1) * 50;
    $rows = sql("SELECT t.id AS track_id,t.title,t.master_id,v.id AS version_id,v.name,
        v.created_at,u.username,r.average,COALESCE(r.votes,0) votes,
        (SELECT MIN(g.name) FROM track_tags tt JOIN tags g ON g.id=tt.tag_id WHERE tt.track_id=t.id) first_tag
        FROM tracks t $join LEFT JOIN users u ON u.id=v.author
        LEFT JOIN (SELECT version_id, AVG(score) average, COUNT(*) votes FROM ratings GROUP BY version_id) r ON r.version_id=v.id
        WHERE " . implode(' AND ', $where) . " ORDER BY $order,t.id DESC,v.id DESC LIMIT 51 OFFSET $offset", $params)->fetchAll();
    $more = count($rows) > 50;
    $rows = array_slice($rows, 0, 50);
    $tags = trackTags(array_unique(array_column($rows, 'track_id')));
    foreach ($rows as &$row) {
        $row['tags'] = $tags[$row['track_id']] ?? [];
    }
    return ['rows' => $rows, 'more' => $more];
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

function trackDetail(int $id): array
{
    $track = sql('SELECT t.*,u.username FROM tracks t JOIN users u ON u.id=t.creator WHERE t.id=? AND t.deleted=0', [$id])->fetch();
    if (!$track) {
        fail(404, 'Track not found.');
    }
    $versions = sql('SELECT v.id,v.parent_id,v.author,v.name,v.description,v.created_at,v.deleted,u.username
        FROM versions v JOIN users u ON u.id=v.author WHERE v.track_id=? ORDER BY v.id', [$id])->fetchAll();
    $ratings = sql('SELECT r.*,u.username FROM ratings r JOIN versions v ON v.id=r.version_id
        JOIN users u ON u.id=r.user_id WHERE v.track_id=? AND v.deleted=0 ORDER BY u.username', [$id])->fetchAll();
    $contributed = sql('SELECT 1 FROM activity_log WHERE track_id=? AND actor<>? LIMIT 1', [$id,$track['creator']])->fetchColumn();
    return ['track' => $track, 'versions' => $versions, 'ratings' => $ratings,
        'tags' => trackTags([$id])[$id] ?? [], 'has_other_contributions' => (bool) $contributed];
}

function activity(?int $track): array
{
    $offset = (page() - 1) * 50;
    $rows = sql('SELECT a.*,u.username,t.title,t.deleted AS track_deleted,v.name AS version_name FROM activity_log a
        JOIN users u ON u.id=a.actor JOIN tracks t ON t.id=a.track_id
        LEFT JOIN versions v ON v.id=a.version_id'
        . ($track ? ' WHERE a.track_id=?' : '') . " ORDER BY a.id DESC LIMIT 51 OFFSET $offset", $track ? [$track] : [])->fetchAll();
    return ['rows' => array_slice($rows, 0, 50), 'more' => count($rows) > 50];
}
