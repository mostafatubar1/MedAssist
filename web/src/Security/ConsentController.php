<?php

declare(strict_types=1);

namespace App\Security;

use App\Shared\{Access, Actor, ApiError, Audit, Codec, HttpInput, Write};
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpFoundation\{JsonResponse, Request};
use Symfony\Component\Routing\Attribute\Route;

final readonly class ConsentController
{
    private const CATEGORIES = ['Conversation history', 'Body map reports', 'Profile information', 'Consultation notes'];

    public function __construct(private Access $access, private Connection $db, private Write $write, private Audit $audit)
    {
    }

    #[Route('/api/security/consents', methods: ['GET'])]
    public function list(): JsonResponse
    {
        $id = $this->patientId($this->access->requireRole('patient'));
        return new JsonResponse(array_map($this->project(...), $this->db->fetchAllAssociative(
            'SELECT * FROM consent_settings WHERE patient_id = ? AND data_category IN (?, ?, ?, ?) ORDER BY data_category',
            [Codec::dbId($id), ...self::CATEGORIES]
        )));
    }

    #[Route('/api/security/consents', methods: ['PUT'])]
    public function update(Request $request): JsonResponse
    {
        $actor = $this->access->requireRole('patient');
        $body = HttpInput::body($request);
        HttpInput::keys($body, ['patient_id', 'data_category', 'shared']);
        $id = HttpInput::uuid($body['patient_id'] ?? null, 'patient_id', 'body');
        $category = $body['data_category'] ?? null;
        $shared = $body['shared'] ?? null;
        if (!in_array($category, self::CATEGORIES, true)) {
            HttpInput::invalid('data_category', 'enum', 'Choose a listed data category.');
        }
        if (!is_bool($shared)) {
            HttpInput::invalid('shared', 'bool_type', 'Input should be a valid boolean');
        }
        if ($id !== $this->patientId($actor)) {
            throw new ApiError(404, 'Patient profile not found');
        }
        return new JsonResponse($this->write->run(function (Connection $db) use ($actor, $id, $category, $shared): array {
            $db->executeStatement('INSERT INTO consent_settings (id, patient_id, data_category, shared) VALUES (?, ?, ?, ?)
                ON CONFLICT(patient_id, data_category) DO UPDATE SET shared = excluded.shared',
                [Codec::dbId(Codec::newId()), Codec::dbId($id), $category, (int) $shared]);
            $this->audit->append($actor, 'consent.updated.'.$category, $id);
            return $this->project($db->fetchAssociative(
                'SELECT * FROM consent_settings WHERE patient_id = ? AND data_category = ?', [Codec::dbId($id), $category]
            ));
        }));
    }

    #[Route('/api/security/audit-log', methods: ['GET'])]
    public function entries(): JsonResponse
    {
        $this->access->requireRole('admin');
        return new JsonResponse(array_map(static fn (array $row) => [
            'id' => Codec::uuid($row['id']), 'actor_id' => Codec::uuid($row['actor_id']),
            'action' => $row['action'], 'target_id' => $row['target_id'] === null ? null : Codec::uuid($row['target_id']),
            'timestamp' => Codec::utc($row['timestamp']), 'prev_hash' => $row['prev_hash'], 'hash' => $row['hash'],
        ], $this->db->fetchAllAssociative('SELECT * FROM audit_log_entries ORDER BY timestamp DESC, id DESC')));
    }

    private function patientId(Actor $actor): string
    {
        return $actor->patientId ?? throw new ApiError(409, 'This patient account has no linked patient profile.');
    }

    private function project(array $row): array
    {
        return [
            'id' => Codec::uuid($row['id']), 'patient_id' => Codec::uuid($row['patient_id']),
            'data_category' => $row['data_category'], 'shared' => (bool) $row['shared'],
        ];
    }
}
