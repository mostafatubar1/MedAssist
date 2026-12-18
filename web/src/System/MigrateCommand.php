<?php

declare(strict_types=1);

namespace App\System;

use App\Shared\Database;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputArgument;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;

#[AsCommand(name: 'medassist:database', description: 'Create, adopt, or advance the selected SQLite database')]
final class MigrateCommand extends Command
{
    public function __construct(private readonly Database $database, private readonly Schema $schema)
    {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this->addArgument('mode', InputArgument::REQUIRED, 'fresh, adopt, or migrate');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $mode = $input->getArgument('mode');
        if (!in_array($mode, ['fresh', 'adopt', 'migrate'], true)) {
            $output->writeln('Select fresh, adopt, or migrate.');
            return self::INVALID;
        }
        try {
            $db = $this->database->open($mode === 'fresh');
            if ($mode === 'adopt') {
                $this->schema->adopt($db);
            } else {
                if ($mode === 'migrate' && !$this->schema->adopted($db)) {
                    throw new \RuntimeException('The selected database has no registered Doctrine baseline.');
                }
                $this->schema->migrate($db);
                if ($mode === 'fresh') {
                    $this->schema->verifyBaseline($db);
                }
            }
            $output->writeln('SQLite migration state is ready.');
            return self::SUCCESS;
        } catch (\RuntimeException $error) {
            $output->writeln($error->getMessage());
            return self::FAILURE;
        }
    }
}
