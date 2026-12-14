// The previous deposit receipt path uses a separate legacy inventory ledger.
// Keep it closed on the combined branch until it is replaced by canonical
// provider reconciliation and a single atomic booking ledger.
export async function POST() {
  return new Response(null,{status:503});
}
