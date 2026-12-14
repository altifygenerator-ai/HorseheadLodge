import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
export const metadata:Metadata={title:'Property management system privacy notice',robots:{index:false,follow:false}};
export const dynamic='force-dynamic';
export default function Privacy(){
 if(process.env.HORSEHEAD_LEGAL_PAGES_APPROVED!=='true')notFound();
 return <article className="content-width venue-tool"><h1>Property management system privacy notice</h1>
 <p>Horsehead Lake Lodge uses this private management application to administer lodging, weddings, events and related business operations.</p>
 <h2>Information used</h2><p>The system is designed to handle authorized staff accounts, customer and inquiry contact details, reservation dates and preferences, communications, invoice and payment references, balances, and operational records. Connected services may supply these records when authorized by the account owner.</p>
 <h2>Purposes</h2><p>Information is used to manage inquiries, tours, reservations, customer support, accounting reconciliation, operational reporting and security. Integration diagnostic results are used to check system reliability. Access is limited according to business responsibilities.</p>
 <h2>Connected services</h2><p>The lodge may authorize QuickBooks Online for accounting, Stripe for payment processing, Microsoft Outlook for communications and calendar administration, and supported hosting, database, or communication providers. These providers process information for their respective services. Connecting an account does not authorize unrelated access or unrestricted sharing. Payment card numbers are not intended to be collected or stored by the management application.</p>
 <h2>Account access and retention</h2><p>The lodge manages staff permissions, service connections and record retention in accordance with its operational, contractual and applicable legal obligations. Authorized personnel can request that a connection be disabled. Disconnection does not necessarily erase records that must be retained for legitimate business or legal purposes.</p>
 <h2>Privacy requests and contact</h2><p>For questions, access or correction requests, or concerns about this application, contact <a href="mailto:contact@horseheadlakelodge.com">contact@horseheadlakelodge.com</a>. The lodge may need to verify identity and authority before acting on a request.</p></article>;
}
