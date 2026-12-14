import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
export const metadata:Metadata={title:'Property management system terms of use',robots:{index:false,follow:false}};
export const dynamic='force-dynamic';
export default function Terms(){
 if(process.env.HORSEHEAD_LEGAL_PAGES_APPROVED!=='true')notFound();
 return <article className="content-width venue-tool"><h1>Property management system terms of use</h1>
 <p>Horsehead Lake Lodge operates this private property and event management application for its authorized personnel. These terms concern use of the management application, not the separate terms of a guest's lodging or event agreement.</p>
 <h2>Authorized use</h2><p>Only personnel approved by the lodge may access the management system. Use individual accounts, keep credentials confidential and use customer and accounting information only for authorized business duties. Report suspected unauthorized access to the lodge.</p>
 <h2>Third-party connections</h2><p>Authorized account owners may connect supported services, including QuickBooks Online and Stripe. These services have their own terms and policies. Users must not connect accounts or disclose information without permission. The lodge may suspend a connection or access when necessary for security or operational integrity.</p>
 <h2>Reservations and accounting</h2><p>Inquiries, tentative holds, drafts and diagnostic results are not confirmations of an event or payment. Staff must verify contractual requirements, availability and financial records using the approved business procedures. Existing signed agreements and applicable law govern reservations.</p>
 <h2>Support and termination</h2><p>Contact <a href="mailto:contact@horseheadlakelodge.com">contact@horseheadlakelodge.com</a> for access, support, or disconnection requests. The lodge can revoke staff access when authorization ends.</p>
 <p>Questions about these terms may be directed to Horsehead Lake Lodge.</p></article>;
}
