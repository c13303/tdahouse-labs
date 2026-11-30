<?php
declare(strict_types=1);
header("Content-Security-Policy: default-src 'self'; img-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('Cache-Control: no-store');
?>
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<title>TDAHouse Labs</title>
<link rel="icon" type="image/png" href="favicon.png">
<link rel="stylesheet" href="style.css?v=anonymous-discussion">
<link rel="stylesheet" href="mobile.css" media="(max-width: 768px)">
<link rel="stylesheet" href="homepage-player.css?v=library-homepage-link">
<script type="module" src="app.js?v=library-homepage-link"></script>
</head>
<body>
<header class="top">
    <div class="brand-group">
        <a class="brand" href="#library"><span class="mark" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>TDAHouse <strong>Labs</strong></a>
        <div id="new-track-action" hidden>
            <a href="#new" class="primary new-track"><span aria-hidden="true">+ </span>New track</a>
        </div>
    </div>
    <div id="account-bar" hidden>
        <form id="global-search" role="search"><input id="search" type="search" aria-label="Search library" placeholder="Search tracks, versions, tags…" maxlength="200"><kbd aria-hidden="true">[/]</kbd></form>
        <a id="admin-link" href="#admin" hidden>Admin</a>
        <div id="notifications">
            <button id="notification-bell" type="button" aria-label="Notifications" aria-expanded="false" aria-controls="notification-panel">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>
                </svg>
                <span id="notification-count" aria-hidden="true" hidden></span>
            </button>
            <section id="notification-panel" aria-labelledby="notification-heading" hidden>
                <div class="notification-header">
                    <h2 id="notification-heading">Notifications</h2>
                    <button id="notification-read-all" type="button">Mark all as read</button>
                </div>
                <div class="notification-history">
                    <ul id="notification-list"></ul>
                    <p id="notification-status" role="status"></p>
                    <button id="notification-more" type="button" hidden>Load older notifications</button>
                </div>
            </section>
        </div>
        <button id="logout" type="button">Sign out</button>
    </div>
</header>
<main id="view" tabindex="-1"></main>
<p id="notice" role="status" hidden></p>
<footer id="player" hidden>
    <div class="playing"><strong id="playing-title"></strong><span id="playing-version"></span></div>
    <audio id="audio" preload="metadata"></audio>
    <div class="footer-controls">
        <div id="footer-transport"></div>
        <div class="playback-options">
            <button id="previous-track" type="button" aria-label="Piste précédente" title="Piste précédente" disabled>⏮</button>
            <button id="next-track" type="button" aria-label="Piste suivante" title="Piste suivante" disabled>⏭</button>
            <label class="autoplay"><input id="autoplay" type="checkbox"> Lecture automatique</label>
        </div>
    </div>
    <div id="vinyl" aria-hidden="true"><div class="record"><img alt="" hidden></div></div>
</footer>
</body>
</html>
