import assert from 'node:assert/strict';
import {subjects,renderLodgeMail} from '../src/lib/venue/lodge-mail.ts';
for(const key of Object.keys(subjects)){
 const mail=renderLodgeMail(key,'Hi <script> & friends\nSecond line');
 assert.ok(!mail.html.includes('<script>')&&mail.html.includes('&lt;script&gt;')&&mail.html.includes('<br>Second'));
 assert.ok(mail.text.includes('Horsehead')&&mail.subject.includes('Horsehead'));
 assert.throws(()=>renderLodgeMail(key,'{{missing}}'));
 assert.throws(()=>renderLodgeMail(key,' '));
}
assert.throws(()=>renderLodgeMail('unknown','text'));
console.log(Object.keys(subjects).length+' template variants checked');