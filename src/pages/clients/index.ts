import { Request, Response } from "@elements/app";
import { allowed, authorize, workClientsOptions } from "../../configure";
import {
  Client,
  ClientAmounts,
  ClientFilter,
  ClientStatus,
  WorkClientsAction,
  lastPage,
  pageNumber,
} from "../../models";
import {
  ClientPage,
  ClientSearch,
  clientWithoutRate,
  hasAmounts,
  listClientsPage,
  listedAmounts,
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
}

/** What the clients page shows. */
export interface ClientsData {
  /** The page's title, for the app's <title> and the page's heading. */
  title: string;

  /** The currency of every rate and amount, such as "USD". */
  currency: string;

  /** Which clients are listed, from the query's status. */
  filter: ClientFilter;

  /** The text the listed clients' names hold, from the query's q. Empty for no search. */
  query: string;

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
   * Whether the app's authorize hook allows ReadAmounts. When false the
   * amounts hook is not asked, amounts is empty, and the page has no rate,
   * unbilled or owes column.
   */
  canReadAmounts: boolean;

  /** Whether the app's authorize hook allows Manage. When false the page has no Add client button. */
  canManage: boolean;
}

/** The filter a ?status= value names. Active when it names none. */
export function parseFilter(value: unknown): ClientFilter {
  if (value === ClientFilter.Archived || value === ClientFilter.All) {
    return value;
  }

  return ClientFilter.Active;
}

function statusOf(filter: ClientFilter): ClientStatus | undefined {
  if (filter === ClientFilter.Active) {
    return ClientStatus.Active;
  }

  if (filter === ClientFilter.Archived) {
    return ClientStatus.Archived;
  }

  return undefined;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function readPage(search: ClientSearch, page: number): ClientPage {
  return listClientsPage(search, CLIENTS_PAGE_SIZE, (page - 1) * CLIENTS_PAGE_SIZE);
}

/**
 * Loads the clients page: one page of clients, by name. It reads which
 * clients to list from the query's status (active, archived or all, and
 * active when there is none), the text their names hold from q, and the
 * page from page. It has a route's signature, so an app's route passes its
 * own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): ClientsData {
  authorize(WorkClientsAction.Read);

  const canReadAmounts = allowed(WorkClientsAction.ReadAmounts);
  const filter = parseFilter(req.query?.status);
  const query = text(req.query?.q);
  const search: ClientSearch = { status: statusOf(filter), query };
  let page = pageNumber(req.query?.page);
  let list = readPage(search, page);

  // A page past the last one, as an old link can ask for, shows the last.
  if (list.clients.length === 0 && list.total > 0) {
    page = lastPage(list.total, CLIENTS_PAGE_SIZE);
    list = readPage(search, page);
  }

  const listed = canReadAmounts ? listedAmounts(list.clients, search) : { amounts: [], totals: null };

  return {
    title: "Clients",
    currency: workClientsOptions().currency,
    filter,
    query,
    page,
    pageSize: CLIENTS_PAGE_SIZE,
    total: list.total,
    clients: canReadAmounts ? list.clients : list.clients.map(clientWithoutRate),
    amounts: listed.amounts,
    totals: listed.totals,
    hasAmounts: hasAmounts(),
    canReadAmounts,
    canManage: allowed(WorkClientsAction.Manage),
  };
}
