<?php

declare(strict_types=1);

namespace App\Identity;

use App\Shared\Clock;
use App\Shared\Codec;
use App\Shared\Write;
use Doctrine\DBAL\Connection;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputArgument;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\Console\Question\Question;
use Symfony\Component\Console\Style\SymfonyStyle;

#[AsCommand(name: 'medassist:admin:create', description: 'Provision the initial verified administrator')]
final class ProvisionAdminCommand extends Command
{
    public function __construct(
        private readonly Connection $db,
        private readonly Write $write,
        private readonly Clock $clock,
    ) {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this->addArgument('email', InputArgument::REQUIRED, 'Administrator email address');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $io = new SymfonyStyle($input, $output);
        $email = strtolower(trim((string) $input->getArgument('email')));
        if (filter_var($email, FILTER_VALIDATE_EMAIL) === false || strlen($email) > 320) {
            $io->error('A valid email address is required.');
            return Command::INVALID;
        }
        $q = new Question('Password (at least 8 characters): ');
        $q->setHidden(true);
        $q->setHiddenFallback(false);
        $password = $io->askQuestion($q);
        if (!is_string($password) || mb_strlen($password, 'UTF-8') < 8 || mb_strlen($password, 'UTF-8') > 1024) {
            $io->error('Password must contain 8 to 1024 characters.');
            return Command::INVALID;
        }
        try {
            $this->write->run(function (Connection $db) use ($email, $password): void {
                if ((int) $db->fetchOne("SELECT COUNT(*) FROM users WHERE role='admin'") !== 0) {
                    throw new \RuntimeException('An administrator already exists.');
                }
                if ($db->fetchOne('SELECT 1 FROM users WHERE email=?', [$email])) {
                    throw new \RuntimeException('That email is already registered.');
                }
                $id = Codec::newId();
                $db->insert('users', [
                    'id' => Codec::dbId($id),
                    'email' => $email,
                    'role' => 'admin',
                    'created_at' => Codec::dbTime($this->clock->now()),
                    'email_verified' => 1,
                    'is_active' => 1,
                    'auth_version' => 0,
                ]);
                $db->insert('user_credentials', [
                    'user_id' => Codec::dbId($id),
                    'password_hash' => Passwords::hash($password),
                ]);
            });
        } catch (\Throwable $e) {
            $io->error($e->getMessage());
            return Command::FAILURE;
        }
        $io->success('Initial administrator provisioned.');
        return Command::SUCCESS;
    }
}
