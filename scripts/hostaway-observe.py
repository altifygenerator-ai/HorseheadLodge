"""Normalize a filtered Hostaway export for private, read-only comparison.
Pass reservations CSV, listing CSV and observation date. stdout contains private identifiers.
"""
import csv, sys, hashlib, json, datetime, decimal
def read(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))
def value(raw):
    if not raw.strip():
        return None
    d=decimal.Decimal(raw)
    if not d.is_finite() or d.quantize(decimal.Decimal("0.01")) != d:
        raise ValueError("Invalid amount")
    return str(d)
def normalize(path,listings,observed):
    rows=read(path)
    mapping={r["Name"]:r["Listing Map Id"] for r in read(listings)}
    with open(path,"rb") as f:
        digest=hashlib.sha256(f.read()).hexdigest()
    seen=set()
    groups={}
    result=[]
    for r in rows:
        key=r["Hostaway reservation ID"]
        if not key or key in seen:
            raise ValueError("Duplicate or missing ID")
        seen.add(key)
        arrival=datetime.date.fromisoformat(r["Check-in date"])
        departure=datetime.date.fromisoformat(r["Check-out date"])
        active=r["Status"] in ("new","modified")
        if active and departure<=arrival:
            raise ValueError("Review invalid stay dates")
        group=None
        if active and r["Guest name"].strip():
            # Only a review hint within this file, never an identity or contract.
            group=groups.setdefault((r["Guest name"].strip().casefold(),arrival,departure),key)
        parts=r["Balance"].split(" of ")
        result.append(dict(snapshot=digest,observed_on=datetime.date.fromisoformat(observed).isoformat(),
            reservation_id=key,listing_id=mapping[r["Listing"]],channel=r["Channel"],
            channel_reference=r["Channel reservation ID"],arrival=str(arrival),departure=str(departure),
            source_status=r["Status"],currency=r["Currency"],payment_status=r["Payment status"],
            paid=value(r["Total paid"]),remaining=value(r["Remaining balance"]),
            gross=value(parts[1]) if len(parts)==2 else None,
            synced={"1":True,"0":False}.get(r["Synced"]),group_ref=group))
    return result
if __name__=="__main__":
    print(json.dumps(normalize(*sys.argv[1:])))
