<?php
declare(strict_types=1);

function messageCounts(array $tracks): array
{
    if (!$tracks) {
        return [];
    }
    $holders = implode(',', array_fill(0, count($tracks), '?'));
    return sql("SELECT track_id,COUNT(*) FROM track_messages WHERE track_id IN ($holders)
        AND deleted_at IS NULL GROUP BY track_id", array_values($tracks))->fetchAll(PDO::FETCH_KEY_PAIR);
}

function messageRows(string $where, array $params, string $order = ''): array
{
    return sql("SELECT m.id,m.author_id,u.username,m.message,m.created_at,m.updated_at,m.master_name,
        m.reply_to_id,original.deleted_at AS reply_deleted,author.username AS reply_author,
        LEFT(original.message,120) AS reply_excerpt
        FROM track_messages m JOIN users u ON u.id=m.author_id
        LEFT JOIN track_messages original ON original.id=m.reply_to_id
        LEFT JOIN users author ON author.id=original.author_id
        WHERE m.deleted_at IS NULL AND $where $order", $params)->fetchAll();
}

function trackMessages(int $track, ?int $before, int $user): array
{
    $updated = sql('SELECT updated_at FROM tracks WHERE id=? AND deleted=0 AND (disabled=0 OR creator=?)', [$track,$user])->fetchColumn();
    if (!$updated) {
        fail(404, 'Track not found.');
    }
    $rows = messageRows($before ? 'm.track_id=? AND m.id<?' : 'm.track_id=?',
        $before ? [$track,$before] : [$track], 'ORDER BY m.id DESC LIMIT 31');
    $more = count($rows) > 30;
    return ['rows'=>array_reverse(array_slice($rows, 0, 30)), 'more'=>$more,
        'message_count'=>messageCounts([$track])[$track] ?? 0, 'updated_at'=>$updated];
}

// mutate() holds the active track's write lock throughout this operation.
function changeMessage(string $action, array $track, array $user): array
{
    $id = (int) $track['id'];
    $actor = (int) $user['id'];
    if ($action === 'post_message') {
        $reply = identifier('reply_to', null, true);
        if ($reply !== null && !sql('SELECT 1 FROM track_messages WHERE id=? AND track_id=? AND deleted_at IS NULL',
            [$reply,$id])->fetchColumn()) {
            fail(422, 'The message you are replying to is unavailable.');
        }
        $version = $track['master_id'];
        $name = $version === null ? null : versionFor($id, (int) $version)['name'];
        sql('INSERT INTO track_messages(track_id,author_id,master_version_id,master_name,reply_to_id,message)
            VALUES (?,?,?,?,?,?)', [$id,$actor,$version,$name,$reply,messageText()]);
        $message = (int) db()->lastInsertId();
        change($actor,$id,'message_posted',$version,['message_id'=>$message]);
    } else {
        $message = identifier('message_id');
        $old = sql('SELECT author_id,master_version_id FROM track_messages
            WHERE id=? AND track_id=? AND deleted_at IS NULL', [$message,$id])->fetch();
        if (!$old) {
            fail(404, 'Message not found.');
        }
        $deleting = $action === 'delete_message';
        if ($actor !== (int) $old['author_id'] && !($deleting && $user['role'] === 'admin')) {
            fail(403, 'You are not allowed to change this message.');
        }
        if ($deleting) {
            sql("UPDATE track_messages SET deleted_at=CURRENT_TIMESTAMP,message='' WHERE id=?", [$message]);
        } else {
            sql('UPDATE track_messages SET message=?,updated_at=CURRENT_TIMESTAMP WHERE id=?', [messageText(),$message]);
        }
        change($actor,$id,$deleting ? 'message_deleted' : 'message_edited',$old['master_version_id'],['message_id'=>$message]);
    }
    return ['message'=>messageRows('m.id=?', [$message])[0] ?? null, 'message_id'=>$message,
        'message_count'=>messageCounts([$id])[$id] ?? 0,
        'updated_at'=>sql('SELECT updated_at FROM tracks WHERE id=?', [$id])->fetchColumn()];
}

function messageText(): string
{
    $fields = $_POST;
    if (is_string($fields['message'] ?? null)) {
        $fields['message'] = str_replace(["\r\n", "\r"], "\n", $fields['message']);
    }
    $message = input('message', 4000, true, $fields);
    if ($message === '' || !preg_match('/[^\s\p{Z}]/u', $message)) {
        fail(422, 'Enter a message.');
    }
    return $message;
}
