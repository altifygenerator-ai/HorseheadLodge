import {productionDesk} from '@/lib/venue/access';
import {Suspense,type ReactNode} from 'react';
import {currentStaff} from '@/lib/venue/access';
import DeskNav from './DeskNav';
import './lodge.css';
export default async function StaffLayout({children}:{children:ReactNode}){
 const staff=await currentStaff();
 const preview=(productionDesk()||(process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='feature/horsehead-staging-integration'));
 return <div data-lodge-staff="">
 {staff&&<Suspense fallback={<p>Loading lodge menu…</p>}><DeskNav name={staff.name} owner={staff.role==='owner'&&staff.email!=='bootstrap'} manager={staff.role!=='staff'&&staff.email!=='bootstrap'} preview={preview&&staff.email!=='bootstrap'}/></Suspense>}
 <div className="work">{children}</div></div>
}
