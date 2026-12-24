import { Request, Response } from "@elements/app";
import { allowed, authorize, workClientsOptions } from "../../configure";
import {
  CLIENT_FILTERS,
  Client,
  ClientAmounts,
  ClientFilter,
  Owner,
  PageOptions,
  WorkClientsAction,
  Words,
  capitalized,
  lastPage,
  pageNumber,
} from "../../models";
import { listOwner, ownerView, shownOf } from "../../page-options";
import {
  ClientPage,
  ClientSearch,
  clientSearchOf,
  clientWithoutRate,
  hasAmounts,
  listClientsPage,
  listedAmounts,
  primaryContactNames,
} from "../../services";

/** How many clients one page of the list shows. */
export const CLIENTS_PAGE_SIZE = 50;

/**
 * The links of the clients page, which the app's page passes to the
 * template as `links`.
 */
export interface ClientsLinks {
  /** The address of the page of the client with this id. */
  client: (id: string) => string;

  /**
   * The address of the app's import page. null when the app has none, and
   * the page then has no Import button.
   */
  import: string | null;
}

/** What the clients page shows. */
export interface ClientsData {
  /** The page's title, for the app's <title> and the page's heading: the words' clients. */
  title: string;

  /** The nouns of the page, from the options of the app's page. */
  words: Words;

  /** False when the app's page turned billing off: the page has no rate, terms or amounts. */
  billing: boolean;

  /** The currency of every rate and amount, such as "USD". */
  currency: string;

  /** Which clients are listed, from the query's status. */
  filter: ClientFilter;

  /** The text the listed clients' names hold, from the query's q. Empty for no search. */
  query: string;

  /** Whose clients are listed, from the query's owner: a user's id, "me", "none", or "" for everyone's. */
  owner: string;

  /** True when the app's page gave a default owner. The page's links then write "owner=" for everyone's. */
  namesOwner: boolean;

  /** The page of the list, from the query's page, counted from 1. */
  page: number;

  /** The most clients on one page. */
  pageSize: number;

  /** How many clients the filter and the search match, on every page together. */
  total: number;

  /**
   * The clients of this page, by name. For a person without the ReadAmounts
   * action each has a default rate of 0, and the page shows no rate.
   */
  clients: Client[];

  /** The name of the primary contact of each client of this page that has one, by the client's id. */
  primaryContacts: Record<string, string>;

  /** The people who can own a client, from the app's users hook. */
  owners: Owner[];

  /** False when the app passed no users hook. The page then has no owner column and no owner filter. */
  hasOwners: boolean;

  /** Whether the owner filter offers "Mine": the app's currentUserId hook named a user. */
  hasMine: boolean;

  /**
   * The owner the dialog that adds a client opens with: the current user's
   * id when that user is one of owners, else "" for nobody.
   */
  newClientOwner: string;

  /**
   * What the clients of this page owe and have unbilled: the row the app's
   * amounts hook returned for each client that has one. The page shows a
   * dash for a client with no row.
   */
  amounts: ClientAmounts[];

  /**
   * The sum of the hook's rows for every client the filter and the search
   * match, on every page together. Null when the hook returned a row for
   * none of them, and the page then shows a dash for each total.
   */
  totals: ClientAmounts | null;

  /** False when the app passed no amounts hook. No client then has a row in amounts. */
  hasAmounts: boolean;

  /**
   * Whether the page shows rates and amounts: billing is on and the app's
   * authorize hook allows ReadAmounts. When false the amounts hook is not
   * asked, amounts is empty, and the page has no rate, unbilled or owes
   * column.
   */
  canReadAmounts: boolean;

  /** Whether the app's authorize hook allows Manage. When false the page has no Add button. */
  canManage: boolean;

  /** Whether the app's authorize hook allows Export. When false the page has no Export button. */
  canExport: boolean;

  /** Whether the app's authorize hook allows Import. When false the page has no Import button. */
  canImport: boolean;
}

/** The filter a ?status= value names. Active when it names none. */
export function parseFilter(value: unknown): ClientFilter {
  return CLIENT_FILTERS.find((filter) => filter === value) ?? ClientFilter.Active;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function readPage(search: ClientSearch, page: number): ClientPage {
  return listClientsPage(search, CLIENTS_PAGE_SIZE, (page - 1) * CLIENTS_PAGE_SIZE);
}

/**
 * Loads the clients page: one page of clients, by name. It reads which
 * clients to list from the query's status (active, lead, prospect,
 * customer, former, archived or all, and active when there is none), the
 * text their names hold from q, whose they are from owner, and the page
 * from page. It has a route's signature, so an app's route passes its own
 * req and res, and options for the page's words, for no billing and for
 * the owner the list starts on.
 *
 * @server
 */
export default function load(req: Request, res: Response, options: PageOptions = {}): ClientsData {
  authorize(WorkClientsAction.Read);

  const shown = shownOf(options);
  const canReadAmounts = shown.billing && allowed(WorkClientsAction.ReadAmounts);
  const owners = ownerView();
  const filter = parseFilter(req.query?.status);
  const query = text(req.query?.q);
  const { owner, namesOwner } = listOwner(req.query?.owner, options, owners);
  const search = clientSearchOf({ filter, query, owner });
  let page = pageNumber(req.query?.page);
  let list = readPage(search, page);

  // A page past the last one, as an old link can ask for, shows the last.
  if (list.clients.length === 0 && list.total > 0) {
    page = lastPage(list.total, CLIENTS_PAGE_SIZE);
    list = readPage(search, page);
  }

  const listed = canReadAmounts ? listedAmounts(list.clients, search) : { amounts: [], totals: null };

  return {
    title: capitalized(shown.words.clients),
    words: shown.words,
    billing: shown.billing,
    currency: workClientsOptions().currency,
    filter,
    query,
    owner,
    namesOwner,
    page,
    pageSize: CLIENTS_PAGE_SIZE,
    total: list.total,
    clients: canReadAmounts ? list.clients : list.clients.map(clientWithoutRate),
    primaryContacts: primaryContactNames(list.clients.map((client) => client.id)),
    owners: owners.owners,
    hasOwners: owners.hasOwners,
    hasMine: owners.hasMine,
    newClientOwner: owners.newClientOwner,
    amounts: listed.amounts,
    totals: listed.totals,
    hasAmounts: hasAmounts(),
    canReadAmounts,
    canManage: allowed(WorkClientsAction.Manage),
    canExport: allowed(WorkClientsAction.Export),
    canImport: allowed(WorkClientsAction.Import),
  };
}
