import type { SVGProps } from "react";

const paths: Record<string, string> = {
  ai: "m12 3 2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2L12 3ZM20 2v4m-2-2h4",
  home: "M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1v-8.5Z",
  contacts: "M8 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm8.5 1a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 21a5.5 5.5 0 0 1 11 0M13.5 19.5a5 5 0 0 1 8 1.5",
  pipeline: "M4 6h16M7 12h10M10 18h4",
  requests: "M7 4h10l3 3v13H4V4h3Zm0 6h10M7 14h7M7 18h5",
  activity: "M4 13h4l2-6 4 12 2-6h4",
  people: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0",
  inbox: "M4 5h16v14H4V5Zm0 9h5l2 3h2l2-3h5",
  email: "M4 6h16v12H4V6Zm0 1 8 6 8-6",
  marketing: "M4 18V6l7 4 9-5v13l-9-4-7 4Zm7-8v4",
  social: "M18 8a3 3 0 1 0-2.8-4M6 12a3 3 0 1 0 2.8 4M18 16a3 3 0 1 0-2.8 4M8.5 10.6l7-2.1M8.5 13.4l7 2.1",
  sms: "M5 6.5A3.5 3.5 0 0 1 8.5 3h7A3.5 3.5 0 0 1 19 6.5v5A3.5 3.5 0 0 1 15.5 15H11l-5 4v-4.4A3.5 3.5 0 0 1 5 12V6.5ZM9 8h6M9 11h4",
  automation: "M6 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm12 14a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM9 5h5a4 4 0 0 1 4 4v7M15 19h-5a4 4 0 0 1-4-4V8",
  settings: "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm0-12v3m0 11v3m8.5-8.5h-3m-11 0h-3m14.5-6.5-2.1 2.1m-7.8 7.8-2.1 2.1m0-12.1 2.1 2.1m7.8 7.8 2.1 2.1",
  connectors: "M8 7h8M8 17h8M7 7a3 3 0 1 1 0 6h10a3 3 0 1 0 0-6M7 17a3 3 0 1 0 0-6h10a3 3 0 1 1 0 6",
  apps: "M4 4h6v6H4V4Zm10 0h6v6h-6V4ZM4 14h6v6H4v-6Zm10 0h6v6h-6v-6Z",
  workspace: "M4 21V5h10v16M14 10h6v11M2 21h20M7 8h4M7 12h4M7 16h4M17 13h1M17 17h1",
  erp: "M4 20V4h16v16H4Zm0-11h16M10 9v11M14 13h3M14 16h3",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  external: "M14 4h6v6m0-6L10 14M10 4H4v16h16v-6",
  plus: "M12 5v14M5 12h14",
  check: "m5 12 4 4L19 6",
  refresh: "M20 7v5h-5M4 17v-5h5m10-4a8 8 0 0 0-13-2L4 9m16 6-2 3A8 8 0 0 1 5 16",
};

/** Shared icon vocabulary, preserving the CRM navigation's stroke and geometry. */
export function AppIcon({ name, className = "h-4 w-4 shrink-0", ...props }: SVGProps<SVGSVGElement> & { name: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" {...props}>
      <path d={paths[name] ?? "M5 5h14v14H5V5Z"} />
    </svg>
  );
}
