import { FieldErrors } from "@elements/app";
import { Client, Contact, NewClient, NewContact, toCents, toDollars } from "./models";

/**
 * The fields of the client form as a person types them. rate is the hourly
 * rate in dollars and terms the days to pay, both as text. With an id the
 * form changes that client.
 */
export interface ClientForm {
  id: string;
  name: string;
  billingEmail: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  rate: string;
  terms: string;

  /** Whether the dialog that holds the form is open. */
  open: boolean;

  /** True from the click on the save button until the server answers. */
  saving: boolean;

  /** The messages of the last save, by the field of NewClient each is about. */
  errors: FieldErrors<NewClient>;
}

/** The form that adds a client: no rate yet, and 30 days to pay. */
export function blankClientForm(): ClientForm {
  return {
    id: "",
    name: "",
    billingEmail: "",
    addressLine1: "",
    addressLine2: "",
    city: "",
    region: "",
    postalCode: "",
    country: "",
    rate: "",
    terms: "30",
    open: false,
    saving: false,
    errors: {},
  };
}

/** The form that changes a client, filled in with what the client has. */
export function clientFormOf(client: Client): ClientForm {
  return {
    ...blankClientForm(),
    id: client.id,
    name: client.name,
    billingEmail: client.billingEmail ?? "",
    addressLine1: client.addressLine1 ?? "",
    addressLine2: client.addressLine2 ?? "",
    city: client.city ?? "",
    region: client.region ?? "",
    postalCode: client.postalCode ?? "",
    country: client.country ?? "",
    rate: toDollars(client.defaultRateCents).toFixed(2),
    terms: String(client.paymentTermsDays),
  };
}

/* The number a person typed, without a currency sign, commas or spaces.
   NaN when what is left is empty or is not a number. */
function typedNumber(text: string): number {
  const digits = String(text ?? "").replace(/[$,\s]/g, "");

  if (digits === "") {
    return NaN;
  }

  return Number(digits);
}

/**
 * What saveClient takes for a form. A rate or terms that is not a number
 * becomes NaN, which saveClient refuses with a message for that field.
 */
export function toNewClient(form: ClientForm): NewClient {
  return {
    id: form.id === "" ? undefined : form.id,
    name: form.name,
    billingEmail: form.billingEmail,
    addressLine1: form.addressLine1,
    addressLine2: form.addressLine2,
    city: form.city,
    region: form.region,
    postalCode: form.postalCode,
    country: form.country,
    defaultRateCents: toCents(typedNumber(form.rate)),
    paymentTermsDays: typedNumber(form.terms),
  };
}

/** The fields of the contact form. With an id the form changes that contact. */
export interface ContactForm {
  id: string;
  name: string;
  title: string;
  email: string;
  phone: string;
  isPrimary: boolean;
  open: boolean;
  saving: boolean;
  errors: FieldErrors<NewContact>;
}

export function blankContactForm(): ContactForm {
  return {
    id: "",
    name: "",
    title: "",
    email: "",
    phone: "",
    isPrimary: false,
    open: false,
    saving: false,
    errors: {},
  };
}

export function contactFormOf(contact: Contact): ContactForm {
  return {
    ...blankContactForm(),
    id: contact.id,
    name: contact.name,
    title: contact.title ?? "",
    email: contact.email ?? "",
    phone: contact.phone ?? "",
    isPrimary: contact.isPrimary,
  };
}

/** What saveContact takes for a form on the page of the client with clientId. */
export function toNewContact(form: ContactForm, clientId: string): NewContact {
  return {
    id: form.id === "" ? undefined : form.id,
    clientId,
    name: form.name,
    title: form.title,
    email: form.email,
    phone: form.phone,
    isPrimary: form.isPrimary,
  };
}
