import type {ReactNode} from 'react';
export default function StaffLayout({children}:{children:ReactNode}){
 return <div data-lodge-staff=""><style>{`body:has([data-lodge-staff]) .site-header,body:has([data-lodge-staff]) .site-footer{display:none}body:has([data-lodge-staff]) #main-content{padding-top:0;min-height:90vh}`}</style>{children}</div>
}
