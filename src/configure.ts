import { ForbiddenError } from "@elements/app";
import { Client, ClientAmounts, ClientSection, WorkClientsAction } from "./models";

/**
 * Plain values from the app's config.jsoc, passed as `config.workClients`.
 */
export interface WorkClientsOptions {
  /** The path the app routes the clients page at. Links in the pages start with it. */
  path?: string;

  /** The currency of every rate and amount, as an ISO 4217 code such as "USD". */
  currency?: string;
}

/**
 * Functions the app passes to the package. A name starting with `on` is an
 * event the package reports, called inside the package's own `db.tx()`, so
 * the hook's writes commit with the client and a throw rolls back both. A
 * plain verb is a function the app supplies. A hook may return a promise, as
 * a function that reads the app's database does.
 */
export interface WorkClientsHooks {
  /**
   * Decides whether the current session may take the action. It throws to
   * refuse. Every page's load function and every `@rpc` function of the
   * package calls it first with the action the function performs, and waits
   * for a promise it returns. With no `authorize` passed, they refuse. A
   * page's load function also asks it for ReadAmounts and Manage, and a
   * ForbiddenError for either leaves the rates, the amounts or the buttons
   * out of the page.
   */
  authorize?: (action: WorkClientsAction) => unknown;

  /**
   * What each client owes on invoices and the value of its unbilled work,
   * which the app adds up from other packages. With a clientId it returns
   * that client's one row. The pages show a dash for a client it returns no
   * row for and leave that client out of the totals, so a hook can return
   * no rows for a person who may not see money. A row with 0 shows $0.00.
   * With no hook, the pages show a dash in place of every amount.
   */
  amounts?: (clientId?: string) => ClientAmounts[] | Promise<ClientAmounts[]>;

  /**
   * The sections the app adds to a client's page, in the order the page
   * shows them: the client's projects, its unbilled work, its invoices.
   */
  sections?: (client: Client) => ClientSection[] | Promise<ClientSection[]>;

  /**
   * A client was added, changed, archived or restored. `client` is the row
   * as it was written.
   */
  onSaved?: (client: Client) => unknown;
}

const DEFAULTS: Required<WorkClientsOptions> = {
  path: "/clients",
  currency: "USD",
};

let options: Required<WorkClientsOptions> = DEFAULTS;

let hooks: WorkClientsHooks = {};

/**
 * Sets the options and hooks. Call it in the app's setup/packages.ts, which
 * the web server, the job worker and tests all run.
 *
 * @server
 */
export function configure(opts?: WorkClientsOptions, fns?: WorkClientsHooks): void {
  options = { ...DEFAULTS, ...opts };
  hooks = { ...fns };
}

/** @server */
export function workClientsOptions(): Required<WorkClientsOptions> {
  return options;
}

/** @server */
export function workClientsHooks(): WorkClientsHooks {
  return hooks;
}

/**
 * Throws unless the app's `authorize` hook allows the current session to
 * take the action.
 *
 * @server
 */
export function authorize(action: WorkClientsAction): void {
  if (!hooks.authorize) {
    throw new ForbiddenError(
      "@elements/work-clients: pass an authorize function to workClients.configure() to allow access.",
    );
  }

  settle(hooks.authorize(action));
}

/**
 * Whether the app's `authorize` hook allows the action. A page asks it to
 * decide what to show, such as rates and amounts for the ReadAmounts
 * action, after its own action was authorized. It waits for a promise the
 * hook returns, so a hook that rejects later answers false.
 *
 * @server
 */
export function allowed(action: WorkClientsAction): boolean {
  try {
    authorize(action);

    return true;
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return false;
    }

    throw err;
  }
}

/**
 * Returns the value of a hook that may be async. The build awaits this
 * call, so the functions that call hooks are written like the rest of the
 * package, without `await`.
 *
 * @redirect to=settleAsync
 */
export function settle<T>(value: T | Promise<T>): T {
  return value as T;
}

export async function settleAsync<T>(value: T | Promise<T>): Promise<T> {
  return await value;
}
