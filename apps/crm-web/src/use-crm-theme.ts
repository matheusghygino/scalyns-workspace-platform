// Preserve the CRM's public API while using the ecosystem's shared theme store.
export {
  getThemeSnapshot as getCrmThemeSnapshot,
  setTheme as setCrmTheme,
  toggleTheme as toggleCrmTheme,
  useTheme as useCrmTheme,
} from "@scalyns/ui";
export type { ThemeChoice as CrmThemeChoice, ResolvedTheme as CrmResolvedTheme } from "@scalyns/ui";
