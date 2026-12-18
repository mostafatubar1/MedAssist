<?php

declare(strict_types=1);

namespace App\System;

use Doctrine\DBAL\Connection;
use Doctrine\Migrations\Configuration\Connection\ExistingConnection;
use Doctrine\Migrations\Configuration\Migration\ConfigurationArray;
use Doctrine\Migrations\DependencyFactory;
use Doctrine\Migrations\Version\ExecutionResult;
use Doctrine\Migrations\MigratorConfiguration;
use Doctrine\Migrations\Version\Version;
use DoctrineMigrations\Version20261218000100;
use DoctrineMigrations\Version20261218000200;

final class Schema
{
    public const BASELINE = Version20261218000100::class;
    private const LEDGER = 'doctrine_migration_versions';
    private const LEGACY_LEDGER = 'alembic_version';
    private const LEGACY_HEAD = '0006_feedback_triage';

    public function ready(Connection $db): bool
    {
        if (!$this->hasLedger($db, self::LEDGER)) {
            return false;
        }
        $current = $db->fetchFirstColumn('SELECT version FROM '.self::LEDGER.' ORDER BY version');
        $expected = array_map(static fn ($migration) => (string) $migration->getVersion(),
            $this->factory($db)->getMigrationRepository()->getMigrations()->getItems());
        sort($expected);
        return $current === $expected;
    }

    public function adopted(Connection $db): bool
    {
        return $this->hasLedger($db, self::LEDGER)
            && $db->fetchOne('SELECT 1 FROM '.self::LEDGER.' WHERE version = ?', [self::BASELINE]) !== false;
    }

    public function migrate(Connection $db): void
    {
        $factory = $this->factory($db);
        $factory->getMetadataStorage()->ensureInitialized();
        $latest = $factory->getVersionAliasResolver()->resolveVersionAlias('latest');
        $plan = $factory->getMigrationPlanCalculator()->getPlanUntilVersion($latest);
        if (count($plan->getItems()) > 0) {
            $factory->getMigrator()->migrate($plan, (new MigratorConfiguration())->setAllOrNothing(true));
        }
    }

    public function adopt(Connection $db): void
    {
        $db->beginTransaction();
        try {
            if (!$this->hasLedger($db, self::LEGACY_LEDGER)
                || $db->fetchFirstColumn('SELECT version_num FROM alembic_version') !== [self::LEGACY_HEAD]) {
                throw new \RuntimeException('Selected file must have the verified Alembic 0006 revision.');
            }
            $this->verifyBaseline($db);
            if ($this->hasLedger($db, self::LEDGER)) {
                $versions = $db->fetchFirstColumn('SELECT version FROM '.self::LEDGER.' ORDER BY version');
                if ($versions !== [self::BASELINE] && !$this->ready($db)) {
                    throw new \RuntimeException('The Doctrine migration ledger is inconsistent.');
                }
            } else {
                $storage = $this->factory($db)->getMetadataStorage();
                $storage->ensureInitialized();
                $stored = new ExecutionResult(new Version(self::BASELINE));
                $stored->setExecutedAt(new \DateTimeImmutable('now', new \DateTimeZone('UTC')));
                $storage->complete($stored);
            }
            $db->commit();
        } catch (\Throwable $error) {
            $db->rollBack();
            throw $error;
        }
    }

    public function verifyBaseline(Connection $db): void
    {
        $baseline = json_decode(file_get_contents(dirname(__DIR__, 2).'/migrations/baseline.json'), true, flags: JSON_THROW_ON_ERROR);
        $rows = $db->fetchAllNumeric(
            "SELECT type, name, sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
             AND tbl_name NOT IN ('alembic_version', 'doctrine_migration_versions', 'consultation_export_charts') ORDER BY type DESC, name"
        );
        if (array_map($this->signature(...), $rows) !== array_map($this->signature(...), $baseline['schema'])) {
            throw new \RuntimeException('Application schema differs from the frozen SQLite baseline.');
        }
        $extension = $db->fetchOne("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'consultation_export_charts'");
        $extended = $this->hasLedger($db, self::LEDGER) && $db->fetchOne(
            'SELECT 1 FROM '.self::LEDGER.' WHERE version = ?', [Version20261218000200::class]
        ) !== false;
        if ($extension !== ($extended ? Version20261218000200::SQL : false)) {
            throw new \RuntimeException('The consultation export schema differs from its migration state.');
        }
        $menu = $db->fetchAllAssociative('SELECT * FROM menu_items ORDER BY id');
        if ($menu !== $baseline['menu_items'] || $db->fetchFirstColumn('SELECT id FROM system_settings') !== [1]) {
            throw new \RuntimeException('The selected database has divergent menu or settings seeds.');
        }
        if ($db->fetchFirstColumn('PRAGMA integrity_check') !== ['ok'] || $db->fetchAllAssociative('PRAGMA foreign_key_check') !== []) {
            throw new \RuntimeException('The selected database failed SQLite integrity checks.');
        }
    }

    private function signature(array $entry): array
    {
        [$type, $name, $ddl] = $entry;
        $sql = preg_replace('/\s+/', ' ', trim($ddl));
        if ($type !== 'table') {
            return [$type, $name, $sql];
        }
        // Alembic batch rebuilds may emit the same table constraints in a different order.
        $parts = preg_split('/, (?=(?:CONSTRAINT|UNIQUE|FOREIGN KEY|CHECK|PRIMARY KEY)\s*\b)/', substr($sql, 0, -1));
        $columns = array_shift($parts);
        $parts = array_map(trim(...), $parts);
        sort($parts);
        return [$type, $name, $columns, $parts];
    }

    private function hasLedger(Connection $db, string $ledger): bool
    {
        return $db->fetchOne("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?", [$ledger]) !== false;
    }

    private function factory(Connection $db): DependencyFactory
    {
        return DependencyFactory::fromConnection(
            new ConfigurationArray(['migrations_paths' => ['DoctrineMigrations' => dirname(__DIR__, 2).'/migrations']]),
            new ExistingConnection($db)
        );
    }
}
