import { Request, Response } from "@elements/app";
import { authorize } from "../../configure";
import { IMPORT_MAX_BYTES, PageOptions, WorkClientsAction, Words } from "../../models";
import { shownOf } from "../../page-options";

/**
 * The links of the import page, which the app's page passes to the template
 * as `links`.
 */
export interface ImportLinks {
  /** The address of the clients page, for the link back and the link to what was imported. */
  clients: string;

  /** The address of the contacts page. null when the app has none. */
  contacts: string | null;
}

/** What the import page shows. */
export interface ImportData {
  /** The page's title, for the app's <title> and the page's heading. */
  title: string;

  /** The nouns of the page, from the options of the app's page. */
  words: Words;

  /** The largest file the import takes, in bytes. */
  maxBytes: number;
}

/**
 * Loads the import page. It reads nothing: the page's file goes to
 * previewImport() and importFile(). It has a route's signature, so an app's
 * route passes its own req and res, and options for the page's words.
 *
 * @server
 */
export default function load(req: Request, res: Response, options: PageOptions = {}): ImportData {
  authorize(WorkClientsAction.Import);

  return {
    title: "Import",
    words: shownOf(options).words,
    maxBytes: IMPORT_MAX_BYTES,
  };
}
