<?php
declare(strict_types=1);

function input(string $key, int $max, bool $trim = true, ?array $source = null): string
{
    $value = ($source ?? $_POST)[$key] ?? '';
    if (!is_string($value) || !mb_check_encoding($value) || str_contains($value, "\0")) {
        fail(422, "Invalid $key.");
    }
    $value = $trim ? trim($value) : $value;
    if (mb_strlen($value) > $max) {
        fail(422, "$key exceeds $max characters.");
    }
    return $value;
}

function identifier(string $key, ?array $source = null, bool $optional = false): ?int
{
    $value = input($key, 20, true, $source);
    if ($optional && $value === '') {
        return null;
    }
    $id = filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($id === false) {
        fail(422, "Invalid $key.");
    }
    return $id;
}

function required(string $key, int $max): string
{
    $value = input($key, $max);
    if ($value === '') {
        fail(422, "Enter a $key.");
    }
    return $value;
}

function change(int $actor, int $track, string $action, ?int $version, array $details): void
{
    sql('INSERT INTO activity_log(actor,track_id,action,version_id,details) VALUES (?,?,?,?,?)',
        [$actor,$track,$action,$version,json_encode((object) $details, JSON_THROW_ON_ERROR)]);
    if (in_array($action, ['message_posted', 'version_uploaded', 'rating_added'], true)) {
        $activity = (int) db()->lastInsertId();
        sql('INSERT INTO notifications(recipient_id,activity_id)
            SELECT creator,? FROM tracks WHERE id=? AND creator<>?', [$activity,$track,$actor]);
    }
    sql('UPDATE tracks SET updated_at=CURRENT_TIMESTAMP WHERE id=?', [$track]);
}

function setMaster(int $actor, int $track, ?int $old, ?int $new): void
{
    if ($old !== $new) {
        sql('UPDATE tracks SET master_id=? WHERE id=?', [$new,$track]);
        change($actor,$track,'master_changed',$new,['from'=>$old,'to'=>$new]);
    }
}

function versionFor(int $track, int $version): array
{
    $row = sql('SELECT * FROM versions WHERE track_id=? AND id=? AND deleted=0', [$track,$version])->fetch();
    if (!$row) {
        fail(404, 'Playable version not found in this track.');
    }
    return $row;
}

function confirmDeletion(): void
{
    if (input('confirm', 1) !== '1') {
        fail(422, 'Confirm deletion first.');
    }
}

function mutate(string $action, array $user): array
{
    requirePermission($user, match ($action) {
        'add_tag', 'remove_tag' => 'tag',
        'rate', 'unrate', 'post_message', 'edit_message', 'delete_message' => 'review',
        'create_track', 'create_with_audio', 'upload', 'set_artwork', 'remove_artwork', 'edit_track',
        'edit_version', 'master', 'delete_version', 'delete_track', 'set_track_disabled' => 'manage',
        default => fail(404, 'Unknown action.'),
    });
    $actor = (int) $user['id'];
    $key = null;
    $artwork = $obsoleteArtwork = null;
    $remove = [];
    $version = null;
    $result = [];
    $committing = false;
    $transaction = null;
    try {
        if (in_array($action, ['upload', 'create_with_audio'], true)) {
            $key = storeUpload();
        }
        if ($action === 'set_artwork' || ($action === 'create_with_audio'
            && ($_FILES['artwork']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE)) {
            $artwork = storeArtwork();
        }
        $transaction = db();
        $transaction->beginTransaction();
        if (in_array($action, ['create_track', 'create_with_audio'], true)) {
            $title = required('title', 160);
            sql('INSERT INTO tracks(title,description,creator,artwork_key) VALUES (?,?,?,?)',
                [$title,input('description', 10000),$actor,$artwork]);
            $id = (int) db()->lastInsertId();
            change($actor,$id,'track_created',null,['title'=>$title]);
            if ($action === 'create_with_audio') {
                $version = uploadVersion($actor, $id, null, $key, null, input('version_description', 10000));
                foreach (array_unique(array_map('trim', explode(',', input('tags', 512)))) as $tag) {
                    if ($tag !== '') {
                        assignTag($actor, $id, $tag);
                    }
                }
            }
        } else {
            $id = identifier('track');
            // Serialize all edits to the same track, including concurrent first uploads.
            $track = sql('SELECT * FROM tracks WHERE id=? AND deleted=0 FOR UPDATE', [$id])->fetch();
            if (!$track || ($track['disabled'] && (int) $track['creator'] !== $actor)) {
                fail(404, 'Track not found.');
            }
            if ($action === 'upload') {
                $version = uploadVersion($actor, $id, $track['master_id'], $key, identifier('parent', null, true),
                    input('description', 10000));
            } elseif ($action === 'add_tag') {
                assignTag($actor, $id, required('tag', 64));
                $result = ['tags'=>trackTags([$id])[$id] ?? [],
                    'updated_at'=>sql('SELECT updated_at FROM tracks WHERE id=?', [$id])->fetchColumn()];
            } elseif (in_array($action, ['post_message', 'edit_message', 'delete_message'], true)) {
                $result = changeMessage($action, $track, $user);
            } elseif (in_array($action, ['set_artwork', 'remove_artwork'], true)) {
                $obsoleteArtwork = $track['artwork_key'];
                if ($obsoleteArtwork !== $artwork) {
                    sql('UPDATE tracks SET artwork_key=? WHERE id=?', [$artwork,$id]);
                    change($actor,$id,$artwork === null ? 'artwork_removed' : 'artwork_updated',null,[]);
                }
            } else {
                $remove = editTrack($action, $user, $track);
                if ($action === 'delete_track') {
                    $obsoleteArtwork = $track['artwork_key'];
                }
            }
        }
        $committing = true;
        $transaction->commit();
    } catch (Throwable $error) {
        if ($transaction?->inTransaction()) {
            $transaction->rollBack();
            $committing = false;
        }
        if ($key !== null && !$committing) {
            @unlink(audioPath($key));
        }
        if ($artwork !== null && !$committing) {
            @unlink(artworkPath($artwork));
        }
        throw $error;
    }
    if ($obsoleteArtwork !== null && !@unlink(artworkPath($obsoleteArtwork))) {
        error_log('Could not remove obsolete TDAHouse artwork.');
    }
    foreach ($remove as $fileKey) {
        $path = audioPath($fileKey);
        if (is_file($path) && !@unlink($path)) {
            error_log('Could not remove deleted TDAHouse audio.');
        }
    }
    return ['track' => $id, 'version' => $version] + $result;
}

function editTrack(string $action, array $user, array $track): array
{
    $id = (int) $track['id'];
    $actor = (int) $user['id'];
    $admin = $user['role'] === 'admin';
    $master = $track['master_id'] === null ? null : (int) $track['master_id'];
    switch ($action) {
        case 'set_track_disabled':
            if ($actor !== (int) $track['creator']) {
                fail(403, 'Only the track author may change its visibility.');
            }
            $disabled = input('disabled', 1);
            if (!in_array($disabled, ['0', '1'], true)) {
                fail(422, 'Choose whether to disable the track.');
            }
            $disabled = (int) $disabled;
            if ($disabled !== (int) $track['disabled']) {
                sql('UPDATE tracks SET disabled=? WHERE id=?', [$disabled,$id]);
                change($actor,$id,$disabled ? 'track_disabled' : 'track_enabled',null,[]);
            }
            break;
        case 'edit_track':
            $title = required('title', 160);
            $description = array_key_exists('description', $_POST) ? input('description', 10000) : $track['description'];
            sql('UPDATE tracks SET title=?,description=? WHERE id=?', [$title,$description,$id]);
            $details = ['title'=>[$track['title'],$title]];
            if ($description !== $track['description']) {
                $details['description'] = [$track['description'],$description];
            }
            change($actor,$id,'track_edited',null,$details);
            break;
        case 'edit_version':
        case 'master':
        case 'delete_version':
            $version = identifier('version');
            $row = versionFor($id, $version);
            if ($action === 'master') {
                setMaster($actor,$id,$master,$version);
            } elseif ($action === 'edit_version') {
                $name = required('name', 160);
                $description = input('description', 10000);
                sql('UPDATE versions SET name=?,description=? WHERE id=?', [$name,$description,$version]);
                change($actor,$id,'version_edited',$version,['name'=>[$row['name'],$name], 'description'=>[$row['description'],$description]]);
            } elseif ($action === 'delete_version') {
                confirmDeletion();
                if (!$admin && $actor !== (int) $row['author']) {
                    fail(403, 'Only the author or an administrator may delete this version.');
                }
                if ($master === $version) {
                    $replacement = null;
                    if (sql('SELECT 1 FROM versions WHERE track_id=? AND deleted=0 AND id<>? LIMIT 1', [$id,$version])->fetchColumn()) {
                        $replacement = identifier('replacement', null, true);
                        if ($replacement === null || $replacement === $version) {
                            fail(422, 'Choose a replacement master.');
                        }
                        versionFor($id, $replacement);
                    }
                    setMaster($actor,$id,$master,$replacement);
                }
                sql('UPDATE versions SET deleted=1 WHERE id=?', [$version]);
                change($actor,$id,'version_deleted',$version,['name'=>$row['name']]);
                return [$row['file_key']];
            }
            break;
        case 'rate':
        case 'unrate':
            $version = identifier('version');
            if ($version !== $master) {
                fail(409, 'The master changed. Reopen the discussion to review the current master.');
            }
            versionFor($id, $version);
            rateVersion($action,$actor,$id,$version);
            break;
        case 'remove_tag':
            $tag = identifier('tag_id');
            if (sql('DELETE FROM track_tags WHERE track_id=? AND tag_id=?', [$id,$tag])->rowCount()) {
                change($actor,$id,'tag_removed',null,['tag'=>sql('SELECT name FROM tags WHERE id=?', [$tag])->fetchColumn()]);
            }
            break;
        case 'delete_track':
            confirmDeletion();
            if (!$admin && ($actor !== (int) $track['creator'] ||
                sql('SELECT 1 FROM activity_log WHERE track_id=? AND actor<>? LIMIT 1', [$id,$actor])->fetchColumn())) {
                fail(403, 'Only an administrator may delete this track.');
            }
            $keys = sql('SELECT file_key FROM versions WHERE track_id=? AND deleted=0', [$id])->fetchAll(PDO::FETCH_COLUMN);
            sql('UPDATE tracks SET deleted=1,master_id=NULL,artwork_key=NULL WHERE id=?', [$id]);
            sql('UPDATE versions SET deleted=1 WHERE track_id=?', [$id]);
            change($actor,$id,'track_deleted',null,['title'=>$track['title']]);
            return $keys;
        default:
            fail(404, 'Unknown action.');
    }
    return [];
}

function rateVersion(string $action, int $actor, int $track, int $version): void
{
    $old = sql('SELECT score,comment FROM ratings WHERE version_id=? AND user_id=?', [$version,$actor])->fetch();
    if ($action === 'unrate') {
        confirmDeletion();
        if ($old) {
            sql('DELETE FROM ratings WHERE version_id=? AND user_id=?', [$version,$actor]);
            change($actor,$track,'rating_deleted',$version,['old'=>$old]);
        }
        return;
    }
    $score = input('score', 1);
    if (!in_array($score, ['1','2','3','4','5'], true)) {
        fail(422, 'Choose a rating from 1 to 5.');
    }
    $comment = input('comment', 4000);
    sql('INSERT INTO ratings VALUES (?,?,?,?) AS incoming ON DUPLICATE KEY UPDATE score=incoming.score,comment=incoming.comment',
        [$version,$actor,$score,$comment]);
    change($actor,$track,$old ? 'rating_edited' : 'rating_added',$version,['old'=>$old ?: null,'score'=>(int)$score,'comment'=>$comment]);
}


function uploadVersion(int $actor, int $track, ?int $master, string $key, ?int $parent, string $description): int
{
    if ($parent !== null) {
        versionFor($track, $parent);
    } elseif ($master !== null) {
        fail(422, 'Select the parent version.');
    }
    $fork = $parent !== null && sql('SELECT 1 FROM versions WHERE parent_id=? LIMIT 1', [$parent])->fetchColumn();
    $name = required('name', 160);
    sql('INSERT INTO versions(track_id,parent_id,author,name,description,file_key) VALUES (?,?,?,?,?,?)',
        [$track,$parent,$actor,$name,$description,$key]);
    $version = (int) db()->lastInsertId();
    change($actor,$track,'version_uploaded',$version,['name'=>$name,'parent'=>$parent]);
    if ($fork) {
        change($actor,$track,'fork_created',$version,['parent'=>$parent]);
    }
    if ($master === null || input('make_master', 1) === '1') {
        setMaster($actor,$track,$master,$version);
    }
    return $version;
}

function assignTag(int $actor, int $track, string $name): void
{
    if (mb_strlen($name) > 64 || str_contains($name, ',')) {
        fail(422, 'Use up to 64 characters per tag.');
    }
    sql('INSERT INTO tags(name) VALUES (?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)', [$name]);
    $tag = (int) db()->lastInsertId();
    if (sql('INSERT IGNORE INTO track_tags VALUES (?,?)', [$track,$tag])->rowCount()) {
        change($actor,$track,'tag_added',null,['tag'=>sql('SELECT name FROM tags WHERE id=?', [$tag])->fetchColumn()]);
    }
}
