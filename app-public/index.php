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
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TDAHouse Labs</title>
<link rel="stylesheet" href="style.css">
<script type="module" src="app.js"></script>
</head>
<body>
<header class="top">
    <a class="brand" href="#library"><span class="mark" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>TDAHouse <strong>Labs</strong></a>
    <nav id="nav" aria-label="Main navigation" hidden>
        <a id="library-nav" href="#library">Library</a><a href="#activity">Activity</a>
        <form id="global-search" role="search"><input id="search" type="search" aria-label="Search library" placeholder="Search tracks, versions, tags…" maxlength="200"><kbd aria-hidden="true">[/]</kbd></form>
        <span id="identity"></span>
        <button id="logout" type="button">Sign out</button>
    </nav>
</header>
<main id="view" tabindex="-1"></main>
<p id="notice" role="status" hidden></p>
<footer id="player" hidden>
    <div class="playing"><strong id="playing-title"></strong><span id="playing-version"></span></div>
    <audio id="audio" preload="metadata"></audio>
    <div id="footer-transport"></div>
    <div id="vinyl" aria-hidden="true"><div class="record"><img alt="" hidden></div></div>
</footer>
</body>
</html>
