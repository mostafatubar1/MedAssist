<?php

declare(strict_types=1);

namespace App\Operations;

use App\Shared\{Access, Actor, ApiError, Audit, Clock, Codec, HttpInput, Write};
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpFoundation\{JsonResponse, Request, Response};
use Symfony\Component\Routing\Attribute\Route;

final readonly class AdminWrites
{
    public function __construct(private Access $access, private Write $write, private Audit $audit, private Clock $clock)
    {
    }

    #[Route('/api/admin/users/{user_id}/status', methods: ['PATCH'])]
    public function status(Request $request, string $user_id): Response
    {
        $actor = $this->access->requireRole('admin');
        $body = HttpInput::body($request);
        HttpInput::keys($body, ['is_active']);
        return $this->changeStatus($actor, HttpInput::uuid($user_id, 'user_id'), $this->boolean($body, 'is_active'), false);
    }

    #[Route('/api/admin/users/{user_id}/archive', methods: ['POST'])]
    public function archive(string $user_id): Response
    {
        return $this->changeStatus($this->access->requireRole('admin'), HttpInput::uuid($user_id, 'user_id'), false, true);
    }

    private function changeStatus(Actor $actor, string $id, bool $active, bool $archive): Response
    {
        $this->write->run(function (Connection $db) use ($actor, $id, $active, $archive): void {
            $this->ensureAdmin($db, $actor);
            $key = Codec::dbId($id);
            $row = $db->fetchAssociative('SELECT * FROM users WHERE id = ?', [$key]);
            if ($row === false) {
                throw new ApiError(404, 'Account not found.');
            }
            if ($row['role'] === 'admin' && (bool) $row['is_active'] && (bool) $row['email_verified'] && !$active
                && (int) $db->fetchOne("SELECT COUNT(*) FROM users WHERE role = 'admin' AND is_active = 1 AND email_verified = 1") <= 1) {
                throw new ApiError(409, 'Keep at least one active administrator.');
            }
            $fields = [
                'is_active' => (int) $active,
                'auth_version' => (int) $row['auth_version'] + ((bool) $row['is_active'] !== $active ? 1 : 0),
                'archived_at' => $archive ? ($row['archived_at'] ?? Codec::dbTime($this->clock->now())) : ($active ? null : $row['archived_at']),
            ];
            $db->update('users', $fields, ['id' => $key]);
            $this->audit->append($actor, 'user.'.($archive ? 'archived' : ($active ? 'restored' : 'suspended')), $id);
        });
        return new Response(status: 204);
    }

    #[Route('/api/admin/users/{user_id}/label', methods: ['PATCH'])]
    public function label(Request $request, string $user_id): Response
    {
        $actor = $this->access->requireRole('admin');
        $id = HttpInput::uuid($user_id, 'user_id');
        $body = HttpInput::body($request);
        HttpInput::keys($body, ['display_name']);
        $name = $body['display_name'] ?? null;
        if (!is_string($name) || mb_strlen(trim($name)) > 80) {
            HttpInput::invalid('display_name', 'string_type', 'Enter a display name of up to 80 characters.');
        }
        $this->write->run(function (Connection $db) use ($actor, $id, $name): void {
            $this->ensureAdmin($db, $actor);
            if (!$db->update('users', ['display_name' => trim($name) === '' ? null : trim($name)], ['id' => Codec::dbId($id)])) {
                throw new ApiError(404, 'Account not found.');
            }
            $this->audit->append($actor, 'user.label.updated', $id);
        });
        return new Response(status: 204);
    }

    #[Route('/api/admin/patients/{patient_id}/assignment', methods: ['PUT'])]
    public function assign(Request $request, string $patient_id): Response
    {
        $actor = $this->access->requireRole('admin');
        $id = HttpInput::uuid($patient_id, 'patient_id');
        $body = HttpInput::body($request);
        HttpInput::keys($body, ['doctor_id']);
        if (!array_key_exists('doctor_id', $body)) {
            HttpInput::invalid('doctor_id', 'missing', 'Field required');
        }
        $doctor = $body['doctor_id'] === null ? null : Codec::dbId(HttpInput::uuid($body['doctor_id'], 'doctor_id', 'body'));
        $this->write->run(function (Connection $db) use ($actor, $id, $doctor): void {
            $this->ensureAdmin($db, $actor);
            $key = Codec::dbId($id);
            if ($db->fetchOne('SELECT id FROM patients WHERE id = ?', [$key]) === false) {
                throw new ApiError(404, 'Patient profile not found.');
            }
            if ($doctor !== null && $db->fetchOne("SELECT id FROM users WHERE id = ? AND role = 'doctor'
                AND is_active = 1 AND email_verified = 1", [$doctor]) === false) {
                throw new ApiError(422, 'Choose an active, verified doctor.');
            }
            $db->update('patients', ['doctor_id' => $doctor], ['id' => $key]);
            $this->audit->append($actor, 'patient.assignment.updated', $id);
        });
        return new Response(status: 204);
    }

    #[Route('/api/admin/settings', methods: ['PUT'])]
    public function settings(Request $request): JsonResponse
    {
        $actor = $this->access->requireRole('admin');
        $body = HttpInput::body($request);
        HttpInput::keys($body, ['registration_open', 'forum_posting']);
        $settings = ['registration_open' => $this->boolean($body, 'registration_open'),
            'forum_posting' => $this->boolean($body, 'forum_posting')];
        $this->write->run(function (Connection $db) use ($actor, $settings): void {
            $this->ensureAdmin($db, $actor);
            $db->update('system_settings', array_map(intval(...), $settings), ['id' => 1]);
            $this->audit->append($actor, 'settings.updated', null);
        });
        return new JsonResponse($settings);
    }

    #[Route('/api/admin/reviews/{answer_id}', methods: ['PUT'])]
    public function review(Request $request, string $answer_id): Response
    {
        $actor = $this->access->requireRole('admin');
        $id = HttpInput::uuid($answer_id, 'answer_id');
        $body = HttpInput::body($request);
        HttpInput::keys($body, ['status', 'version']);
        $status = $body['status'] ?? null;
        if (!in_array($status, ['referred', 'resolved'], true)) {
            HttpInput::invalid('status', 'literal_error', 'Choose referred or resolved.');
        }
        $version = HttpInput::uuid($body['version'] ?? null, 'version', 'body');
        $this->write->run(function (Connection $db) use ($actor, $id, $version, $status): void {
            $this->ensureAdmin($db, $actor);
            $newVersion = Codec::dbId(Codec::newId());
            $key = Codec::dbId($id);
            if (!$db->update('answer_feedback', ['version' => $newVersion], ['answer_id' => $key, 'version' => Codec::dbId($version)])) {
                throw new ApiError(409, 'Feedback changed. Reload the queue before updating triage.');
            }
            $db->executeStatement('INSERT INTO answer_triage (answer_id, feedback_version, status, updated_at) VALUES (?, ?, ?, ?)
                ON CONFLICT(answer_id) DO UPDATE SET feedback_version = excluded.feedback_version,
                status = excluded.status, updated_at = excluded.updated_at',
                [$key, $newVersion, $status, Codec::dbTime($this->clock->now())]);
            $this->audit->append($actor, 'feedback.triage.'.$status, $id);
        });
        return new Response(status: 204);
    }

    private function boolean(array $body, string $key): bool
    {
        if (!is_bool($body[$key] ?? null)) {
            HttpInput::invalid($key, 'bool_type', 'Input should be a valid boolean');
        }
        return $body[$key];
    }

    private function ensureAdmin(Connection $db, Actor $actor): void
    {
        if ($db->fetchOne("SELECT 1 FROM users WHERE id = ? AND role = 'admin' AND is_active = 1 AND email_verified = 1",
            [Codec::dbId($actor->id)]) === false) {
            throw new ApiError(401, 'Session is no longer valid');
        }
    }
}
