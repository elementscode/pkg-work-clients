import { ForbiddenError, test, assert, equal, throws, db } from "@elements/app";
import { configure } from "./configure";
import { CLIENT_LIFECYCLES, ClientLifecycle, ClientStatus } from "./models";
import { sample } from "./sample";

/* sample() writes the fixed names of its own list, which no other test
   file uses: see the note at the top of schema.test.ts. */
const ADA = "66666666-6666-4666-8666-666666666666";

const BEN = "77777777-7777-4777-8777-777777777777";

/** One client of the sample as a line, with its contacts. */
interface Line {
  line: string;
}

/* Every row the two tables hold, as lines in a fixed order. */
function rows(): string[] {
  const clients = db.query<Line>`
    select
      name || ' | ' || lifecycle::text || ' | ' || status::text || ' | ' || coalesce(ownerUserId::text, '') || ' | ' ||
      coalesce(city, '') || ' | ' || defaultRateCents::text || ' | ' || coalesce(note, '') || ' | ' ||
      createdAt::text as line
    from workClients.clients
    order by name
  `.all();

  const contacts = db.query<Line>`
    select
      c.name || ' > ' || p.name || ' | ' || coalesce(p.title, '') || ' | ' || coalesce(p.email, '') || ' | ' ||
      coalesce(p.phone, '') || ' | ' || p.isPrimary::text || ' | ' || p.createdAt::text as line
    from workClients.contacts p
    join workClients.clients c on c.id = p.clientId
    order by
      c.name,
      p.name
  `.all();

  return [...clients, ...contacts].map((row) => row.line);
}

function clear(): void {
  db.query`
    delete from workClients.clients
  `;
}

interface Count {
  key: string;
  count: number;
}

/* Noon of the day the tests pass as today, in the server's time zone. */
const NOON = new Date(2026, 11, 24, 12);

/* The calendar day of a moment in the server's time zone: "2026-12-24". */
function localDay(at: Date): string {
  const month = String(at.getMonth() + 1).padStart(2, "0");

  return `${at.getFullYear()}-${month}-${String(at.getDate()).padStart(2, "0")}`;
}

