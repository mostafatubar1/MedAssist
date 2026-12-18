<?php

declare(strict_types=1);

namespace App\Identity;

use App\Shared\Codec;
use App\Shared\Write;
use Doctrine\DBAL\Connection;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputArgument;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\Console\Style\SymfonyStyle;

#[AsCommand(name: 'medassist:doctor:assign', description: 'Assign a doctor account to a patient profile')]
final class AssignDoctorCommand extends Command
{
    public function __construct(private readonly Connection $db, private readonly Write $write)
    {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this->addArgument('patient_id', InputArgument::REQUIRED, 'Patient profile UUID');
        $this->addArgument('doctor_user_id', InputArgument::REQUIRED, 'Doctor user UUID');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $io = new SymfonyStyle($input, $output);
        $patient = $input->getArgument('patient_id');
        $doctor = $input->getArgument('doctor_user_id');
        if (!is_string($patient) || !Codec::validId($patient) || !is_string($doctor) || !Codec::validId($doctor)) {
            $io->error('Both identifiers must be valid UUIDs.');
            return Command::INVALID;
        }
        try {
            $this->write->run(function (Connection $db) use ($patient, $doctor): void {
                $patientId = Codec::dbId($patient);
                $doctorId = Codec::dbId($doctor);
                if (!$db->fetchOne('SELECT 1 FROM patients WHERE id=?', [$patientId])) {
                    throw new \RuntimeException('Patient profile was not found.');
                }
                if (!$db->fetchOne("SELECT 1 FROM users WHERE id=? AND role='doctor'", [$doctorId])) {
                    throw new \RuntimeException('The selected account is not a doctor.');
                }
                $db->update('patients', ['doctor_id' => $doctorId], ['id' => $patientId]);
            });
        } catch (\Throwable $e) {
            $io->error($e->getMessage());
            return Command::FAILURE;
        }
        $io->success('Doctor assignment saved.');
        return Command::SUCCESS;
    }
}
