begin;

alter table venue_facts add column if not exists source_url text;

insert into venue_facts (topic, answer, source_url)
values
  ('general',
   'Horsehead Lake Lodge & Event Center is at 213 County Road 3190 in Clarksville, Arkansas. Tell us the date, type of event and approximate guest count so we can point you to the right space.',
   'https://horseheadlakelodge.com/contact-us/'),
  ('pricing',
   'The published full weekend wedding package starts at $9,900, and the longer weekday package starts at $6,900. The site also lists Friday or Sunday packages from $2,900, shorter weekday packages from $1,900, and Saturday packages from $6,900. The Enclave lists event rentals from $800 and a ceremony-space package with the bridal suite from $1,900. Specific dates and packages have their own rates.',
   'https://horseheadlakelodge.com/wedding/'),
  ('capacity',
   'The website lists room for up to 200 guests in the Ceremony Hall and up to 50 at The Enclave. The full weekend and longer weekday packages list accommodations for 26. Let us know how many people you expect and whether you need overnight space.',
   'https://horseheadlakelodge.com/wedding/'),
  ('lodging',
   'Individual cabin availability and nightly rates are on the Airbnb listings linked at https://horseheadlakelodge.com/cabins. The published wedding packages list Waterfall and Glamping cabins as optional weekend add-ons at $400 each. Tell us which stay or event package you are looking at so we can help with the details.',
   'https://horseheadlakelodge.com/booking/')
on conflict (topic) where enabled do nothing;

-- Observed defaults in Horsehead’s VenueX account. Staff can change these in Operations.
insert into venue_tour_hours (weekday,start_time,end_time,duration_minutes)
select hours.weekday,hours.starts::time,hours.ends::time,60
from (values (0,'10:00','12:00'), (1,'10:00','12:00'), (4,'10:00','12:00')) as hours(weekday,starts,ends)
where not exists (select 1 from venue_tour_hours)
on conflict do nothing;

commit;
