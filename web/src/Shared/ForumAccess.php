<?php

declare(strict_types=1);

namespace App\Shared;

use Doctrine\DBAL\Connection;

final readonly class ForumAccess
{
    public function __construct(private Connection $db, private Settings $settings)
    {
    }

    public function canSeeHidden(Actor $actor): bool
    {
        return $actor->role === 'admin';
    }

    public function requirePosting(Actor $actor): void
    {
        if (!in_array($actor->role, ['patient', 'doctor'], true)) {
            throw new ApiError(403, 'Insufficient role');
        }
        if (!$this->settings->postingEnabled()) {
            throw new ApiError(403, 'Community posting is currently disabled.');
        }
    }

    public function topic(Actor $actor, string $id, bool $owned = false): array
    {
        $visibility = $this->canSeeHidden($actor) ? '' : ' AND t.hidden = 0';
        $row = $this->db->fetchAssociative('SELECT t.* FROM forum_topics t WHERE t.id = ?'.$visibility,
            [Codec::dbId($id)]);
        if ($row === false || ($owned && $row['author_id'] !== Codec::dbId($actor->id))) {
            throw new ApiError(404, 'Discussion not found.');
        }
        return $row;
    }

    public function reply(Actor $actor, string $id, bool $owned = false): array
    {
        $visibility = $this->canSeeHidden($actor) ? '' : ' AND t.hidden = 0 AND r.hidden = 0';
        $row = $this->db->fetchAssociative('SELECT r.* FROM forum_replies r JOIN forum_topics t ON t.id = r.topic_id
            WHERE r.id = ?'.$visibility, [Codec::dbId($id)]);
        if ($row === false || ($owned && $row['author_id'] !== Codec::dbId($actor->id))) {
            throw new ApiError(404, 'Reply not found.');
        }
        return $row;
    }
}
