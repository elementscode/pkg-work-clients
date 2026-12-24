import { AuthError, ForbiddenError, ValidationError, test, assert, equal, throws, db } from "@elements/app";
import { configure as configurePackage } from "./configure";
import { createLead } from "./leads";
import { Client, ClientLifecycle, Lead, NewLead, WorkClientsAction } from "./models";
import {
  archiveClient,
  findClient,
  listClients,
  listContacts,
  saveClient,
  saveContact,
  setLifecycle,
} from "./services";
import { configure } from "./test-user";

/* The client names and emails in this file are in no other test file: see
   the note at the top of schema.test.ts. */

/* What the onLead hook was given since the last publicOnly(). */
let told: Lead[] = [];

/* An app that lets a visitor who is not signed in add a lead and do nothing
   else. The current user is nobody, as for a visitor. */
function publicOnly(onLead?: (lead: Lead) => unknown, onSaved?: (client: Client) => unknown): void {
  told = [];

  configurePackage({}, {
    authorize: (action) => action === WorkClientsAction.CreateLead,
    currentUserId: () => null,
    onLead: (lead) => {
      told.push(lead);

      return onLead?.(lead);
    },
    onSaved,
  });
}

/* Signs a member of the business in, who may do everything. */
function staff(): void {
  configure({}, { authorize: () => true });
}

function leadClients(): Client[] {
  return listClients().filter((client) => client.name.startsWith("Lead "));
}

/* Every row of the two tables whose client's name starts with "Lead", as
   lines in a fixed order. */
function stored(): string[] {
  return db.query<{ line: string }>`
    select
      c.name || ' | ' || c.status || ' | ' || c.lifecycle || ' | ' || coalesce(c.note, '-') || ' | ' ||
      coalesce((
        select string_agg(p.name || ' ' || coalesce(p.email, '-') || ' ' || p.isPrimary::text, ', ' order by p.name, p.id)
        from workClients.contacts p
        where p.clientId = c.id
      ), 'nobody') as line
    from workClients.clients c
    where c.name like 'Lead %'
    order by c.name
  `.all().map((row) => row.line);
}

/* A customer of the business with a primary contact, added by staff. */
function customer(name: string, lifecycle: ClientLifecycle = ClientLifecycle.Customer) {
  staff();

  const client = saveClient({ name, lifecycle, note: "A customer since 2024." });
  const contact = saveContact({ clientId: client.id, name: "Ben Okafor", email: "ben@lead-known.example", isPrimary: true });

  return { client, contact };
}

/* What createLead answers its caller: its return value and what it threw. */
function answer(input: NewLead): unknown[] {
  let returned: unknown;
  let thrown: unknown = null;

  try {
    returned = createLead(input);
  } catch (err) {
    thrown = err;
  }

  return [returned, thrown];
}

