<?php

declare(strict_types=1);

namespace App\Questions;

use App\Shared\{Access, AiClient, ApiError, Clock, Codec, HttpInput, Pending, Write};
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Symfony\Component\HttpFoundation\{JsonResponse, Request};
use Symfony\Component\Routing\Attribute\Route;

final readonly class QuestionsController
{
    public function __construct(
        private Access $access, private Connection $db, private Write $write, private Clock $clock,
        private Pending $pending, private Preflight $preflight, private AiClient $ai,
    ) {
    }

    #[Route('/api/rag/questions', methods: ['POST'])]
    public function submit(Request $request): JsonResponse
    {
        $actor = $this->access->requireRole('patient', 'doctor');
        [$requestId, $text, $category, $labels] = $this->preflight->validate(HttpInput::body($request), $actor->role);
        $questionId = Codec::dbId(Codec::newId());
        try {
            $created = $this->write->run(function (Connection $db) use ($actor, $questionId, $requestId, $text, $category) {
                $patientId = $doctorId = null;
                if ($actor->role === 'patient') {
                    $patient = $db->fetchAssociative("SELECT p.id, CASE WHEN EXISTS (
                        SELECT 1 FROM consent_settings c WHERE c.patient_id = p.id AND c.data_category = 'Conversation history' AND c.shared = 1
                        ) THEN p.doctor_id END AS doctor_id FROM patients p WHERE p.user_id = ?", [Codec::dbId($actor->id)]);
                    if ($patient === false) {
                        throw new ApiError(409, 'This patient account has no linked patient profile.');
                    }
                    $patientId = $patient['id'];
                    $doctorId = $patient['doctor_id'];
                }
                $time = $this->clock->now();
                $db->insert('questions', [
                    'id' => $questionId, 'author_id' => Codec::dbId($actor->id), 'patient_id' => $patientId,
                    'doctor_id' => $doctorId, 'request_id' => Codec::dbId($requestId), 'text' => $text,
                    'category' => $category, 'status' => 'pending', 'created_at' => Codec::dbTime($time),
                ]);
                return $time;
            });
        } catch (UniqueConstraintViolationException) {
            throw new ApiError(409, 'This request ID has already been used. Reload your history.');
        }

        try {
            $outcome = $this->ai->answer($text, $category, $labels, $created->modify('+5 minutes'));
        } catch (ApiError $error) {
            $this->finish($questionId, 'failed', $error->getMessage());
            throw $error;
        }
        if ($outcome['status'] === 'answered') {
            $this->finish($questionId, 'answered', null, $outcome);
        } else {
            $reason = $outcome['reason_code'] === 'insufficient_evidence'
                ? 'The local knowledge base did not contain enough relevant evidence.'
                : 'The available evidence could not support a validated answer.';
            $this->finish($questionId, 'abstained', $reason);
        }
        return new JsonResponse($this->result($this->db->fetchAssociative('SELECT * FROM questions WHERE id = ?', [$questionId])), 201);
    }

    private function finish(string $id, string $status, ?string $reason, ?array $answer = null): void
    {
        $completed = $this->write->run(function (Connection $db) use ($id, $status, $reason, $answer): bool {
            $changed = $db->executeStatement("UPDATE questions SET status = ?, reason = ?
                WHERE id = ? AND status = 'pending' AND created_at > ?", [$status, $reason, $id, $this->pending->cutoff()]);
            if (!$changed) {
                $db->executeStatement("UPDATE questions SET status = 'failed', reason = ?
                    WHERE id = ? AND status = 'pending'", [Pending::REASON, $id]);
                return false;
            }
            if ($answer !== null) {
                $db->insert('answers', [
                    'id' => Codec::dbId(Codec::newId()), 'question_id' => $id, 'text' => $answer['text'],
                    'sources' => json_encode($answer['sources'], JSON_THROW_ON_ERROR),
                    'created_at' => Codec::dbTime($this->clock->now()),
                ]);
            }
            return true;
        });
        if (!$completed) {
            throw new ApiError(504, Pending::REASON);
        }
    }

    #[Route('/api/rag/questions', methods: ['GET'])]
    public function history(): JsonResponse
    {
        $actor = $this->access->requireRole('patient', 'doctor');
        $this->pending->reconcile();
        return new JsonResponse(array_map($this->result(...), $this->db->fetchAllAssociative(
            'SELECT * FROM questions WHERE author_id = ? ORDER BY created_at DESC, id DESC', [Codec::dbId($actor->id)]
        )));
    }

    private function result(array $row): array
    {
        $answer = $this->db->fetchAssociative('SELECT a.*, f.rating, f.accuracy_concern
            FROM answers a LEFT JOIN answer_feedback f ON f.answer_id = a.id WHERE a.question_id = ?', [$row['id']]);
        $nullableId = static fn (?string $id): ?string => $id === null ? null : Codec::uuid($id);
        return [
            'question' => [
                'id' => Codec::uuid($row['id']), 'patient_id' => $nullableId($row['patient_id']),
                'doctor_id' => $nullableId($row['doctor_id']), 'text' => $row['text'], 'category' => $row['category'],
                'status' => $row['status'], 'created_at' => Codec::utc($row['created_at']),
            ],
            'answer' => $answer === false ? null : [
                'id' => Codec::uuid($answer['id']), 'question_id' => Codec::uuid($answer['question_id']), 'text' => $answer['text'],
                'sources' => array_map(static fn (array $source) => [
                    'chunk_id' => $source['chunk_id'] ?? null, 'title' => $source['title'], 'url' => $source['url'],
                    'snippet' => $source['snippet'] ?? null,
                ], json_decode($answer['sources'], true, flags: JSON_THROW_ON_ERROR) ?? []),
                'grounding_confidence' => $answer['grounding_confidence'], 'created_at' => Codec::utc($answer['created_at']),
                'rating' => $answer['rating'], 'accuracy_concern' => (bool) $answer['accuracy_concern'],
            ],
            'reason' => $row['reason'],
        ];
    }
}
