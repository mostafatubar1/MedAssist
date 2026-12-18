<?php

declare(strict_types=1);

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$statePath = getenv('FAKE_AI_STATE');
$state = json_decode((string) file_get_contents($statePath), true, flags: JSON_THROW_ON_ERROR);
header('Content-Type: application/json');

if ($path === '/internal/v1/evaluation' && $_SERVER['REQUEST_METHOD'] === 'GET') {
    http_response_code($state['evaluation_status'] ?? 200);
    echo json_encode($state['evaluation'] ?? ['run' => null]);
    exit;
}

if ($path !== '/internal/v1/answer' || $_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(404);
    echo '{}';
    exit;
}

$request = json_decode((string) file_get_contents('php://input'), true);
$state['calls'] = ($state['calls'] ?? 0) + 1;
$state['payloads'][] = $request;
if (($state['expire_next'] ?? false) === true) {
    $db = new PDO('sqlite:'.getenv('FAKE_AI_DB'));
    $db->exec("UPDATE questions SET created_at = '2020-01-01 00:00:00.000000' WHERE id = (SELECT id FROM questions WHERE status='pending' ORDER BY created_at DESC,id DESC LIMIT 1)");
    $state['expire_next'] = false;
}
file_put_contents($statePath, json_encode($state), LOCK_EX);

$mode = $state['mode'] ?? 'answered';
if ($mode === 'busy') { http_response_code(503); echo json_encode(['code'=>'busy']); exit; }
if ($mode === 'index_unavailable') { http_response_code(503); echo json_encode(['code'=>'index_unavailable']); exit; }
if ($mode === 'rate_limited') { http_response_code(429); header('Retry-After: 12'); echo json_encode(['code'=>'rate_limited']); exit; }
if ($mode === 'invalid_json') { echo '{'; exit; }
if ($mode === 'bad_union') { echo json_encode(['status'=>'answered','text'=>'malformed','sources'=>[]]); exit; }
if ($mode === 'abstained') { echo json_encode(['status'=>'abstained','reason_code'=>'insufficient_evidence']); exit; }
echo json_encode(['status'=>'answered','text'=>'A polygon is a closed shape. [1]','sources'=>[
    ['chunk_id'=>'fixture-polygon','title'=>'Synthetic geometry','url'=>'https://example.com/geometry','snippet'=>'A polygon is a closed shape.'],
]]);
