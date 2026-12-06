// Choices for workspace setup. Shared by the browser and the server, so no secrets here.

export const BUSINESS_TYPES = [
  "Retail & e-commerce",
  "Restaurant & hospitality",
  "Accounting & finance",
  "Legal",
  "Healthcare",
  "Logistics & shipping",
  "Real estate",
  "Education",
  "Government & public sector",
  "Other",
] as const;

export const TEAM_SIZES = ["Just me", "2–10", "11–50", "51–200", "200+"] as const;

export const DOCUMENT_TYPES = [
  "Receipts",
  "Invoices",
  "Identity documents",
  "Contracts",
  "Forms",
  "Bank statements",
  "Certificates",
  "Letters",
] as const;

export type Workspace = {
  name: string;
  businessType: string;
  teamSize: string | null;
  country: string | null;
  documentTypes: string[];
};
