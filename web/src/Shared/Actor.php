<?php

declare(strict_types=1);

namespace App\Shared;

use Symfony\Component\Security\Core\User\UserInterface;

final readonly class Actor implements UserInterface
{
    public function __construct(
        public string $id,
        public string $role,
        public ?string $patientId,
    ) {
    }

    public function getUserIdentifier(): string
    {
        return $this->id;
    }

    public function getRoles(): array
    {
        return ['ROLE_'.strtoupper($this->role)];
    }

    public function eraseCredentials(): void
    {
    }
}
