<?php

declare(strict_types=1);

namespace App\Shared;

use Doctrine\DBAL\Connection;

final class Write
{
    private bool $active = false;

    public function __construct(private readonly Connection $database)
    {
    }

    public function run(callable $work): mixed
    {
        if ($this->active || $this->database->isTransactionActive()) {
            throw new \LogicException('Nested write transactions are unsupported.');
        }
        $this->database->executeStatement('BEGIN IMMEDIATE');
        $this->active = true;
        try {
            $result = $work($this->database);
            $this->database->executeStatement('COMMIT');
            return $result;
        } catch (\Throwable $error) {
            $this->database->executeStatement('ROLLBACK');
            throw $error;
        } finally {
            $this->active = false;
        }
    }

    public function requireActive(): void
    {
        if (!$this->active) {
            throw new \LogicException('An active write transaction is required.');
        }
    }
}
