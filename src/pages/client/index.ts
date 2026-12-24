import { NotFoundError, Request, Response } from "@elements/app";
import { allowed, authorize, readSections, workClientsOptions } from "../../configure";
import {
  Client,
  ClientAmounts,
  ClientSection,
  Contact,
  Owner,
  PageOptions,
  WorkClientsAction,
  Words,
} from "../../models";
import { ownerView, shownOf } from "../../page-options";
import {
  amountsForClient,
  clientWithoutRate,
  findClient,
  hasAmounts,
  isId,
  listContacts,
  storedClient,
} from "../../services";

/**
 * The links of the page of one client, which the app's page passes to the
 * template as `links`.
 */
export interface ClientLinks {
  /** The address of the clients page, for the link back to the list. */
  clients: string;

  /**
   * The address of the page of the contact with this id. null when the app
   * has no such page, and a contact's name is then text with no link.
   */
  contact: ((id: string) => string) | null;
}

/** What the page of one client shows. */
export interface ClientData {
  /** The page's title, for the app's <title>: the client's name. */
  title: string;

  /** The nouns of the page, from the options of the app's page. */
  words: Words;

  /** False when the app's page turned billing off: the page has no rate, terms or amounts. */
  billing: boolean;

  /** The currency of every rate and amount, such as "USD". */
  currency: string;

  /** The client. For a person without the ReadAmounts action its default rate is 0, and the page shows no rate. */
  client: Client;

  /** The client's contacts: the primary contact first, then by name. */
  contacts: Contact[];

  /** The people who can own a client, from the app's users hook. */
  owners: Owner[];

  /** False when the app passed no users hook. The page then shows no owner. */
  hasOwners: boolean;

  /**
   * What the client owes and has unbilled, or null when the app's amounts
   * hook returned no row for the client. The page shows a dash for null.
   */
  amounts: ClientAmounts | null;

  /** False when the app passed no amounts hook. amounts is then null. */
  hasAmounts: boolean;

  /** The sections the app's sections hook adds, in the order the page shows them. */
  sections: ClientSection[];

  /**
   * Whether the page shows rates and amounts: billing is on and the app's
   * authorize hook allows ReadAmounts. When false the amounts hook is not
   * asked, amounts is null, and the page shows no rate, terms, unbilled
   * work or amount owed.
   */
  canReadAmounts: boolean;

  /** Whether the app's authorize hook allows Manage. When false the page has no control that changes the client or a contact. */
  canManage: boolean;
}

/**
 * Loads the page of the client whose id is `req.params.id`, so an app's
 * route for it has an `:id`. It throws a NotFoundError when no client has
 * the id. It has a route's signature, so an app's route passes its own req
 * and res, and options for the page's words and for no billing.
 *
 * @server
 */
export default function load(req: Request, res: Response, options: PageOptions = {}): ClientData {
  const id: unknown = req.params?.id;

  // A value that is not the text of an id names no client, and the hook is
  // not asked about it.
  if (!isId(id)) {
    throw new NotFoundError("No client has that id.");
  }

  const stored = storedClient(id);

  // The hook is asked about the stored client, and about no client when
  // none has the id.
  authorize(WorkClientsAction.Read, stored);

  const client = stored ?? findClient(id);
  const shown = shownOf(options);
  const canReadAmounts = shown.billing && allowed(WorkClientsAction.ReadAmounts, client);
  const owners = ownerView();

  return {
    title: client.name,
    words: shown.words,
    billing: shown.billing,
    currency: workClientsOptions().currency,
    client: canReadAmounts ? client : clientWithoutRate(client),
    contacts: listContacts(client.id),
    owners: owners.owners,
    hasOwners: owners.hasOwners,
    amounts: canReadAmounts ? amountsForClient(client.id) : null,
    hasAmounts: hasAmounts(),
    sections: readSections(client),
    canReadAmounts,
    canManage: allowed(WorkClientsAction.Manage, client),
  };
}
