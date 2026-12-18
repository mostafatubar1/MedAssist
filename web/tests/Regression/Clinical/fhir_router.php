<?php

declare(strict_types=1);

$statePath = getenv('FAKE_FHIR_STATE');
$state = $statePath && is_file($statePath) ? json_decode((string) file_get_contents($statePath), true) : ['documents' => [], 'creates' => 0, 'reads' => 0];
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
header('Content-Type: application/fhir+json');

if ($method === 'GET' && preg_match('~\A/Patient/([A-Za-z0-9.-]+)\z~', $path, $m)) {
    echo json_encode(['resourceType' => 'Patient', 'id' => $m[1], 'active' => true]);
    exit;
}

if ($method === 'POST' && $path === '/DocumentReference') {
    $data = json_decode((string) file_get_contents('php://input'), true);
    $state['if_none_exist'][] = $_SERVER['HTTP_IF_NONE_EXIST'] ?? null;
    $identifier = $data['identifier'][0]['value'] ?? '';
    $key = $identifier;
    if (!isset($state['documents'][$key])) {
        $state['creates']++;
        $id = 'doc-'.$state['creates'];
        if (($state['wrong_patient'] ?? false) === true) $data['subject']['reference'] = 'Patient/wrong-chart';
        $data['resourceType'] = 'DocumentReference';
        $data['id'] = $id;
        $state['documents'][$key] = $data;
    }
    file_put_contents($statePath, json_encode($state), LOCK_EX);
    http_response_code(201);
    echo json_encode($state['documents'][$key]);
    exit;
}

if ($method === 'GET' && preg_match('~\A/DocumentReference/([A-Za-z0-9.-]+)\z~', $path, $m)) {
    foreach ($state['documents'] as $document) {
        if (($document['id'] ?? null) === $m[1]) {
            $state['reads']++;
            file_put_contents($statePath, json_encode($state), LOCK_EX);
            if (($state['corrupt_first_readback'] ?? false) === true && $state['reads'] === 1) $document['subject']['reference'] = 'Patient/wrong-chart';
            echo json_encode($document);
            exit;
        }
    }
}

http_response_code(404);
echo json_encode(['resourceType' => 'OperationOutcome']);
