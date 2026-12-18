<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;
use Doctrine\Migrations\Exception\IrreversibleMigration;

final class Version20261218000100 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'MedAssist SQLite baseline from Alembic 0006_feedback_triage';
    }

    public function up(Schema $schema): void
    {
        $baseline = json_decode(file_get_contents(__DIR__.'/baseline.json'), true, flags: JSON_THROW_ON_ERROR);
        foreach ($baseline['schema'] as [, , $sql]) {
            $this->addSql($sql);
        }
        $menus = $baseline['menu_items'];
        usort($menus, fn (array $left, array $right) => ($left['parent_id'] !== null) <=> ($right['parent_id'] !== null));
        foreach ($menus as $row) {
            $this->addSql('INSERT INTO menu_items (id, parent_id, role, path, label, icon, position) VALUES (?, ?, ?, ?, ?, ?, ?)',
                array_values($row));
        }
        foreach ($baseline['system_settings'] as $row) {
            $this->addSql('INSERT INTO system_settings (id, registration_open, forum_posting) VALUES (?, ?, ?)',
                array_values($row));
        }
    }

    public function down(Schema $schema): void
    {
        throw new IrreversibleMigration('Restore a verified backup using the release rollback procedure.');
    }
}
