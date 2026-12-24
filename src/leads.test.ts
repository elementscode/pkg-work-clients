import { ForbiddenError, ValidationError, test, assert, equal, throws } from "@elements/app";
import { configure } from "./configure";
import { createLead } from "./leads";
import { Client, ClientLifecycle, Lead, WorkClientsAction } from "./models";
import { findClient, listClients, listContacts, saveClient, saveContact } from "./services";

/* The client names and emails in this file are in no other test file: see
   the note at the top of schema.test.ts. */

/* An app that lets a visitor who is not signed in add a lead and do nothing else. */
function publicOnly(onLead?: (lead: Lead) => unknown, onSaved?: (client: Client) => unknown): void {
  configure({}, { authorize: (action) => action === WorkClientsAction.CreateLead, onLead, onSaved });
}

function leadClients(): Client[] {
  return listClients().filter((client) => client.name.startsWith("Lead "));
}

test("leads", () => {
  test("createLead adds a lead client with the note and the person as its primary contact", () => {
    const told: Lead[] = [];
    const saved: string[] = [];

    publicOnly(
      (lead) => {
        told.push(lead);
      },
      (client) => {
        saved.push(client.name);
      },
    );

    const lead = createLead({
      company: "  Lead Harbor Co ",
      name: " Ana Ruiz ",
      email: "Ana@lead-harbor.example",
      note: " We need forty seats by March. ",
    });

    equal(lead.created, true);
    equal(lead.client.name, "Lead Harbor Co");
    equal(lead.client.lifecycle, ClientLifecycle.Lead);
    equal(lead.client.note, "We need forty seats by March.");
    equal(lead.client.ownerUserId, null);
    equal(lead.contact.name, "Ana Ruiz");
    equal(lead.contact.email, "Ana@lead-harbor.example");
    equal(lead.contact.isPrimary, true);
    equal(lead.contact.clientId, lead.client.id);
    equal(saved, ["Lead Harbor Co"], "the onSaved hook is given the client it added");
    equal(told.length, 1);
    equal(told[0].note, "We need forty seats by March.");
  });

  test("a second lead with the same email, whatever its capitals, adds nothing and returns the first", () => {
    const told: boolean[] = [];

    publicOnly((lead) => {
      told.push(lead.created);
    });

    const first = createLead({ company: "Lead Harbor Co", name: "Ana Ruiz", email: "ana@lead-harbor.example" });

    const second = createLead({
      company: "Lead Other Co",
      name: "Ana R.",
      email: "ANA@Lead-Harbor.example",
      note: "Writing again.",
    });

    equal(second.created, false);
    equal(second.client.id, first.client.id);
    equal(second.contact.id, first.contact.id);
    equal(second.note, "Writing again.");
    equal(second.client.note, null, "the client's note is not written over");
    equal(leadClients().map((client) => client.name), ["Lead Harbor Co"]);
    equal(listContacts(first.client.id).length, 1);
    equal(told, [true, false], "the onLead hook is told of both");
  });

  test("a lead from a company the business has joins that client, which keeps its lifecycle", () => {
    configure({}, { authorize: () => true });

    const client = saveClient({ name: "Lead Known Co", note: "A customer since 2024." });

    saveContact({ clientId: client.id, name: "Ben Okafor", isPrimary: true });
    publicOnly();

    const lead = createLead({ company: "lead known co", name: "Cy Novak", email: "cy@lead-known.example", note: "Hello" });

    equal(lead.created, true);
    equal(lead.client.id, client.id);
    equal(lead.client.lifecycle, ClientLifecycle.Customer);
    equal(lead.client.note, "A customer since 2024.");
    equal(lead.contact.isPrimary, false, "the client keeps its primary contact");
    equal(listContacts(client.id).map((contact) => contact.name), ["Ben Okafor", "Cy Novak"]);
  });

  test("a lead with no company is named for the person", () => {
    publicOnly();

    const lead = createLead({ name: "Lead Dee Ortega", email: "dee@lead-solo.example" });

    equal(lead.client.name, "Lead Dee Ortega");
    equal(lead.contact.name, "Lead Dee Ortega");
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

    assert(throws(() => saveClient({ name: "Lead Sneak Co" })) instanceof ForbiddenError, "Manage is still refused");
    equal(leadClients().length, 1);
  });

  test("an onLead hook that throws undoes the lead", () => {
    publicOnly(() => {
      throw new Error("the hook failed");
    });

    throws(() => createLead({ company: "Lead Undone Co", name: "Eli Farrow", email: "eli@lead-undone.example" }));
    equal(leadClients(), []);

    configure({}, { authorize: () => true });

    const kept = saveClient({ name: "Lead Kept Co" });

    publicOnly(() => {
      throw new Error("the hook failed");
    });

    throws(() => createLead({ company: "Lead Kept Co", name: "Eli Farrow", email: "eli@lead-undone.example" }));
    equal(listContacts(kept.id), []);
    equal(findClient(kept.id).lifecycle, ClientLifecycle.Customer);
  });
});
