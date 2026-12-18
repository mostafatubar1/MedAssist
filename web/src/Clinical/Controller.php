<?php

declare(strict_types=1);

namespace App\Clinical;

use App\Shared\Access;
use App\Shared\Actor;
use App\Shared\Audit;
use App\Shared\ApiError;
use App\Shared\Clock;
use App\Shared\Codec;
use App\Shared\HttpInput;
use App\Shared\Pending;
use App\Shared\Write;
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;

#[Route('/api')]
final readonly class Controller
{
    public function __construct(
        private Access $access,
        private Connection $db,
        private Policy $policy,
        private FhirClient $fhir,
        private Write $write,
        private Pending $pending,
        private Audit $audit,
        private Clock $clock,
    ) {}
    private function id(string $id): string
    {
        return Codec::dbId($id);
    }
    private function date(string $value): string
    {
        return Codec::utc($value);
    }
    private function log(Actor $actor, string $action, ?string $target = null): void
    {
        $this->write->run(fn() => $this->audit->append($actor, $action, $target));
    }

    #[Route('/dashboard/queue', methods: ['GET'])]
    public function queue(): JsonResponse
    {
        $this->pending->reconcile();
        $actor = $this->access->requireRole('doctor', 'admin');
        if ($actor->role === 'admin') {
            $rows = $this->db->fetchAllAssociative(
                'SELECT id,status,created_at FROM questions ORDER BY created_at DESC,id DESC',
            );
            foreach ($rows as &$r) {
                $r['id'] = Codec::uuid($r['id']);
                $r['created_at'] = $this->date($r['created_at']);
            }
            return new JsonResponse($rows);
        }
        $rows = $this->db->fetchAllAssociative(
            "SELECT q.id,q.patient_id,q.text,q.status,q.created_at,p.profile,u.display_name,COALESCE(c.shared,0) profile_shared FROM questions q JOIN patients p ON p.id=q.patient_id JOIN users u ON u.id=p.user_id LEFT JOIN consent_settings c ON c.patient_id=p.id AND c.data_category='Profile information' WHERE q.doctor_id=? AND " . Policy::SHARED_CONVERSATION . " ORDER BY q.created_at DESC,q.id DESC",
            [$this->id($actor->id), $this->id($actor->id)],
        );
        foreach ($rows as &$r) {
            $r['id'] = Codec::uuid($r['id']);
            $r['patient_id'] = Codec::uuid($r['patient_id']);
            $r['created_at'] = $this->date($r['created_at']);
            $r['patient_name'] = $this->sharedName($r['profile'], $r['display_name'], (bool) $r['profile_shared']);
            unset($r['profile'], $r['display_name'], $r['profile_shared']);
        }
        $this->log($actor, 'dashboard.queue.read');
        return new JsonResponse($rows);
    }

    #[Route('/patient-memory/patients', methods: ['GET'])]
    public function patients(): JsonResponse
    {
        $a = $this->access->requireRole('doctor');
        $rows = $this->db->fetchAllAssociative(
            "SELECT p.id,p.profile,u.display_name,COALESCE(c.shared,0) shared FROM patients p JOIN users u ON u.id=p.user_id LEFT JOIN consent_settings c ON c.patient_id=p.id AND c.data_category='Profile information' WHERE " . Policy::SHARED_CONVERSATION . " ORDER BY p.created_at DESC,p.id",
            [$this->id($a->id)],
        );
        $this->log($a, 'patient_memory.patients.read');
        return new JsonResponse(
            array_map(
                fn(array $row) => [
                    'patient_id' => Codec::uuid($row['id']),
                    'patient_name' => $this->sharedName($row['profile'], $row['display_name'], (bool) $row['shared']),
                ],
                $rows,
            ),
        );
    }

    private function sharedName(string $profile, ?string $label, bool $shared): ?string
    {
        if (!$shared) {
            return null;
        }
        $name = json_decode($profile, true)['name'] ?? null;
        $name = is_string($name) ? trim($name) : '';
        return $name !== '' ? $name : ($label ?: null);
    }

    #[Route('/patient-memory/{patient_id}', methods: ['GET'])]
    public function thread(string $patient_id): JsonResponse
    {
        $this->pending->reconcile();
        $a = $this->access->requireRole('doctor');
        $p = HttpInput::uuid($patient_id, 'patient_id');
        $this->policy->visible($this->db, $a->id, $p);
        $rows = $this->db->fetchAllAssociative(
            'SELECT q.*, a.id answer_id, a.text answer_text, a.sources answer_sources, a.created_at answer_created
             FROM questions q JOIN patients p ON p.id = q.patient_id LEFT JOIN answers a ON a.question_id = q.id
             WHERE q.patient_id = ? AND q.doctor_id = ? AND '.Policy::SHARED_CONVERSATION.' ORDER BY q.created_at, q.id',
            [$this->id($p), $this->id($a->id), $this->id($a->id)],
        );
        $messages = [];
        foreach ($rows as $r) {
            $messages[] = [
                'role' => 'patient',
                'content' => $r['text'],
                'timestamp' => $this->date($r['created_at']),
                'has_reference' => false,
                'answer_id' => null,
                'question_id' => Codec::uuid($r['id']),
                'status' => $r['status'],
                'reason' => $r['reason'],
                'sources' => [],
            ];
            if ($r['answer_id']) {
                $sources = json_decode($r['answer_sources'], true) ?: [];
                $sources = array_map(
                    static fn($s) => [
                        'chunk_id' => $s['chunk_id'] ?? null,
                        'title' => $s['title'] ?? '',
                        'url' => $s['url'] ?? '',
                        'snippet' => $s['snippet'] ?? null,
                    ],
                    $sources,
                );
                $messages[] = [
                    'role' => 'assistant',
                    'content' => $r['answer_text'],
                    'timestamp' => $this->date($r['answer_created']),
                    'has_reference' => count($sources) > 0,
                    'answer_id' => Codec::uuid($r['answer_id']),
                    'question_id' => Codec::uuid($r['id']),
                    'status' => null,
                    'reason' => null,
                    'sources' => $sources,
                ];
            }
        }
        usort($messages, static fn($x, $y) => new \DateTimeImmutable($x['timestamp']) <=> new \DateTimeImmutable($y['timestamp']));
        $this->policy->visible($this->db, $a->id, $p);
        $this->log($a, 'patient_memory.read', $p);
        return new JsonResponse([
            'patient_id' => $p,
            'doctor_id' => $a->id,
            'updated_at' => $messages ? end($messages)['timestamp'] : null,
            'messages' => $messages,
        ]);
    }

    private function noteOut(array $r): array
    {
        return [
            'id' => Codec::uuid($r['id']),
            'text' => $r['text'],
            'answer_id' => $r['answer_id'] ? Codec::uuid($r['answer_id']) : null,
            'created_at' => $this->date($r['created_at']),
            'updated_at' => $this->date($r['updated_at']),
            'ehr_document_id' => $r['ehr_document_id'],
            'export_started' => (bool) $r['export_started'],
        ];
    }

    #[Route('/patient-memory/{patient_id}/notes', methods: ['GET'])]
    public function notes(string $patient_id): JsonResponse
    {
        $a = $this->access->requireRole('doctor');
        $p = HttpInput::uuid($patient_id, 'patient_id');
        $rows = $this->db->transactional(function (Connection $db) use ($a, $p): array {
            $this->policy->consultation($db, $a->id, $p);
            return $db->fetchAllAssociative(
                'SELECT * FROM consultation_notes WHERE patient_id=? AND author_id=? ORDER BY created_at DESC',
                [$this->id($p), $this->id($a->id)],
            );
        });
        return new JsonResponse([
            'notes' => array_map(fn($r) => $this->noteOut($r), $rows),
            'ehr_configured' => $this->fhir->configured($p),
        ]);
    }

    private function noteBody(Request $request): array
    {
        $b = HttpInput::body($request);
        HttpInput::keys($b, ['text', 'answer_id']);
        $text = $b['text'] ?? null;
        if (!is_string($text) || trim($text) === '' || mb_strlen(trim($text)) > 1800) {
            HttpInput::invalid('text', 'string_too_long', 'Text must contain 1 to 1800 characters.');
        }
        $answer = $b['answer_id'] ?? null;
        if ($answer !== null) {
            $answer = HttpInput::uuid($answer, 'answer_id', 'body');
        }
        return [trim($text), $answer];
    }

    #[Route('/patient-memory/{patient_id}/notes', methods: ['POST'])]
    public function createNote(string $patient_id, Request $request): JsonResponse
    {
        $a = $this->access->requireRole('doctor');
        $p = HttpInput::uuid($patient_id, 'patient_id');
        [$text, $answer] = $this->noteBody($request);
        $id = Codec::newId();
        $now = Codec::dbTime($this->clock->now());
        $this->write->run(function (Connection $db) use ($a, $p, $answer, $id, $text, $now) {
            $this->policy->consultation($db, $a->id, $p);
            $this->policy->answer($db, $a->id, $p, $answer);
            $db->insert('consultation_notes', [
                'id' => $this->id($id),
                'patient_id' => $this->id($p),
                'author_id' => $this->id($a->id),
                'answer_id' => $answer ? $this->id($answer) : null,
                'text' => $text,
                'created_at' => $now,
                'updated_at' => $now,
                'ehr_document_id' => null,
                'export_started' => 0,
            ]);
            $this->audit->append($a, 'consultation.note.created', $p);
        });
        $row = $this->db->fetchAssociative('SELECT * FROM consultation_notes WHERE id=?', [$this->id($id)]);
        return new JsonResponse($this->noteOut($row), 201);
    }

    #[Route('/patient-memory/{patient_id}/notes/{note_id}', methods: ['PUT'])]
    public function editNote(string $patient_id, string $note_id, Request $request): JsonResponse
    {
        $a = $this->access->requireRole('doctor');
        $p = HttpInput::uuid($patient_id, 'patient_id');
        $n = HttpInput::uuid($note_id, 'note_id');
        [$text, $answer] = $this->noteBody($request);
        $this->write->run(function (Connection $db) use ($a, $p, $n, $text, $answer) {
            $row = $this->policy->note($db, $a->id, $p, $n);
            if ($row['export_started']) {
                throw new ApiError(409, 'This note is locked for FHIR delivery.');
            }
            $this->policy->answer($db, $a->id, $p, $answer);
            $db->update(
                'consultation_notes',
                [
                    'text' => $text,
                    'answer_id' => $answer ? $this->id($answer) : null,
                    'updated_at' => Codec::dbTime($this->clock->now()),
                ],
                ['id' => $this->id($n), 'export_started' => 0],
            );
            $this->audit->append($a, 'consultation.note.updated', $n);
        });
        return new JsonResponse(
            $this->noteOut(
                $this->db->fetchAssociative('SELECT * FROM consultation_notes WHERE id=?', [$this->id($n)]),
            ),
        );
    }

    #[Route('/patient-memory/{patient_id}/notes/{note_id}', methods: ['DELETE'])]
    public function deleteNote(string $patient_id, string $note_id): JsonResponse
    {
        $a = $this->access->requireRole('doctor');
        $p = HttpInput::uuid($patient_id, 'patient_id');
        $n = HttpInput::uuid($note_id, 'note_id');
        $this->write->run(function (Connection $db) use ($a, $p, $n) {
            $r = $this->policy->note($db, $a->id, $p, $n);
            if ($r['export_started']) {
                throw new ApiError(409, 'This note is locked for FHIR delivery.');
            }
            $db->delete('consultation_notes', ['id' => $this->id($n), 'export_started' => 0]);
            $this->audit->append($a, 'consultation.note.deleted', $n);
        });
        return new JsonResponse(null, 204);
    }

    #[Route('/patient-memory/{patient_id}/chart', methods: ['GET'])]
    public function chart(string $patient_id): JsonResponse
    {
        $a = $this->access->requireRole('doctor');
        $p = HttpInput::uuid($patient_id, 'patient_id');
        $this->policy->consultation($this->db, $a->id, $p);
        $chart = $this->fhir->chart($p);
        $this->policy->consultation($this->db, $a->id, $p);
        $this->log($a, 'consultation.chart.read', $p);
        return new JsonResponse($chart);
    }

    #[Route('/patient-memory/{patient_id}/notes/{note_id}/export', methods: ['POST'])]
    public function export(string $patient_id, string $note_id, Request $request): JsonResponse
    {
        $a = $this->access->requireRole('doctor');
        $p = HttpInput::uuid($patient_id, 'patient_id');
        $n = HttpInput::uuid($note_id, 'note_id');
        $b = HttpInput::body($request);
        HttpInput::keys($b, ['confirm', 'chart_id']);
        if (($b['confirm'] ?? null) !== true) {
            HttpInput::invalid('confirm', 'literal_error', 'Confirmation is required.');
        }
        if (
            array_key_exists('chart_id', $b) &&
            $b['chart_id'] !== null &&
            (!is_string($b['chart_id']) || preg_match('/\A[A-Za-z0-9.-]{1,64}\z/', $b['chart_id']) !== 1)
        ) {
            HttpInput::invalid('chart_id', 'string_pattern_mismatch', 'Invalid chart identifier.');
        }
        $this->policy->consultation($this->db, $a->id, $p);
        $chart = $this->fhir->chart($p);
        if (isset($b['chart_id']) && $b['chart_id'] !== $chart['id']) {
            throw new ApiError(409, 'The linked chart changed. Verify the chart and confirm again.');
        }
        $row = $this->policy->note($this->db, $a->id, $p, $n);
        $priorBinding = $this->db->fetchOne('SELECT chart_id FROM consultation_export_charts WHERE note_id=?', [
            $this->id($n),
        ]);
        if (
            $row['ehr_document_id'] !== null &&
            $priorBinding === false &&
            !$this->fhir->verifyExisting($row, $chart['id'])
        ) {
            throw new ApiError(502, 'The saved FHIR document could not be verified.');
        }
        $reservation = $this->write->run(function (Connection $db) use ($n, $chart, $a, $p) {
            $current = $this->policy->note($db, $a->id, $p, $n);
            $bound = $db->fetchOne('SELECT chart_id FROM consultation_export_charts WHERE note_id=?', [
                $this->id($n),
            ]);
            if ($current['ehr_document_id'] !== null) {
                if ($bound !== false && $bound !== $chart['id']) {
                    throw new ApiError(
                        409,
                        'The confirmed chart changed. Reconcile the original export before proceeding.',
                    );
                }
                if ($bound === false) {
                    $db->insert('consultation_export_charts', [
                        'note_id' => $this->id($n),
                        'chart_id' => $chart['id'],
                    ]);
                }
                $this->audit->append($a, 'consultation.note.export_requested', $n);
                return ['row' => $current, 'already' => true];
            }
            if ($current['export_started'] && $bound === false) {
                throw new ApiError(409, 'This legacy export is unresolved and requires operator reconciliation.');
            }
            if ($bound !== false && $bound !== $chart['id']) {
                throw new ApiError(409, 'The linked chart changed. Reconcile the original chart before retrying.');
            }
            if ($bound === false) {
                $db->insert('consultation_export_charts', [
                    'note_id' => $this->id($n),
                    'chart_id' => $chart['id'],
                ]);
            }
            $db->update('consultation_notes', ['export_started' => 1], ['id' => $this->id($n)]);
            $this->audit->append($a, 'consultation.note.export_requested', $n);
            return ['row' => $current, 'already' => false];
        });
        $row = $reservation['row'];
        if ($reservation['already']) {
            if (!$this->fhir->verifyExisting($row, $chart['id'])) {
                throw new ApiError(502, 'The saved FHIR document could not be verified.');
            }
            $this->policy->consultation($this->db, $a->id, $p);
            return new JsonResponse($this->noteOut($row));
        }
        $this->policy->consultation($this->db, $a->id, $p);
        $doc = $this->fhir->export($row, $chart['id']);
        $this->write->run(function (Connection $db) use ($a, $n, $doc) {
            $db->update(
                'consultation_notes',
                ['ehr_document_id' => $doc],
                ['id' => $this->id($n), 'export_started' => 1],
            );
            $this->audit->append($a, 'consultation.note.export_confirmed', $n);
        });
        $this->policy->consultation($this->db, $a->id, $p);
        return new JsonResponse(
            $this->noteOut(
                $this->db->fetchAssociative('SELECT * FROM consultation_notes WHERE id=?', [$this->id($n)]),
            ),
        );
    }
}
