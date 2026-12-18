<?php

declare(strict_types=1);

namespace App;

use Symfony\Bundle\FrameworkBundle\Kernel\MicroKernelTrait;
use Symfony\Component\HttpKernel\Kernel as BaseKernel;

final class Kernel extends BaseKernel
{
    use MicroKernelTrait;

    public function getCacheDir(): string
    {
        $cache = $_SERVER['MEDASSIST_CACHE_DIR'] ?? getenv('MEDASSIST_CACHE_DIR');
        return $cache ? $cache.'/'.$this->environment : parent::getCacheDir();
    }
}
