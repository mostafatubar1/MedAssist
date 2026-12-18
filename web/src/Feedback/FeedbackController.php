<?php

declare(strict_types=1);

namespace App\Feedback;

use App\Shared\Access;
use App\Shared\AnswerAccess;
use App\Shared\ApiError;
use App\Shared\Audit;
use App\Shared\Codec;
use App\Shared\HttpInput;
use App\Shared\Write;
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;

final readonly class FeedbackController
{
    public function __construct(
        private Connection $db,
        private Access $access,
        private AnswerAccess $answers,
        private Write $write,
        private Audit $audit,
    ) {}

    #[Route(
        '/api/rag/answers/{answerId}/feedback',
        requirements: ['answerId' => '[A-Fa-f0-9-]+'],
        methods: ['POST'],
    )]
    public function create(string $answerId, Request $request): JsonResponse
    {
        $actor = $this->access->requireRole('patient', 'doctor');
        $id = HttpInput::uuid($answerId, 'answerId');
        $this->answers->requireOwned($actor, $id);
        $data = $this->payload($request);
        $this->write->run(function (Connection $db) use ($actor, $id, $data): void {
            if ($db->fetchOne('SELECT 1 FROM answer_feedback WHERE answer_id=?', [Codec::dbId($id)])) {
                throw new ApiError(409, 'Feedback already exists');
            }
            $db->insert('answer_feedback', [
                'answer_id' => Codec::dbId($id),
                'rating' => $data['rating'],
                'accuracy_concern' => $data['accuracy_concern'] ? 1 : 0,
                'version' => Codec::dbId(Codec::newId()),
            ]);
            $this->audit->append($actor, 'created_answer_feedback', $id);
        });
        return new JsonResponse($this->read($id), 201);
    }

    #[Route(
        '/api/rag/answers/{answerId}/feedback',
        requirements: ['answerId' => '[A-Fa-f0-9-]+'],
        methods: ['GET'],
    )]
    public function get(string $answerId): JsonResponse
    {
        $actor = $this->access->requireRole('patient', 'doctor');
        $id = HttpInput::uuid($answerId, 'answerId');
        $this->answers->requireOwned($actor, $id);
        return new JsonResponse($this->read($id));
    }

    #[Route(
        '/api/rag/answers/{answerId}/feedback',
        requirements: ['answerId' => '[A-Fa-f0-9-]+'],
        methods: ['PUT'],
    )]
    public function update(string $answerId, Request $request): JsonResponse
    {
        $actor = $this->access->requireRole('patient', 'doctor');
        $id = HttpInput::uuid($answerId, 'answerId');
        $this->answers->requireOwned($actor, $id);
        $data = $this->payload($request);
        $this->write->run(function (Connection $db) use ($actor, $id, $data): void {
            $old = $db->fetchAssociative('SELECT rating,accuracy_concern FROM answer_feedback WHERE answer_id=?', [
                Codec::dbId($id),
            ]);
            if (!$old) {
                throw new ApiError(404, 'Feedback not found');
            }
            $material =
                $old['rating'] !== $data['rating'] ||
                (bool) $old['accuracy_concern'] !== $data['accuracy_concern'];
            $values = ['rating' => $data['rating'], 'accuracy_concern' => $data['accuracy_concern'] ? 1 : 0];
            if ($material) {
                $values['version'] = Codec::dbId(Codec::newId());
            }
            $db->update('answer_feedback', $values, ['answer_id' => Codec::dbId($id)]);
            $this->audit->append($actor, 'updated_answer_feedback', $id);
        });
        return new JsonResponse($this->read($id));
    }

    #[Route(
        '/api/rag/answers/{answerId}/feedback',
        requirements: ['answerId' => '[A-Fa-f0-9-]+'],
        methods: ['DELETE'],
    )]
    public function delete(string $answerId): Response
    {
        $actor = $this->access->requireRole('patient', 'doctor');
        $id = HttpInput::uuid($answerId, 'answerId');
        $this->answers->requireOwned($actor, $id);
        $this->write->run(function (Connection $db) use ($actor, $id): void {
            if ($db->executeStatement('DELETE FROM answer_feedback WHERE answer_id=?', [Codec::dbId($id)]) !== 1) {
                throw new ApiError(404, 'Feedback not found');
            }
            $this->audit->append($actor, 'deleted_answer_feedback', $id);
        });
        return new Response('', 204);
    }

    private function payload(Request $request): array
    {
        $b = HttpInput::body($request);
        HttpInput::keys($b, ['rating', 'accuracy_concern']);
        if (
            !is_string($b['rating'] ?? null) ||
            !in_array($b['rating'], ['helpful', 'not-helpful', 'accuracy-concern'], true)
        ) {
            HttpInput::invalid('rating', 'enum', 'Input should be a valid feedback rating');
        }
        $concern = $b['accuracy_concern'] ?? false;
        if (!is_bool($concern)) {
            HttpInput::invalid('accuracy_concern', 'bool_type', 'Input should be a valid boolean');
        }
        return ['rating' => $b['rating'], 'accuracy_concern' => $concern || $b['rating'] === 'accuracy-concern'];
    }

    private function read(string $id): array
    {
        $row = $this->db->fetchAssociative(
            'SELECT answer_id,rating,accuracy_concern FROM answer_feedback WHERE answer_id=?',
            [Codec::dbId($id)],
        );
        if (!$row) {
            throw new ApiError(404, 'Feedback not found');
        }
        return [
            'answer_id' => Codec::uuid($row['answer_id']),
            'rating' => $row['rating'],
            'accuracy_concern' => (bool) $row['accuracy_concern'],
        ];
    }
}
