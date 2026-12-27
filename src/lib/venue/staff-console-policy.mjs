/** These checks use the server-authenticated PMS identity, never form input or a client role. */
export function canSuggestConciergeReply(staff){
 return Boolean(staff&&staff.email!=='bootstrap'&&['owner','manager'].includes(staff.role));
}

/** The team desk's wedding records are restricted to named management accounts. */
export function weddingInquiriesHref(role){
 return role==='staff'?'/operations?tab=events#couples':'/operations/team#weddings';
}
