<?php

declare(strict_types=1);

namespace App\Shared;

use Doctrine\DBAL\Connection;

final readonly class Pending
{
    public const REASON = 'This submission was interrupted or exceeded its processing window. Submit again if you want a new request.';

    public function __construct(private Connection $db, private Write $write, private Clock $clock)
    {
    }

    public function cutoff(): string
    {
        return Codec::dbTime($this->clock->now()->modify('-5 minutes'));
    }

    public function reconcile(): void
    {
        $cutoff = $this->cutoff();
        if ($this->db->fetchOne("SELECT 1 FROM questions WHERE status = 'pending' AND created_at <= ? LIMIT 1", [$cutoff]) !== false) {
            $this->write->run(static fn (Connection $db) => $db->executeStatement(
                "UPDATE questions SET status = 'failed', reason = ? WHERE status = 'pending' AND created_at <= ?",
                [self::REASON, $cutoff]
            ));
        }
    }
}
