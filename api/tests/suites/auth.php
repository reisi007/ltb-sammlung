<?php

declare(strict_types=1);

echo "Nur SSO, kein Passwort-Login\n";
$body = json_encode(
    ['username' => 'admin', 'password' => bin2hex(random_bytes(8))],
    JSON_THROW_ON_ERROR
);

foreach (['/api/login', '/api/auth/login', '/api/logout', '/api/auth/logout'] as $path) {
    $response = $api->dispatch('POST', $path, sso_server('admin'), $body, strlen($body));
    check("{$path} ist entfernt", $response['status'] === 404);
}

$oldCookie = [
    'HTTP_HOST' => 'ltb.test',
    'REMOTE_ADDR' => '10.0.0.1',
    'HTTP_COOKIE' => 'auth=' . str_repeat('a', 64),
];
$response = $api->dispatch('GET', '/api/collection', $oldCookie, '', 0);
check('altes Session-Cookie wird nicht mehr akzeptiert', $response['status'] === 401);

$response = $api->dispatch('GET', '/api/me', sso_server('admin'), '', 0);
check('SSO-Header vom vertrauten Proxy ist 200', $response['status'] === 200);

$foreign = ['HTTP_HOST' => 'ltb.test', 'REMOTE_ADDR' => '192.0.2.1']
    + ['HTTP_X_AUTHENTIK_USERNAME' => 'admin'];
$response = $api->dispatch('GET', '/api/me', $foreign, '', 0);
check('SSO-Header von fremder IP ist 401', $response['status'] === 401);

$ambiguous = ['HTTP_HOST' => 'ltb.test', 'REMOTE_ADDR' => '10.0.0.1']
    + ['HTTP_X_AUTHENTIK_USERNAME' => 'admin, zoe'];
$response = $api->dispatch('GET', '/api/me', $ambiguous, '', 0);
check('mehrdeutiger SSO-Header ist 401', $response['status'] === 401);

$empty = ['HTTP_HOST' => 'ltb.test', 'REMOTE_ADDR' => '10.0.0.1']
    + ['HTTP_X_AUTHENTIK_USERNAME' => ''];
$response = $api->dispatch('GET', '/api/me', $empty, '', 0);
check('leerer SSO-Header ist 401', $response['status'] === 401);
