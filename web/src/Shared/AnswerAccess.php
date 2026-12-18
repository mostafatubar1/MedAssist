<?php

declare(strict_types=1);

namespace App\Shared;

use Doctrine\DBAL\Connection;

final readonly class AnswerAccess
{
    public function __construct(private Connection $db)
    {
    }

    public function requireOwned(Actor $actor, string $answerId): void
    {
        if ($this->db->fetchOne('SELECT a.id FROM answers a JOIN questions q ON q.id = a.question_id
            WHERE a.id = ? AND q.author_id = ?', [Codec::dbId($answerId), Codec::dbId($actor->id)]) === false) {
            throw new ApiError(404, 'Answer not found');
        }
    }
}
