<?php

declare(strict_types=1);

namespace App\Tests\Identity;

use App\Tests\ApiCase;

final class IdentityTest extends ApiCase
{
    public function testSignupVerificationLoginAndMe(): void
    {
        $response=$this->requestJson('POST','/api/auth/signup',['email'=>'new-patient@example.com','password'=>'synthetic-password','role'=>'patient']);
        self::assertSame(202,$response->getStatusCode());
        $mail=glob($this->directory.'/mailbox/*.eml'); self::assertCount(1,$mail);
        preg_match('/verify-email\?token=([^\s]+)/',file_get_contents($mail[0]),$match); self::assertNotEmpty($match[1]??null);
        $response=$this->requestJson('POST','/api/auth/verify-email',['token'=>rawurldecode($match[1])]); self::assertSame(200,$response->getStatusCode());
        $response=$this->requestJson('POST','/api/auth/login',['email'=>'new-patient@example.com','password'=>'synthetic-password']); self::assertSame(200,$response->getStatusCode());
        $body=$this->json($response); self::assertSame('patient',$body['user']['role']); self::assertNotEmpty($body['user']['patient_id']);
        $this->as('patient');
        $response=$this->requestJson('GET','/api/auth/me'); self::assertSame(200,$response->getStatusCode());
        self::assertSame($this->fixtures['actors']['patient']['id'],$this->json($response)['id']);
    }

    public function testResetRevokesExistingSessionAndWrongPurposeIsRejected(): void
    {
        $this->as('patient'); $old=$this->requestJson('GET','/api/auth/me'); self::assertSame(200,$old->getStatusCode());
        $this->as('anonymous'); $this->requestJson('POST','/api/auth/password-reset/request',['email'=>'patient@example.com']);
        $mail=glob($this->directory.'/mailbox/*.eml'); self::assertCount(1,$mail);
        preg_match('/forgot-password\?token=([^\s]+)/',file_get_contents($mail[0]),$match); self::assertNotEmpty($match[1]??null);
        $response=$this->requestJson('POST','/api/auth/password-reset/confirm',['token'=>rawurldecode($match[1]),'new_password'=>'updated-synthetic-password']);
        self::assertSame(200,$response->getStatusCode());
        $this->as('patient'); self::assertSame(401,$this->requestJson('GET','/api/auth/me')->getStatusCode());
        $this->as('anonymous');
        $login=$this->requestJson('POST','/api/auth/login',['email'=>'patient@example.com','password'=>'updated-synthetic-password']);
        self::assertSame(200,$login->getStatusCode(),$login->getContent());
    }

    public function testInvitationIsAdminOnlyAndBoundToAddressAndRole(): void
    {
        $this->as('patient');
        self::assertSame(403,$this->requestJson('POST','/api/auth/invitations',['email'=>'invited@example.com','role'=>'doctor'])->getStatusCode());
        $this->as('admin');
        self::assertSame(202,$this->requestJson('POST','/api/auth/invitations',['email'=>'invited@example.com','role'=>'doctor'])->getStatusCode());
        $mail=glob($this->directory.'/mailbox/*.eml'); self::assertCount(1,$mail);
        preg_match('/signup\?invite=([^\s]+)/',file_get_contents($mail[0]),$match); self::assertNotEmpty($match[1]??null);
        $this->as('anonymous');
        $bad=$this->requestJson('POST','/api/auth/signup',['email'=>'other@example.com','password'=>'synthetic-password','role'=>'doctor','invite_token'=>rawurldecode($match[1])]);
        self::assertSame(400,$bad->getStatusCode());
        $accepted=$this->requestJson('POST','/api/auth/signup',['email'=>'invited@example.com','password'=>'synthetic-password','role'=>'patient','invite_token'=>rawurldecode($match[1])]);
        self::assertSame(201,$accepted->getStatusCode()); self::assertSame('doctor',$this->json($accepted)['user']['role']);
    }

    public function testLoginClassificationAndRecoveryDeliveryFailureStayGeneric():void
    {
        $patient=\App\Shared\Codec::dbId($this->fixtures['actors']['patient']['id']);
        $this->db->executeStatement('UPDATE users SET email_verified=0 WHERE id=?',[$patient]);
        $this->as('anonymous'); $pending=$this->requestJson('POST','/api/auth/login',['email'=>'patient@example.com','password'=>$this->fixtures['password']]);
        self::assertSame(403,$pending->getStatusCode()); self::assertSame('Verify your email before signing in.',$this->json($pending)['detail']);
        $this->db->executeStatement('UPDATE users SET email_verified=1,is_active=0 WHERE id=?',[$patient]);
        $disabled=$this->requestJson('POST','/api/auth/login',['email'=>'patient@example.com','password'=>$this->fixtures['password']]);
        self::assertSame(403,$disabled->getStatusCode()); self::assertSame('This account is unavailable.',$this->json($disabled)['detail']);
        $this->db->executeStatement('UPDATE users SET is_active=1 WHERE id=?',[$patient]);
        $blocked=$this->directory.'/not-a-directory'; file_put_contents($blocked,'x'); $old=getenv('AUTH_MAILBOX_DIR'); putenv('AUTH_MAILBOX_DIR='.$blocked);
        try { $response=$this->requestJson('POST','/api/auth/password-reset/request',['email'=>'patient@example.com']); }
        finally { putenv($old===false?'AUTH_MAILBOX_DIR':'AUTH_MAILBOX_DIR='.$old); }
        self::assertSame(202,$response->getStatusCode()); self::assertSame('If the account is eligible, an email will be sent shortly.',$this->json($response)['message']);
        self::assertSame(0,(int)$this->db->fetchOne("SELECT COUNT(*) FROM auth_tokens WHERE purpose='reset_password' AND consumed_at IS NULL"));
    }

}
