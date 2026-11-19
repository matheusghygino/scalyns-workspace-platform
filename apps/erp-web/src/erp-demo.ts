import { createContext, useContext } from "react";
import type { DemoInfo } from "@scalyns/sdk";

export const ErpDemoContext = createContext<DemoInfo | null>(null);
export function useErpDemoCurrency(): string { return useContext(ErpDemoContext)?.currency ?? "BRL"; }