test("leads", () => {
  test("createLead adds a lead client with the note and the person as its primary contact, and returns nothing", () => {
    const saved: string[] = [];

    publicOnly(undefined, (client) => {
      saved.push(client.name);
    });

    const returned: unknown = createLead({
      company: "  Lead Harbor Co ",
      name: " Ana Ruiz ",
      email: "Ana@lead-harbor.example",
      note: " We need forty seats by March. ",
    });

    equal(returned, undefined);
    equal(told.length, 1);

    const lead = told[0];

    equal(lead.created, true);
    equal(lead.match, null);
    equal(lead.client.name, "Lead Harbor Co");
    equal(lead.client.lifecycle, ClientLifecycle.Lead);
    equal(lead.client.note, "We need forty seats by March.");
    equal(lead.client.ownerUserId, null);
    equal(lead.contact.name, "Ana Ruiz");
    equal(lead.contact.email, "Ana@lead-harbor.example");
    equal(lead.contact.isPrimary, true);
    equal(lead.contact.clientId, lead.client.id);
    equal(saved, ["Lead Harbor Co"], "the onSaved hook is given the client it added");
    equal(lead.note, "We need forty seats by March.");
  });

  test("a second lead with the email of a lead's contact, whatever its capitals, adds nothing and the hook is given the first", () => {
    publicOnly();

    createLead({ company: "Lead Harbor Co", name: "Ana Ruiz", email: "ana@lead-harbor.example" });

    const before = stored();

    createLead({ company: "Lead Other Co", name: "Ana R.", email: "ANA@Lead-Harbor.example", note: "Writing again." });

    equal(told.map((lead) => lead.created), [true, false], "the onLead hook is told of both");
    equal(told[1].client.id, told[0].client.id);
    equal(told[1].contact.id, told[0].contact.id);
    equal(told[1].note, "Writing again.");
    equal(told[1].match, null);
    equal(stored(), before);
    equal(stored(), ["Lead Harbor Co | active | lead | - | Ana Ruiz ana@lead-harbor.example true"]);
  });

  test("a lead with the name of a stored lead joins it as a contact that is not primary, also when the lead has no primary contact", () => {
    publicOnly();
    createLead({ company: "Lead Harbor Co", name: "Ana Ruiz", email: "ana@lead-harbor.example", note: "First." });

    staff();

    const bare = saveClient({ name: "Lead Bare Co", lifecycle: ClientLifecycle.Lead });

    publicOnly();
    createLead({ company: "lead harbor co", name: "Cy Novak", email: "cy@lead-harbor.example", note: "Second." });
    createLead({ company: "LEAD BARE CO", name: "Di Okoro", email: "di@lead-bare.example" });

    equal(told.map((lead) => [lead.created, lead.match, lead.contact.isPrimary]), [
      [true, null, false],
      [true, null, false],
    ]);

    equal(told[1].client.id, bare.id);

    equal(stored(), [
      "Lead Bare Co | active | lead | - | Di Okoro di@lead-bare.example false",
      "Lead Harbor Co | active | lead | First. | Ana Ruiz ana@lead-harbor.example true, Cy Novak cy@lead-harbor.example false",
    ]);
  });

  for (const lifecycle of [ClientLifecycle.Customer, ClientLifecycle.Prospect, ClientLifecycle.Former]) {
    test(`a lead with the name of a ${lifecycle} writes nothing to that client and is a lead of its own`, () => {
      const { client } = customer("Lead Known Co", lifecycle);
      const before = stored();

      publicOnly();
      createLead({ company: "lead known co", name: "Cy Novak", email: "cy@lead-stranger.example", note: "Hello" });

      const lead = told[0];

      equal(lead.created, true);
      assert(lead.client.id !== client.id, "the lead is not the stored client");
      equal(lead.client.name, "lead known co (cy@lead-stranger.example)");
      equal(lead.client.lifecycle, ClientLifecycle.Lead);
      equal(lead.contact.clientId, lead.client.id);
      equal(lead.match?.client.id, client.id, "the hook is given the client the lead may belong to");
      equal(lead.match?.contact, null);

      equal(stored().filter((line) => line.startsWith("Lead Known Co")), before, "the stored client is as it was");
      equal(listContacts(client.id).map((contact) => contact.name), ["Ben Okafor"]);
      equal(findClient(client.id).note, "A customer since 2024.");
    });
  }

  test("a lead with the name of a customer that has no primary contact does not become its contact", () => {
    staff();

    const client = saveClient({ name: "Lead Empty Co" });

    publicOnly();
    createLead({ company: "Lead Empty Co", name: "Cy Novak", email: "cy@lead-stranger.example" });

    equal(listContacts(client.id), []);
    equal(told[0].match?.client.id, client.id);
    assert(told[0].client.id !== client.id);
  });

  test("a lead with the name of an archived lead does not join it", () => {
    staff();

    const client = archiveClient(saveClient({ name: "Lead Shelved Co", lifecycle: ClientLifecycle.Lead }).id);

    publicOnly();
    createLead({ company: "Lead Shelved Co", name: "Cy Novak", email: "cy@lead-stranger.example" });

    equal(listContacts(client.id), []);
    equal(told[0].match?.client.id, client.id);
  });

  test("a lead with the email of a customer's contact writes nothing to the customer, is a lead of its own, and the hook is given the match", () => {
    const { client, contact } = customer("Lead Known Co");
    const before = stored();

    publicOnly();

    createLead({
      company: "Lead Known Co",
      name: "Not Ben",
      email: "BEN@lead-known.example",
      note: "Please change our billing address.",
    });

    const lead = told[0];

    equal(lead.created, true);
    assert(lead.client.id !== client.id, "the lead is not the customer");
    assert(lead.contact.id !== contact.id, "the contact is not the customer's");
    equal(lead.client.lifecycle, ClientLifecycle.Lead);
    equal(lead.client.note, "Please change our billing address.");
    equal(lead.match?.client.id, client.id);
    equal(lead.match?.contact?.id, contact.id);

    equal(stored().filter((line) => line.startsWith("Lead Known Co |")), before, "the customer is as it was");
    equal(listContacts(client.id).length, 1);

    // The same person with another company's name, and with none.
    createLead({ company: "Lead Elsewhere Co", name: "Ben Okafor", email: "ben@lead-known.example" });

    equal(told[1].created, false, "the second enquiry finds the lead the first one added");
    equal(told[1].client.id, lead.client.id);
    equal(stored().filter((line) => line.startsWith("Lead Known Co |")), before);
    equal(leadClients().length, 2);
  });

  test("an enquiry from a customer's contact after its own lead became a customer is a new lead again", () => {
    customer("Lead Known Co");
    publicOnly();
    createLead({ company: "Lead Known Co", name: "Ben Okafor", email: "ben@lead-known.example" });

    const first = told[0].client;

    staff();
    setLifecycle(first.id, ClientLifecycle.Customer);

    const before = stored();

    publicOnly();
    createLead({ company: "Lead Known Co", name: "Ben Okafor", email: "ben@lead-known.example" });

    equal(told[0].created, true);
    equal(told[0].client.name, "Lead Known Co (ben@lead-known.example) 2");
    equal(stored().slice(0, 2), before, "the two stored clients are as they were");
  });

  test("createLead answers its caller the same for a new company, a stored lead, a stored customer and a customer's contact", () => {
    customer("Lead Known Co");
    publicOnly();
    createLead({ company: "Lead Harbor Co", name: "Ana Ruiz", email: "ana@lead-harbor.example" });

    const answers = [
      answer({ company: "Lead Fresh Co", name: "Eli Farrow", email: "eli@lead-fresh.example" }),
      answer({ company: "Lead Harbor Co", name: "Eli Farrow", email: "eli2@lead-fresh.example" }),
      answer({ company: "Lead Harbor Co", name: "Ana Ruiz", email: "ana@lead-harbor.example" }),
      answer({ company: "Lead Known Co", name: "Eli Farrow", email: "eli3@lead-fresh.example" }),
      answer({ company: "Lead Fresh Two Co", name: "Ben Okafor", email: "ben@lead-known.example" }),
      answer({ company: "Lead Known Co", name: "Ben Okafor", email: "ben@lead-known.example" }),
    ];

    for (const each of answers) {
      equal(each, [undefined, null]);
    }
  });

  test("a lead with no company is named for the person", () => {
    publicOnly();
    createLead({ name: "Lead Dee Ortega", email: "dee@lead-solo.example" });

    equal(told[0].client.name, "Lead Dee Ortega");
    equal(told[0].contact.name, "Lead Dee Ortega");
  });

  test("createLead refuses a missing name, an email with no @ and text that is too long", () => {
    publicOnly();

    const fields = (input: Parameters<typeof createLead>[0]): string[] => {
      const err = throws(() => createLead(input));

      assert(err instanceof ValidationError, `threw ${err}`);

      return Object.keys((err as ValidationError).errors ?? {}).sort();
    };

    equal(fields({ name: " ", email: "nobody" }), ["email", "name"]);
    equal(fields({ name: "Lead Long", email: `${"a".repeat(320)}@lead.example` }), ["email"]);

    equal(
      fields({
        name: "n".repeat(201),
        company: "c".repeat(201),
        email: "long@lead.example",
        note: "x".repeat(5001),
      }),
      ["company", "name", "note"],
    );

    equal(leadClients(), []);
    equal(told, []);
  });

  test("createLead asks for its own action: a hook that refuses it stops it, and allowing it allows nothing else", () => {
    configure({}, { authorize: (action) => action !== WorkClientsAction.CreateLead });

    assert(
      throws(() => createLead({ name: "Lead Refused", email: "refused@lead.example" })) instanceof ForbiddenError,
      "refused with every other action allowed",
    );

    equal(leadClients(), []);
    publicOnly();
    createLead({ name: "Lead Allowed", email: "allowed@lead.example" });

    assert(throws(() => saveClient({ name: "Lead Sneak Co" })) instanceof AuthError, "Manage is still refused");
    equal(leadClients().length, 1);
  });

  test("an onLead hook that throws undoes the lead", () => {
    publicOnly(() => {
      throw new Error("the hook failed");
    });

    throws(() => createLead({ company: "Lead Undone Co", name: "Eli Farrow", email: "eli@lead-undone.example" }));
    equal(leadClients(), []);

    staff();

    const kept = saveClient({ name: "Lead Kept Co", lifecycle: ClientLifecycle.Lead });

    publicOnly(() => {
      throw new Error("the hook failed");
    });

    throws(() => createLead({ company: "Lead Kept Co", name: "Eli Farrow", email: "eli@lead-undone.example" }));
    equal(listContacts(kept.id), []);
    equal(findClient(kept.id).lifecycle, ClientLifecycle.Lead);
  });
});
