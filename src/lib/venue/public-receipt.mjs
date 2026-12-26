// A browser-controlled success query parameter is not proof of a persisted request.
// Never reveal guest details; return only the opaque receipt string after a positive lookup.
/** @param {unknown} flag @param {unknown} receipt @param {(id:string)=>Promise<boolean>} exists @returns {Promise<string|null>} */
export async function verifiedPublicReceipt(flag, receipt, exists) {
 if (flag !== '1' || typeof receipt !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(receipt)) return null;
 try { return await exists(receipt) === true ? receipt : null; }
 catch { return null; }
}