test("sample", () => {
  test("the defaults write 60 companies in every lifecycle, each with people, over the twelve months before today", () => {
    const saved: string[] = [];

    configure({}, {
      onSaved: (client) => {
        saved.push(client.name);
      },
    });

    const counts = sample({ today: "2026-12-24" });

    equal(counts.companies, 60);
    equal(counts.people, 164);

    const byLifecycle = db.query<Count>`
      select
        lifecycle::text as key,
        count(*)::int as count
      from workClients.clients
      group by lifecycle
    `.all();

    equal(byLifecycle.map((row) => row.key).sort(), [...CLIENT_LIFECYCLES].sort(), "every lifecycle has a company");

    for (const row of byLifecycle) {
      assert(row.count >= 3, `${row.key} has ${row.count} companies`);
    }

    const facts = db.query<{
      archived: number;
      owned: number;
      withoutPrimary: number;
      contacts: number;
      earliest: Date;
      latest: Date;
      lateContacts: number;
      names: number;
      people: number;
      emails: number;
    }>`
      select
        (select count(*)::int from workClients.clients where status = ${ClientStatus.Archived}::workClients.clientStatus) as archived,
        (select count(*)::int from workClients.clients where ownerUserId is not null) as owned,
        (
          select count(*)::int
          from workClients.clients c
          where not exists (select 1 from workClients.contacts p where p.clientId = c.id and p.isPrimary)
        ) as withoutPrimary,
        (select count(*)::int from workClients.contacts) as contacts,
        (select min(createdAt) from workClients.clients) as earliest,
        (select max(createdAt) from workClients.clients) as latest,
        (select count(*)::int from workClients.contacts where createdAt > ${NOON}::timestamptz) as lateContacts,
        (select count(distinct lower(name))::int from workClients.clients) as names,
        (select count(distinct name)::int from workClients.contacts) as people,
        (select count(distinct lower(email))::int from workClients.contacts) as emails
    `.firstOrThrow();

    assert(facts.archived >= 1, "a company that left is archived");
    equal(facts.owned, 0, "with no owners option no company has an owner");
    equal(facts.withoutPrimary, 0, "every company has a primary contact");
    equal(facts.contacts, counts.people);
    equal(localDay(facts.earliest), "2025-12-24", "the first company was added twelve months before today");
    equal(localDay(facts.latest), "2026-12-24", "the last company was added today");
    assert(facts.latest.getTime() <= NOON.getTime(), "and no later than noon");
    equal(facts.lateContacts, 0, "no person was added after today");
    equal(facts.names, 60);
    equal(facts.people, counts.people, "no two people share a name");

    // The onSaved hook was given each company as it was added, oldest first,
    // and again each one that was archived.
    equal(saved.length, 60 + facts.archived);
    equal(saved[0], "Alder & Finch Dental");
  });

  test("a second call writes nothing, and a call for more companies adds only the new ones", () => {
    configure();

    const first = sample({ companies: 12, today: "2026-12-24" });
    const before = rows();

    equal(sample({ companies: 12, today: "2026-12-24" }), { companies: 0, people: 0 });
    equal(rows(), before);

    const more = sample({ companies: 15, today: "2026-12-24" });

    equal(more.companies, 3);
    equal(rows().length, before.length + 3 + more.people);
    assert(first.people > 12, "the first call added people");
  });

  test("the same options write the same rows", () => {
    configure();

    const options = { companies: 30, months: 6, owners: [ADA, BEN], today: "2026-06-15" };
    const counts = sample(options);
    const first = rows();

    clear();
    equal(sample(options), counts);
    equal(rows(), first);
  });

  test("owners are shared among the companies and a few companies have none", () => {
    configure();
    sample({ companies: 40, owners: [ADA, BEN, "not-an-id"], today: "2026-12-24" });

    const owners = db.query<Count>`
      select
        coalesce(ownerUserId::text, 'nobody') as key,
        count(*)::int as count
      from workClients.clients
      group by ownerUserId
      order by 1
    `.all();

    equal(owners.map((row) => row.key).sort(), [ADA, BEN, "nobody"].sort());

    for (const row of owners) {
      assert(row.count >= 3, `${row.key} has ${row.count} companies`);
    }
  });

  test("more companies than the list has names are branches in other cities, each name once", () => {
    configure();

    const counts = sample({ companies: 300, months: 24, today: "2026-12-24" });

    equal(counts.companies, 300);

    const names = db.query<{ names: number; branches: number; people: number; contacts: number }>`
      select
        (select count(distinct lower(name))::int from workClients.clients) as names,
        (select count(*)::int from workClients.clients where name like '% of ' || city) as branches,
        (select count(distinct name)::int from workClients.contacts) as people,
        (select count(*)::int from workClients.contacts) as contacts
    `.firstOrThrow();

    equal(names.names, 300);
    equal(names.branches, 300 - 96, "a name used again says which city the branch is in");
    equal(names.people, names.contacts, "no two of the people share a name");
    assert(names.contacts > 600, "three hundred companies have several hundred people");
  });

  test("a hook that throws leaves nothing of the sample", () => {
    let seen = 0;

    configure({}, {
      onSaved: () => {
        seen++;

        if (seen === 5) {
          throw new Error("the hook failed");
        }
      },
    });

    throws(() => sample({ companies: 10, today: "2026-12-24" }));
    equal(rows(), []);
  });

  test("sample refuses on a deploy machine and writes nothing", () => {
    configure();

    const before = process.env.ELEMENTS_DEPLOY_MACHINE;

    process.env.ELEMENTS_DEPLOY_MACHINE = "1";

    try {
      assert(throws(() => sample({ companies: 3 })) instanceof ForbiddenError, "refused with a ForbiddenError");
    } finally {
      if (before === undefined) {
        delete process.env.ELEMENTS_DEPLOY_MACHINE;
      } else {
        process.env.ELEMENTS_DEPLOY_MACHINE = before;
      }
    }

    equal(rows(), []);
    equal(sample({ companies: 0 }), { companies: 0, people: 0 });
    equal(ClientLifecycle.Lead, "lead");
  });
});
