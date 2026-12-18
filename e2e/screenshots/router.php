<?php

declare(strict_types=1);

/**
 * Router für den lokalen Screenshot-Harness (`php -S`).
 *
 * /api/* geht an die echte PHP-API, alles andere an dist/. Der Harness läuft
 * auf 127.0.0.1, deshalb darf die API dem Test-SSO-Header vertrauen
 * (LTB_SSO_TRUSTED_PROXY=127.0.0.1/32); Caddy ist hier nicht beteiligt.
 */
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$path = is_string($path) ? $path : '/';

if (str_starts_with($path, '/api/')) {
    require __DIR__ . '/../../api/index.php';

    return true;
}

$file = __DIR__ . '/../../dist' . $path;

if ($path !== '/' && is_file($file)) {
    return false;
}

if ($path === '/' && is_file(__DIR__ . '/../../dist/index.html')) {
    readfile(__DIR__ . '/../../dist/index.html');

    return true;
}

http_response_code(404);
echo 'Not found';

return true;
