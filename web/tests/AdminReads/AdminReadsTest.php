<?php
declare(strict_types=1);
namespace App\Tests\AdminReads;
use App\Tests\ApiCase;

final class AdminReadsTest extends ApiCase
{
    public function testFourReadRoutesAreAdminOnlyAndReturnExpectedShapes(): void
    {
        $now=(new \DateTimeImmutable('now',new \DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');$this->db->update('questions',['created_at'=>$now]);
        $this->as('admin');
        $users=$this->requestJson('GET','/api/admin/users');self::assertSame(200,$users->getStatusCode());self::assertCount(6,$this->json($users));self::assertArrayHasKey('patient_id',$this->json($users)[0]);
        self::assertSame(['registration_open'=>true,'forum_posting'=>true],$this->json($this->requestJson('GET','/api/admin/settings')));
        $analyticsResponse=$this->requestJson('GET','/api/admin/analytics');$analytics=$this->json($analyticsResponse);self::assertSame(1,$analytics['questions']);self::assertSame(1,$analytics['answered']);
        $analyticsObject=json_decode($analyticsResponse->getContent());self::assertInstanceOf(\stdClass::class,$analyticsObject->concerns_by_category);self::assertInstanceOf(\stdClass::class,$analyticsObject->concerns_by_source);self::assertStringEndsWith('Z',$analytics['until']);
        $reviews=$this->json($this->requestJson('GET','/api/admin/reviews'));self::assertSame(['items'=>[],'has_more'=>false],$reviews);
        $this->as('patient');foreach(['/api/admin/users','/api/admin/settings','/api/admin/analytics','/api/admin/reviews'] as $path)self::assertSame(403,$this->requestJson('GET',$path)->getStatusCode());
    }
    public function testReviewPageProjectsFeedbackMetadataAndOffsetValidation(): void
    {
        $now=(new \DateTimeImmutable('now',new \DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');$this->db->update('questions',['created_at'=>$now]);$this->db->update('answers',['created_at'=>$now]);
        $this->db->update('answers',['sources'=>json_encode([
            ['chunk_id'=>'fixture-polygon','title'=>'Repeated','url'=>'https://example.com/1','snippet'=>'A polygon is a closed shape.'],
            ['chunk_id'=>'fixture-polygon-2','title'=>'Repeated','url'=>'https://example.com/2','snippet'=>'A different sentence.'],
            ['chunk_id'=>'fixture-numeric','title'=>'123','url'=>'https://example.com/3','snippet'=>'Numeric source title.'],
        ],JSON_THROW_ON_ERROR)]);
        $this->db->insert('answer_feedback',['answer_id'=>str_replace('-','',$this->fixtures['answerId']),'rating'=>'not-helpful','accuracy_concern'=>1,'review'=>null,'reviewed_at'=>null,'version'=>'50000000000040008000000000000001']);
        $this->as('admin');$page=$this->json($this->requestJson('GET','/api/admin/reviews?offset=0'));self::assertCount(1,$page['items']);$item=$page['items'][0];self::assertSame($this->fixtures['answerId'],$item['answer_id']);self::assertTrue($item['accuracy_concern']);self::assertSame(['Repeated','Repeated','123'],$item['sources']);self::assertSame(['fixture-polygon','fixture-polygon-2','fixture-numeric'],$item['passage_ids']);
        self::assertSame(422,$this->requestJson('GET','/api/admin/reviews?offset=-1')->getStatusCode());self::assertSame(422,$this->requestJson('GET','/api/admin/reviews?offset=no')->getStatusCode());
        $analyticsResponse=$this->requestJson('GET','/api/admin/analytics');$analytics=$this->json($analyticsResponse);self::assertSame(1,$analytics['accuracy_concerns']);self::assertSame(['Symptoms'=>1],$analytics['concerns_by_category']);
        $bySource=json_decode($analyticsResponse->getContent())->concerns_by_source;self::assertInstanceOf(\stdClass::class,$bySource);self::assertSame(1,$bySource->Repeated);self::assertSame(1,$bySource->{'123'});
    }
}
