<?php

declare(strict_types=1);

namespace App\Shared;

use Doctrine\DBAL\Connection;

final readonly class Settings
{
    public function __construct(private Connection $database)
    {
    }

    public function read(): array
    {
        $row = $this->database->fetchAssociative('SELECT registration_open, forum_posting FROM system_settings WHERE id = 1');
        return [
            'registration_open' => $row === false || (bool) $row['registration_open'],
            'forum_posting' => $row === false || (bool) $row['forum_posting'],
        ];
    }

    public function postingEnabled(): bool
    {
        return $this->read()['forum_posting'];
    }
}
