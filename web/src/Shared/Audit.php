<?php

declare(strict_types=1);

namespace App\Shared;

use Doctrine\DBAL\Connection;

final readonly class Audit
{
    public function __construct(private Connection $db, private Write $write, private Clock $clock)
    {
    }

    public function append(Actor $actor, string $action, ?string $targetId): void
    {
        $this->write->requireActive();
        $previous = $this->db->fetchAssociative(
            'SELECT hash, timestamp FROM audit_log_entries ORDER BY timestamp DESC, id DESC LIMIT 1'
        );
        $time = $this->clock->now();
        if ($previous !== false) {
            $last = new \DateTimeImmutable($previous['timestamp'], new \DateTimeZone('UTC'));
            if ($time <= $last) {
                $time = $last->modify('+1 microsecond');
            }
        }
        $predecessor = $previous === false ? null : $previous['hash'];
        $iso = $time->format($time->format('u') === '000000' ? 'Y-m-d\TH:i:sP' : 'Y-m-d\TH:i:s.uP');
        $digest = hash('sha256', json_encode([
            'action' => $action,
            'actor_id' => $actor->id,
            'prev_hash' => $predecessor,
            'target_id' => $targetId,
            'timestamp' => $iso,
        ], JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
        $this->db->insert('audit_log_entries', [
            'id' => Codec::dbId(Codec::newId()), 'actor_id' => Codec::dbId($actor->id),
            'action' => $action, 'target_id' => $targetId === null ? null : Codec::dbId($targetId),
            'timestamp' => Codec::dbTime($time), 'prev_hash' => $predecessor, 'hash' => $digest,
        ]);
    }
}
