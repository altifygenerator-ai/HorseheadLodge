import assert from 'node:assert/strict';
import {review} from '../src/lib/venue/shadow-review.ts';
import {identifyFolderMail} from '../src/lib/venue/intake.ts';
const mail={id:'fixture',receivedDateTime:'2026-12-17T20:00:00Z',subject:'Wedding',from:{emailAddress:{address:'notice@eventective.com'}},replyTo:[{emailAddress:{address:'guest@example.org'}}]};
const env={HORSEHEAD_EVENTECTIVE_SENDERS:'notice@eventective.com'};
assert.equal(identifyFolderMail(mail,'eventective',env).email,'guest@example.org');
assert.equal(identifyFolderMail(mail,'website',env).email,'');
assert.equal(identifyFolderMail(mail,'eventective',{}).email,'');
for(const [subject,body,n,auto,expected] of [
 ['Wedding','Hello',1,false,'Venue draft'],['Cabin','Hello',1,false,'Lodging draft'],
 ['Wedding','unsubscribe',1,false,'Suppress contact'],['Re: Wedding','hello',1,false,'Staff follow-up'],
 ['Wedding','deposit',1,false,'Staff follow-up'],['Tour','hello',2,false,'Check sender in Outlook'],
 ['Tour','hello',1,true,'Check sender in Outlook'],['Tour','',1,false,'Check sender in Outlook']
]){
 const r=review(subject,body,'guest@example.org',n,auto);
 assert.equal(r.decision,expected);
 assert.equal(Boolean(r.draft),expected.endsWith('draft'));
}
console.log('11 intake and review scenarios passed');

for(const [topic,address,result] of [
 ['escalate','a@example.org','Staff follow-up'],
 ['lodging','a@member.theknot.com','Staff follow-up'],
 ['availability','a@example.org','Verify details with staff'],
 ['pricing','a@example.org','Verify details with staff'],
 ['capacity','a@example.org','Capacity draft']
]) assert.equal(review('Wedding','Hi',address,1,false,[topic]).decision,result);
assert.equal(review('Wedding','Please opt-out','a@example.org',1,false).draft,null);
console.log('6 escalation, knowledge and relay cases passed');
