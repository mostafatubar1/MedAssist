<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;
use Doctrine\Migrations\Exception\IrreversibleMigration;

final class Version20261218000200 extends AbstractMigration
{
    public const SQL = 'CREATE TABLE consultation_export_charts (note_id CHAR(32) NOT NULL PRIMARY KEY REFERENCES consultation_notes(id) ON DELETE CASCADE, chart_id VARCHAR(64) NOT NULL)';

    public function getDescription(): string
    {
        return 'Bind a locked consultation export to its original confirmed chart';
    }

    public function up(Schema $schema): void
    {
        $this->addSql(self::SQL);
    }

    public function down(Schema $schema): void
    {
        throw new IrreversibleMigration('Preserve existing export bindings during rollback.');
    }
}
