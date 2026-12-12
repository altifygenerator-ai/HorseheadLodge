'use client';
import {useState} from 'react';
import styles from './preview.module.css';

type Role='Owner'|'Technical administrator'|'Staff';
type Section={name:string;description:string;columns:string[];roles:Role[]};
const all:Role[]=['Owner','Technical administrator','Staff'];
const business:Role[]=['Owner','Staff'];
const owner:Role[]=['Owner'];
const tech:Role[]=['Owner','Technical administrator'];
const sections:Section[]=[
  {name:'Today',description:'Start with upcoming arrivals, departures, tours, assigned work and unresolved exceptions.',columns:['Arrivals / departures','Tours & appointments','Open tasks','Needs attention'],roles:all},
  {name:'Calendar',description:'See weddings, cabins, temporary holds, maintenance and external availability in one place.',columns:['Resource','Date range','Status','Source'],roles:business},
  {name:'Reservations',description:'Open the original reservation, customer, resource allocations and verified payment details.',columns:['Reservation','Stay dates','Source','Status'],roles:business},
  {name:'Weddings',description:'Track inquiries, proposals, contracts, invoice association, installment deadlines and resource holds.',columns:['Event','Date','Contract status','Next action'],roles:owner},
  {name:'Inbox & leads',description:'See source attribution, conversation history, assignments and approved human/AI follow-up.',columns:['Customer','Source','Last activity','Next action'],roles:owner},
  {name:'Tours',description:'Review shared tour availability, appointments, cancellations and staff coverage.',columns:['Appointment','Time','Assigned staff','Status'],roles:owner},
  {name:'Tasks',description:'Housekeeping, maintenance and assigned guest or event tasks.',columns:['Task','Resource','Due','Status'],roles:business},
  {name:'Finance',description:'Separate verified payment totals from balances that have not been reconciled.',columns:['Reservation / invoice','Total','Collected','Outstanding'],roles:owner},
  {name:'Reports',description:'Filter, reconcile and export confirmed bookings, occupancy, collections and lead conversion.',columns:['Report','Period','Verification','Export'],roles:owner},
  {name:'Website & knowledge',description:'Manage approved content, photography and the business facts used by the concierge.',columns:['Topic / page','Revision','Approval','Status'],roles:owner},
  {name:'Integrations',description:'Inspect provider connections, last successful sync, error queues and migration reconciliation.',columns:['Provider','Connection','Last sync','Action required'],roles:tech},
  {name:'Staff & audit',description:'Review individual access, approved capabilities and activity history.',columns:['User / event','Role','Time','Status'],roles:owner},
];
export function OperationsPreview(){
  const [role,setRole]=useState<Role>('Owner');
  const [active,setActive]=useState('Today');
  const available=sections.filter(s=>s.roles.includes(role));
  const section=available.find(s=>s.name===active)??available[0];
  return <div className={styles.workspace}>
    <aside className={styles.sidebar}>
      <div className={styles.brand}><strong>Horsehead</strong><span>LAKE LODGE · OPERATIONS</span></div>
      <nav aria-label="Workspace sections">{available.map(s=><button key={s.name} type="button" aria-current={section.name===s.name?'page':undefined} onClick={()=>setActive(s.name)}>{s.name}</button>)}</nav>
      <div className={styles.foot}>Preview only · no live access</div>
    </aside>
    <section className={styles.content} aria-label="Operations workspace preview">
      <header className={styles.top}><div><p className={styles.eyebrow}>Management workspace</p><h1>{section.name}</h1></div><label className={styles.role}>Preview role<select value={role} onChange={e=>{setRole(e.target.value as Role);setActive('Today')}}><option>Owner</option><option>Technical administrator</option><option>Staff</option></select></label></header>
      <p className={styles.notice}>Layout preview — no live records or account access. Role selection only changes the demonstration; it is not authentication.</p>
      <p className={styles.description}>{section.description}</p>
      {section.name==='Today'?<div className={styles.cards}>{section.columns.map(label=><article key={label}><h2>{label}</h2><strong>—</strong><p>Awaiting verified data</p></article>)}</div>:<div className={styles.tableWrap}><table><thead><tr>{section.columns.map(c=><th scope="col" key={c}>{c}</th>)}</tr></thead><tbody><tr><td colSpan={section.columns.length}>No records loaded. Data will appear after secure integration and reconciliation.</td></tr></tbody></table></div>}
      {section.name==='Today'&&<div className={styles.tableWrap}><h2>Integration readiness</h2><table><thead><tr><th scope="col">Connection</th><th scope="col">Status in preview</th></tr></thead><tbody>{['Database','Outlook','QuickBooks','Stripe','External booking channels'].map(p=><tr key={p}><td>{p}</td><td>Not connected to this preview</td></tr>)}</tbody></table></div>}
    </section>
  </div>
}
