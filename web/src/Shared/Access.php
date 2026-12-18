<?php

declare(strict_types=1);

namespace App\Shared;

use Symfony\Bundle\SecurityBundle\Security;

final readonly class Access
{
    public function __construct(private Security $security)
    {
    }

    public function requireRole(string ...$roles): Actor
    {
        $actor = $this->security->getUser();
        if (!$actor instanceof Actor) {
            throw new ApiError(401, 'Missing bearer token');
        }
        if ($roles !== [] && !in_array($actor->role, $roles, true)) {
            throw new ApiError(403, 'Insufficient role');
        }
        return $actor;
    }
}
