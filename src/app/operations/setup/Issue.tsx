'use client';
import {useActionState} from 'react';
import {issue} from './actions';
export default function Issue({email}:{email:string}){
 const [code,action,busy]=useActionState(issue,'');
 return <form action={action}><input type="hidden" name="email" value={email}/><button disabled={busy}>Create one-time setup code</button>
 {code&&<p>Share privately with {email} only. Valid for 24 hours. <code style={{overflowWrap:'anywhere'}}>{code}</code></p>}</form>
}