<?php
declare(strict_types=1);
namespace App\Tests\Community;

use App\Tests\ApiCase;

final class CommunityTest extends ApiCase
{
    private function topic(): array { $this->as('patient'); return $this->json($this->requestJson('POST','/api/forum/topics',['category'=>'Evidence','title'=>'Synthetic topic','body'=>'A safe discussion.'])); }
    public function testMemberCrudReportResolutionAndTransactionalAudit(): void
    {
        $t=$this->topic();self::assertSame(201,$this->requestJson('POST','/api/forum/topics',['category'=>'Evidence','title'=>'Synthetic topic','body'=>'A safe discussion.'])->getStatusCode());
        $reply=$this->requestJson('POST','/api/forum/topics/'.$t['id'].'/replies',['body'=>'Helpful reply.']);self::assertSame(201,$reply->getStatusCode());$rid=$this->json($reply)['id'];
        self::assertSame(200,$this->requestJson('PATCH','/api/forum/replies/'.$rid,['body'=>'Edited reply.'])->getStatusCode());
        self::assertSame(201,$this->requestJson('POST','/api/forum/topics/'.$t['id'].'/reports',['reason'=>'Other','details'=>'Please review.'])->getStatusCode());
        $this->as('admin');$reports=$this->json($this->requestJson('GET','/api/forum/reports?status=open'));self::assertSame(1,$reports['total']);$reportId=$reports['items'][0]['id'];
        self::assertSame(200,$this->requestJson('PATCH','/api/forum/reports/'.$reportId,['status'=>'resolved'])->getStatusCode());
        $this->as('patient');self::assertSame(200,$this->requestJson('PATCH','/api/forum/topics/'.$t['id'],['title'=>'Updated title'])->getStatusCode());
        self::assertSame(204,$this->requestJson('DELETE','/api/forum/replies/'.$rid)->getStatusCode());
        $entries=$this->db->fetchFirstColumn('SELECT action FROM audit_log_entries ORDER BY timestamp');self::assertContains('forum.topic.create',$entries);self::assertContains('forum.report.resolved',$entries);
    }
    public function testHiddenTopicAndReplyAreUnavailableByDirectIdAndOwnerMutationIsScoped(): void
    {
        $t=$this->topic();$reply=$this->json($this->requestJson('POST','/api/forum/topics/'.$t['id'].'/replies',['body'=>'Reply']));$this->as('admin');
        self::assertSame(200,$this->requestJson('PATCH','/api/forum/topics/'.$t['id'].'/moderation',['hidden'=>true])->getStatusCode());
        $this->as('doctor');self::assertSame(404,$this->requestJson('GET','/api/forum/topics/'.$t['id'])->getStatusCode());
        self::assertSame(404,$this->requestJson('PATCH','/api/forum/topics/'.$t['id'],['title'=>'No'])->getStatusCode());
        $this->as('admin');$this->requestJson('PATCH','/api/forum/replies/'.$reply['id'].'/moderation',['hidden'=>true]);$this->as('doctor');self::assertSame(404,$this->requestJson('PATCH','/api/forum/replies/'.$reply['id'],['body'=>'No'])->getStatusCode());
        self::assertSame(404,$this->requestJson('POST','/api/forum/topics/'.$t['id'].'/reports',['reason'=>'Other'])->getStatusCode());
    }
    public function testPostingSwitchBlocksMemberWritesButAdminCanModerate(): void
    {
        $t=$this->topic();$this->db->update('system_settings',['forum_posting'=>0],['id'=>1]);$this->as('patient');
        self::assertSame(403,$this->requestJson('POST','/api/forum/topics',['category'=>'Evidence','title'=>'x','body'=>'y'])->getStatusCode());
        self::assertSame(403,$this->requestJson('POST','/api/forum/topics/'.$t['id'].'/replies',['body'=>'x'])->getStatusCode());
        $this->as('admin');self::assertSame(200,$this->requestJson('PATCH','/api/forum/topics/'.$t['id'].'/moderation',['hidden'=>true])->getStatusCode());
    }
    public function testStructuredReportValidationAndRoleDenial(): void
    {
        $t=$this->topic();$this->as('otherPatient');$bad=$this->requestJson('POST','/api/forum/topics/'.$t['id'].'/reports',['reason'=>'bad','extra'=>1]);self::assertSame(422,$bad->getStatusCode());self::assertIsArray($this->json($bad)['detail']);
        self::assertSame(403,$this->requestJson('GET','/api/forum/reports')->getStatusCode());
    }
}
