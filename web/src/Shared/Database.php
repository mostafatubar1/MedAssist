<?php

declare(strict_types=1);

namespace App\Shared;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\DriverManager;

final class Database
{
    public function path(): string
    {
        $url = Config::get('DATABASE_URL', 'sqlite:///./medassist.db');
        if (!str_starts_with($url, 'sqlite:///')) {
            throw new \RuntimeException('Configure a file-based SQLite DATABASE_URL.');
        }
        $path = substr($url, strlen('sqlite:///'));
        if ($path === '' || $path === ':memory:' || str_contains($path, "\0") || str_contains($path, '?')) {
            throw new \RuntimeException('Configure a file-based SQLite DATABASE_URL.');
        }
        $path = str_starts_with($path, '/') ? $path : Config::root().'/'.$path;
        $directory = realpath(dirname($path));
        if ($directory === false) {
            throw new \RuntimeException('The SQLite parent directory does not exist.');
        }
        return realpath($path) ?: $directory.'/'.basename($path);
    }

    public function connect(): Connection
    {
        return $this->open(false);
    }

    public function open(bool $fresh): Connection
    {
        $path = $this->path();
        if (!$fresh && !is_file($path)) {
            throw new \RuntimeException('The selected SQLite file does not exist.');
        }
        if ($fresh && file_exists($path)) {
            throw new \RuntimeException('Fresh mode requires an unused SQLite file path.');
        }
        if ($fresh) {
            $previous = umask(0077);
            try {
                $handle = @fopen($path, 'x');
                if ($handle === false) {
                    throw new \RuntimeException('Cannot create the selected SQLite file.');
                }
                fclose($handle);
            } finally {
                umask($previous);
            }
        }
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'path' => $path]);
        $selected = $db->fetchAssociative("SELECT file FROM pragma_database_list WHERE name = 'main'");
        if ($selected === false || realpath($selected['file']) !== realpath($path)) {
            throw new \RuntimeException('The SQLite connection selected an unexpected file.');
        }
        $db->executeStatement('PRAGMA foreign_keys = ON');
        $db->executeStatement('PRAGMA busy_timeout = 5000');
        return $db;
    }
}
